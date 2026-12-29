import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  detectDeviceLabel,
  generateAccountNumber,
  generateDocId,
  generateTxReference,
  hashPin,
  randomHex,
} from '../lib/crypto';
import {
  BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  ROLE_DEFAULT_PERMISSIONS,
  type AccountDirectoryEntry,
  type AccountStatus,
  type AccountTier,
  type AdminPermission,
  type AdminRecord,
  type AdminRole,
  type AdminSessionContext,
  type AuditLog,
  type AuditSeverity,
  type AuditTargetType,
  type BankTransaction,
  type Beneficiary,
  type NotificationKind,
  type SessionActivity,
  type SystemSettings,
  type TxStatus,
  type UserAccount,
  type UserNotification,
  type Wallet,
} from '../types/fintech';

export const DEFAULT_SYSTEM_SETTINGS: Omit<SystemSettings, 'updatedAt'> = {
  appName: 'Kuda',
  maintenanceMode: false,
  transfersEnabled: true,
  maxSingleTransferKobo: 500000000, // ₦5,000,000.00
  supportEmail: BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
  announcement: '',
  updatedBy: 'system',
};

function sanitizeId(raw: string, fallback = 'id'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
  return cleaned || fallback;
}

export async function logSessionActivity(uid: string, event: string): Promise<void> {
  const safeUid = sanitizeId(uid, 'user');
  const activityId = generateDocId('act');
  const path = `users/${safeUid}/activity`;
  try {
    await setDoc(doc(db, 'users', safeUid, 'activity', activityId), {
      id: activityId,
      userId: safeUid,
      event: event.slice(0, 80),
      deviceLabel: detectDeviceLabel().slice(0, 120),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${path}/${activityId}`);
  }
}

export async function ensureUserAccountInitialized(
  user: User,
  overrides?: { displayName?: string; phone?: string },
): Promise<UserAccount> {
  const uid = user.uid;
  const userRef = doc(db, 'users', uid);

  try {
    const existingSnap = await getDoc(userRef);
    if (existingSnap.exists()) {
      return existingSnap.data() as UserAccount;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }

  // Reserve a unique 10-digit account number
  let accountNumber = generateAccountNumber();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const dirSnap = await getDoc(doc(db, 'accountDirectory', accountNumber));
      if (!dirSnap.exists()) break;
      accountNumber = generateAccountNumber();
    } catch {
      break;
    }
  }

  const displayName = (overrides?.displayName || user.displayName || user.email?.split('@')[0] || 'Kuda User')
    .trim()
    .slice(0, 100);
  const phone = (overrides?.phone || user.phoneNumber || '').trim().slice(0, 32);
  const email = (user.email || '').trim().slice(0, 200);

  const batch = writeBatch(db);
  batch.set(userRef, {
    uid,
    displayName,
    email,
    phone,
    accountNumber,
    bankName: 'Kuda Microfinance Bank',
    role: 'user',
    status: 'active',
    tier: 'Tier 1',
    emailVerified: true,
    pinHash: '',
    pinSalt: '',
    hideBalance: false,
    notificationsMuted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'wallets', uid), {
    userId: uid,
    currency: 'NGN',
    balanceKobo: 0,
    totalCreditsKobo: 0,
    totalDebitsKobo: 0,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'accountDirectory', accountNumber), {
    accountNumber,
    userId: uid,
    displayName,
    bankName: 'Kuda Microfinance Bank',
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    // Handle concurrent first-login race across two devices cleanly
    const retrySnap = await getDoc(userRef).catch(() => null);
    if (retrySnap?.exists()) {
      return retrySnap.data() as UserAccount;
    }
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }

  // Non-blocking session log
  void logSessionActivity(uid, 'Account created and verified').catch(() => undefined);

  const createdSnap = await getDoc(userRef);
  return createdSnap.data() as UserAccount;
}

export async function resolveAdminSession(user: User): Promise<AdminSessionContext> {
  const email = (user.email || '').toLowerCase();
  const isBootstrapped =
    user.emailVerified && email === BOOTSTRAPPED_SUPER_ADMIN_EMAIL.toLowerCase();

  let record: AdminRecord | null = null;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    if (snap.exists()) {
      record = snap.data() as AdminRecord;
    }
  } catch (error) {
    // If bootstrapped super admin, continue; otherwise treat as non-admin safely
    if (!isBootstrapped) {
      return {
        isAdmin: false,
        isBootstrapped: false,
        role: null,
        record: null,
        canManageBalances: false,
        canManageAdmins: false,
        canManageSettings: false,
      };
    }
    handleFirestoreError(error, OperationType.GET, `admins/${user.uid}`);
  }

  // Auto-sync bootstrapped super admin record once so they appear in the central Admin Registry across devices
  if (isBootstrapped && !record) {
    try {
      const adminRef = doc(db, 'admins', user.uid);
      await setDoc(adminRef, {
        uid: user.uid,
        email: user.email || BOOTSTRAPPED_SUPER_ADMIN_EMAIL,
        displayName: (user.displayName || 'Primary Administrator').slice(0, 100),
        role: 'super_admin',
        permissions: ROLE_DEFAULT_PERMISSIONS.super_admin,
        active: true,
        addedBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const created = await getDoc(adminRef);
      if (created.exists()) {
        record = created.data() as AdminRecord;
      }
      // Seed global system settings once if absent
      const settingsRef = doc(db, 'systemSettings', 'global');
      const settingsSnap = await getDoc(settingsRef);
      if (!settingsSnap.exists()) {
        await setDoc(settingsRef, {
          ...DEFAULT_SYSTEM_SETTINGS,
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `admins/${user.uid}`);
    }
  }

  const activeRole: AdminRole | null = isBootstrapped
    ? 'super_admin'
    : record && record.active
      ? record.role
      : null;

  return {
    isAdmin: activeRole !== null,
    isBootstrapped,
    role: activeRole,
    record,
    canManageBalances: activeRole === 'super_admin' || activeRole === 'finance_admin',
    canManageAdmins: activeRole === 'super_admin',
    canManageSettings: activeRole === 'super_admin',
  };
}

// ============================================================================
// REAL-TIME SUBSCRIPTIONS (bounded, cleaned up, error-handled)
// ============================================================================

export function subscribeUserAccount(
  uid: string,
  onData: (account: UserAccount | null) => void,
): Unsubscribe {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserAccount) : null);
    },
    (error) => handleFirestoreError(error, OperationType.GET, path),
  );
}

export function subscribeWallet(
  uid: string,
  onData: (wallet: Wallet | null) => void,
): Unsubscribe {
  const path = `wallets/${uid}`;
  return onSnapshot(
    doc(db, 'wallets', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as Wallet) : null);
    },
    (error) => handleFirestoreError(error, OperationType.GET, path),
  );
}

export function subscribeUserTransactions(
  uid: string,
  onData: (txs: BankTransaction[]) => void,
): Unsubscribe {
  const path = 'transactions';
  let fallbackUnsub: Unsubscribe | null = null;
  let disposed = false;

  const q = query(
    collection(db, path),
    where('userId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(100),
  );
  const primaryUnsub = onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as BankTransaction));
    },
    (error) => {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('index') && !disposed) {
        const simpleQ = query(collection(db, path), where('userId', '==', uid), limit(100));
        fallbackUnsub = onSnapshot(
          simpleQ,
          (snap) => {
            const list = snap.docs.map((d) => d.data() as BankTransaction);
            list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
            onData(list);
          },
          (err2) => handleFirestoreError(err2, OperationType.LIST, path),
        );
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );

  return () => {
    disposed = true;
    primaryUnsub();
    if (fallbackUnsub) fallbackUnsub();
  };
}

export function subscribeNotifications(
  uid: string,
  onData: (list: UserNotification[]) => void,
): Unsubscribe {
  const path = `users/${uid}/notifications`;
  const q = query(collection(db, 'users', uid, 'notifications'), orderBy('createdAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as UserNotification)),
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export function subscribeBeneficiaries(
  uid: string,
  onData: (list: Beneficiary[]) => void,
): Unsubscribe {
  const path = `users/${uid}/beneficiaries`;
  const q = query(collection(db, 'users', uid, 'beneficiaries'), orderBy('lastUsedAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as Beneficiary)),
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export function subscribeSessionActivity(
  uid: string,
  onData: (list: SessionActivity[]) => void,
): Unsubscribe {
  const path = `users/${uid}/activity`;
  const q = query(collection(db, 'users', uid, 'activity'), orderBy('createdAt', 'desc'), limit(25));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as SessionActivity)),
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export function subscribeSystemSettings(
  onData: (settings: SystemSettings) => void,
): Unsubscribe {
  const path = 'systemSettings/global';
  return onSnapshot(
    doc(db, 'systemSettings', 'global'),
    (snap) => {
      if (snap.exists()) {
        onData(snap.data() as SystemSettings);
      } else {
        onData({ ...DEFAULT_SYSTEM_SETTINGS, updatedAt: null });
      }
    },
    (error) => handleFirestoreError(error, OperationType.GET, path),
  );
}

// Admin real-time listeners
export function subscribeAllUsers(onData: (list: UserAccount[]) => void): Unsubscribe {
  const path = 'users';
  const q = query(collection(db, path), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as UserAccount);
      list.sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export function subscribeAllWallets(onData: (list: Wallet[]) => void): Unsubscribe {
  const path = 'wallets';
  const q = query(collection(db, path), limit(200));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as Wallet)),
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export function subscribeAllTransactions(onData: (list: BankTransaction[]) => void): Unsubscribe {
  const path = 'transactions';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as BankTransaction)),
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export function subscribeAllAdmins(onData: (list: AdminRecord[]) => void): Unsubscribe {
  const path = 'admins';
  const q = query(collection(db, path), limit(100));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as AdminRecord)),
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

export function subscribeAuditLogs(onData: (list: AuditLog[]) => void): Unsubscribe {
  const path = 'auditLogs';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(150));
  return onSnapshot(
    q,
    (snap) => onData(snap.docs.map((d) => d.data() as AuditLog)),
    (error) => handleFirestoreError(error, OperationType.LIST, path),
  );
}

// ============================================================================
// USER ACTIONS
// ============================================================================

export async function lookupAccountByNumber(accountNumber: string): Promise<AccountDirectoryEntry | null> {
  const clean = accountNumber.replace(/\D/g, '').slice(0, 10);
  if (clean.length !== 10) return null;
  try {
    const snap = await getDoc(doc(db, 'accountDirectory', clean));
    return snap.exists() ? (snap.data() as AccountDirectoryEntry) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `accountDirectory/${clean}`);
  }
}

export async function updateUserProfile(
  uid: string,
  accountNumber: string,
  updates: { displayName?: string; phone?: string; hideBalance?: boolean; notificationsMuted?: boolean },
): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.displayName !== undefined) payload.displayName = updates.displayName.trim().slice(0, 100);
  if (updates.phone !== undefined) payload.phone = updates.phone.trim().slice(0, 32);
  if (updates.hideBalance !== undefined) payload.hideBalance = updates.hideBalance;
  if (updates.notificationsMuted !== undefined) payload.notificationsMuted = updates.notificationsMuted;

  try {
    await updateDoc(doc(db, 'users', uid), payload);
    if (updates.displayName !== undefined && accountNumber.length === 10) {
      await updateDoc(doc(db, 'accountDirectory', accountNumber), {
        displayName: updates.displayName.trim().slice(0, 100),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function setUserTransactionPin(uid: string, newPin: string): Promise<void> {
  if (!/^\d{4}$/.test(newPin)) {
    throw new Error('Transaction PIN must be exactly 4 digits.');
  }
  const pinSalt = randomHex(16);
  const pinHash = await hashPin(newPin, pinSalt);
  try {
    await updateDoc(doc(db, 'users', uid), {
      pinHash,
      pinSalt,
      updatedAt: serverTimestamp(),
    });
    const notifId = generateDocId('ntf');
    await setDoc(doc(db, 'users', uid, 'notifications', notifId), {
      id: notifId,
      userId: uid,
      title: 'Transaction PIN updated',
      message: 'Your 4-digit transaction PIN was updated and synced across all devices.',
      kind: 'security' satisfies NotificationKind,
      read: false,
      relatedTxId: '',
      createdAt: serverTimestamp(),
    });
    void logSessionActivity(uid, 'Transaction PIN changed').catch(() => undefined);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function markNotificationRead(uid: string, notifId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'notifications', notifId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/notifications/${notifId}`);
  }
}

export async function markAllNotificationsRead(uid: string, notifications: UserNotification[]): Promise<void> {
  const unread = notifications.filter((n) => !n.read);
  if (unread.length === 0) return;
  const batch = writeBatch(db);
  unread.slice(0, 100).forEach((n) => {
    batch.update(doc(db, 'users', uid, 'notifications', n.id), { read: true });
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/notifications`);
  }
}

export async function deleteBeneficiary(uid: string, beneficiaryId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'beneficiaries', beneficiaryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/beneficiaries/${beneficiaryId}`);
  }
}

export async function createOutgoingTransfer(params: {
  user: UserAccount;
  wallet: Wallet;
  recipientName: string;
  recipientBank: string;
  recipientAccount: string;
  amountKobo: number;
  description: string;
  category: string;
  saveBeneficiary: boolean;
  idempotencyKey: string;
}): Promise<BankTransaction> {
  const uid = params.user.uid;
  const amountKobo = Math.round(params.amountKobo);
  if (amountKobo <= 0) throw new Error('Enter a valid transfer amount.');
  if (amountKobo > params.wallet.balanceKobo) throw new Error('Insufficient funds');
  if (params.user.status !== 'active') throw new Error(`Account is ${params.user.status}. Transfers are disabled.`);

  const txId = sanitizeId(params.idempotencyKey, generateDocId('tx'));
  const reference = generateTxReference();
  const provider = params.recipientBank.toLowerCase().includes('kuda')
    ? 'kuda'
    : params.recipientBank.toLowerCase().includes('opay')
      ? 'opay'
      : params.recipientBank.toLowerCase().includes('moniepoint')
        ? 'moniepoint'
        : 'bank';

  const txPayload = {
    id: txId,
    reference,
    userId: uid,
    senderName: params.user.displayName.slice(0, 120),
    senderAccount: params.user.accountNumber.slice(0, 20),
    recipientName: params.recipientName.trim().slice(0, 120),
    recipientBank: params.recipientBank.trim().slice(0, 120),
    recipientAccount: params.recipientAccount.replace(/\D/g, '').slice(0, 20),
    direction: 'debit' as const,
    type: 'transfer' as const,
    amountKobo,
    feeKobo: 0,
    description: (params.description.trim() || 'Transfer').slice(0, 160),
    category: (params.category || 'General').slice(0, 40),
    status: 'Processing' as const,
    balanceDeducted: false,
    deductedAmountKobo: 0,
    refunded: false,
    idempotencyKey: txId,
    provider,
    initiatedBy: uid,
    statusNote: 'Awaiting administrator review and settlement',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await runTransaction(db, async (txn) => {
      const txRef = doc(db, 'transactions', txId);
      const existingTx = await txn.get(txRef);
      if (existingTx.exists()) {
        // Idempotent replay — never duplicate
        return;
      }
      const walletSnap = await txn.get(doc(db, 'wallets', uid));
      if (!walletSnap.exists()) throw new Error('Wallet record not found.');
      const currentBalance = (walletSnap.data() as Wallet).balanceKobo;
      if (amountKobo > currentBalance) {
        throw new Error('Insufficient funds');
      }
      txn.set(txRef, txPayload);
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'Insufficient funds') throw error;
    handleFirestoreError(error, OperationType.CREATE, `transactions/${txId}`);
  }

  // Upsert recent / beneficiary asynchronously without blocking receipt view
  const acct = params.recipientAccount.replace(/\D/g, '').slice(0, 10);
  if (acct.length === 10) {
    const benId = `ben_${acct}`;
    const benRef = doc(db, 'users', uid, 'beneficiaries', benId);
    const existingBen = await getDoc(benRef).catch(() => null);
    if (existingBen?.exists()) {
      await updateDoc(benRef, {
        name: params.recipientName.trim().slice(0, 120),
        saved: params.saveBeneficiary || Boolean(existingBen.data().saved),
        lastUsedAt: serverTimestamp(),
      }).catch(() => undefined);
    } else {
      await setDoc(benRef, {
        id: benId,
        userId: uid,
        name: params.recipientName.trim().slice(0, 120),
        bankName: params.recipientBank.trim().slice(0, 120),
        accountNumber: acct,
        provider,
        saved: params.saveBeneficiary,
        lastUsedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  }

  const snap = await getDoc(doc(db, 'transactions', txId));
  return snap.data() as BankTransaction;
}

// ============================================================================
// ADMIN ACTIONS (RBAC-enforced + atomic + immutable audit log)
// ============================================================================

async function writeAuditEntry(
  actor: AdminSessionContext,
  action: string,
  targetType: AuditTargetType,
  targetId: string,
  details: string,
  severity: AuditSeverity = 'info',
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !actor.role) return;
  const logId = generateDocId('log');
  await setDoc(doc(db, 'auditLogs', logId), {
    id: logId,
    actorUid: user.uid,
    actorEmail: (user.email || '').slice(0, 200),
    actorRole: actor.role,
    action: action.slice(0, 80),
    targetType,
    targetId: targetId.slice(0, 128),
    details: details.slice(0, 400),
    severity,
    createdAt: serverTimestamp(),
  });
}

export async function adminAdjustUserBalance(params: {
  actor: AdminSessionContext;
  targetUser: UserAccount;
  mode: 'credit' | 'debit';
  amountKobo: number;
  reason: string;
}): Promise<void> {
  const actorUser = auth.currentUser;
  if (!actorUser || !params.actor.canManageBalances || !params.actor.role) {
    throw new Error('Only Finance Admins or Super Admins can modify wallet balances.');
  }
  const amountKobo = Math.round(params.amountKobo);
  if (amountKobo <= 0) throw new Error('Enter a valid amount greater than ₦0.00.');

  const txId = generateDocId('adm');
  const notifId = generateDocId('ntf');
  const logId = generateDocId('log');
  const reference = generateTxReference();
  const reason = (params.reason.trim() || (params.mode === 'credit' ? 'Account deposit' : 'Balance adjustment')).slice(0, 160);

  try {
    await runTransaction(db, async (txn) => {
      const walletRef = doc(db, 'wallets', params.targetUser.uid);
      const walletSnap = await txn.get(walletRef);
      if (!walletSnap.exists()) throw new Error('Target wallet not found.');
      const wallet = walletSnap.data() as Wallet;

      const nextBalance =
        params.mode === 'credit'
          ? wallet.balanceKobo + amountKobo
          : wallet.balanceKobo - amountKobo;

      if (nextBalance < 0) {
        throw new Error('Cannot debit below ₦0.00.');
      }

      txn.update(walletRef, {
        balanceKobo: nextBalance,
        totalCreditsKobo: params.mode === 'credit' ? wallet.totalCreditsKobo + amountKobo : wallet.totalCreditsKobo,
        totalDebitsKobo: params.mode === 'debit' ? wallet.totalDebitsKobo + amountKobo : wallet.totalDebitsKobo,
        updatedAt: serverTimestamp(),
      });

      txn.set(doc(db, 'transactions', txId), {
        id: txId,
        reference,
        userId: params.targetUser.uid,
        senderName: params.mode === 'credit' ? 'Kuda Treasury' : params.targetUser.displayName,
        senderAccount: params.mode === 'credit' ? 'SYSTEM' : params.targetUser.accountNumber,
        recipientName: params.mode === 'credit' ? params.targetUser.displayName : 'Kuda Treasury',
        recipientBank: 'Kuda Microfinance Bank',
        recipientAccount: params.mode === 'credit' ? params.targetUser.accountNumber : 'SYSTEM',
        direction: params.mode,
        type: params.mode === 'credit' ? 'admin_credit' : 'admin_debit',
        amountKobo,
        feeKobo: 0,
        description: reason,
        category: 'Adjustment',
        status: 'Completed',
        balanceDeducted: true,
        deductedAmountKobo: amountKobo,
        refunded: false,
        idempotencyKey: txId,
        provider: 'kuda',
        initiatedBy: actorUser.uid,
        statusNote: `Processed by ${actorUser.email || 'Admin'}`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      txn.set(doc(db, 'users', params.targetUser.uid, 'notifications', notifId), {
        id: notifId,
        userId: params.targetUser.uid,
        title: params.mode === 'credit' ? 'Account credited' : 'Account debited',
        message: `${params.mode === 'credit' ? '+' : '-'}₦${(amountKobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 })} · ${reason}`,
        kind: params.mode,
        read: false,
        relatedTxId: txId,
        createdAt: serverTimestamp(),
      });

      txn.set(doc(db, 'auditLogs', logId), {
        id: logId,
        actorUid: actorUser.uid,
        actorEmail: (actorUser.email || '').slice(0, 200),
        actorRole: params.actor.role!,
        action: params.mode === 'credit' ? 'WALLET_CREDITED' : 'WALLET_DEBITED',
        targetType: 'wallet',
        targetId: params.targetUser.uid,
        details: `${params.mode.toUpperCase()} ₦${(amountKobo / 100).toFixed(2)} for ${params.targetUser.email} (${reason}). New balance: ₦${(nextBalance / 100).toFixed(2)}`,
        severity: params.mode === 'debit' ? 'warning' : 'info',
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('Cannot debit')) throw error;
    handleFirestoreError(error, OperationType.WRITE, `wallets/${params.targetUser.uid}`);
  }
}

export async function adminSetTransactionStatus(params: {
  actor: AdminSessionContext;
  txId: string;
  newStatus: TxStatus;
  note?: string;
}): Promise<void> {
  const actorUser = auth.currentUser;
  if (!actorUser || !params.actor.canManageBalances || !params.actor.role) {
    throw new Error('Only Finance Admins or Super Admins can change transaction status.');
  }

  const notifId = generateDocId('ntf');
  const logId = generateDocId('log');
  const statusNote = (params.note?.trim() || `Status set to ${params.newStatus} by administrator`).slice(0, 240);

  try {
    await runTransaction(db, async (txn) => {
      const txRef = doc(db, 'transactions', params.txId);
      const txSnap = await txn.get(txRef);
      if (!txSnap.exists()) throw new Error('Transaction not found.');
      const tx = txSnap.data() as BankTransaction;

      const walletRef = doc(db, 'wallets', tx.userId);
      const walletSnap = await txn.get(walletRef);
      if (!walletSnap.exists()) throw new Error('User wallet not found.');
      const wallet = walletSnap.data() as Wallet;

      let nextBalance = wallet.balanceKobo;
      let nextCredits = wallet.totalCreditsKobo;
      let nextDebits = wallet.totalDebitsKobo;
      let nextDeducted = tx.balanceDeducted;
      let nextDeductedAmount = tx.deductedAmountKobo;
      let nextRefunded = tx.refunded;
      let walletChanged = false;
      let auditSuffix = 'No wallet balance change';

      const isSettlement = params.newStatus === 'Completed' || params.newStatus === 'Send';

      if (tx.direction === 'debit' && tx.type === 'transfer') {
        if (isSettlement) {
          if (!tx.balanceDeducted) {
            if (wallet.balanceKobo < tx.amountKobo) {
              throw new Error('User wallet has insufficient funds to settle this transfer.');
            }
            nextBalance = wallet.balanceKobo - tx.amountKobo;
            nextDebits = wallet.totalDebitsKobo + tx.amountKobo;
            nextDeducted = true;
            nextDeductedAmount = tx.amountKobo;
            nextRefunded = false;
            walletChanged = true;
            auditSuffix = `Deducted ₦${(tx.amountKobo / 100).toFixed(2)} (new balance ₦${(nextBalance / 100).toFixed(2)})`;
          } else if (tx.refunded) {
            if (wallet.balanceKobo < tx.amountKobo) {
              throw new Error('User wallet has insufficient funds to re-settle this reversed transfer.');
            }
            nextBalance = wallet.balanceKobo - tx.amountKobo;
            nextDebits = wallet.totalDebitsKobo + tx.amountKobo;
            nextRefunded = false;
            walletChanged = true;
            auditSuffix = `Re-deducted ₦${(tx.amountKobo / 100).toFixed(2)} (new balance ₦${(nextBalance / 100).toFixed(2)})`;
          }
        } else if (params.newStatus === 'Reversed') {
          if (tx.balanceDeducted && !tx.refunded) {
            const refundAmount = tx.deductedAmountKobo > 0 ? tx.deductedAmountKobo : tx.amountKobo;
            nextBalance = wallet.balanceKobo + refundAmount;
            nextCredits = wallet.totalCreditsKobo + refundAmount;
            nextRefunded = true;
            walletChanged = true;
            auditSuffix = `Refunded ₦${(refundAmount / 100).toFixed(2)} (new balance ₦${(nextBalance / 100).toFixed(2)})`;
          } else {
            auditSuffix = 'Marked Reversed (no prior deduction to refund)';
          }
        }
      }

      if (walletChanged) {
        txn.update(walletRef, {
          balanceKobo: nextBalance,
          totalCreditsKobo: nextCredits,
          totalDebitsKobo: nextDebits,
          updatedAt: serverTimestamp(),
        });
      }

      txn.update(txRef, {
        status: params.newStatus,
        balanceDeducted: nextDeducted,
        deductedAmountKobo: nextDeductedAmount,
        refunded: nextRefunded,
        statusNote,
        updatedAt: serverTimestamp(),
      });

      txn.set(doc(db, 'users', tx.userId, 'notifications', notifId), {
        id: notifId,
        userId: tx.userId,
        title: `Transfer ${params.newStatus}`,
        message: `Your transfer of ₦${(tx.amountKobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 })} to ${tx.recipientName} is now ${params.newStatus}.`,
        kind: 'status',
        read: false,
        relatedTxId: tx.id,
        createdAt: serverTimestamp(),
      });

      txn.set(doc(db, 'auditLogs', logId), {
        id: logId,
        actorUid: actorUser.uid,
        actorEmail: (actorUser.email || '').slice(0, 200),
        actorRole: params.actor.role!,
        action: `TX_STATUS_${params.newStatus.toUpperCase()}`,
        targetType: 'transaction',
        targetId: tx.id,
        details: `Ref ${tx.reference}: ${tx.status} → ${params.newStatus}. ${auditSuffix}`,
        severity: params.newStatus === 'Reversed' || params.newStatus === 'Failed' ? 'warning' : 'info',
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('insufficient funds')) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `transactions/${params.txId}`);
  }
}

export async function adminUpdateUserAccount(params: {
  actor: AdminSessionContext;
  targetUser: UserAccount;
  status: AccountStatus;
  tier: AccountTier;
}): Promise<void> {
  if (!params.actor.isAdmin || !params.actor.role) {
    throw new Error('Administrator permission required.');
  }
  try {
    await updateDoc(doc(db, 'users', params.targetUser.uid), {
      status: params.status,
      tier: params.tier,
      updatedAt: serverTimestamp(),
    });
    await writeAuditEntry(
      params.actor,
      'USER_STATUS_UPDATED',
      'user',
      params.targetUser.uid,
      `Updated ${params.targetUser.email}: status ${params.targetUser.status} → ${params.status}, tier ${params.targetUser.tier} → ${params.tier}`,
      params.status === 'suspended' ? 'critical' : params.status === 'frozen' ? 'warning' : 'info',
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${params.targetUser.uid}`);
  }
}

export async function adminUpsertAdminRecord(params: {
  actor: AdminSessionContext;
  targetUid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  active: boolean;
}): Promise<void> {
  const actorUser = auth.currentUser;
  if (!actorUser || !params.actor.canManageAdmins || !params.actor.role) {
    throw new Error('Only Super Admins can manage administrator accounts.');
  }
  const safeUid = sanitizeId(params.targetUid, '');
  if (!safeUid) throw new Error('A valid user UID is required.');

  const ref = doc(db, 'admins', safeUid);
  const existing = await getDoc(ref).catch(() => null);
  const permissions: AdminPermission[] = ROLE_DEFAULT_PERMISSIONS[params.role];

  try {
    if (existing?.exists()) {
      await updateDoc(ref, {
        displayName: params.displayName.trim().slice(0, 100),
        role: params.role,
        permissions,
        active: params.active,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid: safeUid,
        email: params.email.trim().slice(0, 200),
        displayName: params.displayName.trim().slice(0, 100),
        role: params.role,
        permissions,
        active: params.active,
        addedBy: actorUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await writeAuditEntry(
      params.actor,
      existing?.exists() ? 'ADMIN_ROLE_UPDATED' : 'ADMIN_ADDED',
      'admin',
      safeUid,
      `${params.email} assigned role ${params.role} (active: ${params.active})`,
      'critical',
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `admins/${safeUid}`);
  }
}

export async function adminSaveSystemSettings(params: {
  actor: AdminSessionContext;
  settings: Omit<SystemSettings, 'updatedAt' | 'updatedBy'>;
}): Promise<void> {
  const actorUser = auth.currentUser;
  if (!actorUser || !params.actor.canManageSettings || !params.actor.role) {
    throw new Error('Only Super Admins can modify system settings.');
  }
  const ref = doc(db, 'systemSettings', 'global');
  try {
    await setDoc(ref, {
      appName: params.settings.appName.trim().slice(0, 80) || 'Kuda',
      maintenanceMode: Boolean(params.settings.maintenanceMode),
      transfersEnabled: Boolean(params.settings.transfersEnabled),
      maxSingleTransferKobo: Math.max(1000, Math.round(params.settings.maxSingleTransferKobo)),
      supportEmail: params.settings.supportEmail.trim().slice(0, 200),
      announcement: params.settings.announcement.trim().slice(0, 240),
      updatedBy: actorUser.uid,
      updatedAt: serverTimestamp(),
    });
    await writeAuditEntry(
      params.actor,
      'SYSTEM_SETTINGS_UPDATED',
      'settings',
      'global',
      `Maintenance: ${params.settings.maintenanceMode}, Transfers: ${params.settings.transfersEnabled}, Max transfer: ₦${(params.settings.maxSingleTransferKobo / 100).toFixed(2)}`,
      params.settings.maintenanceMode ? 'critical' : 'warning',
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'systemSettings/global');
  }
}
