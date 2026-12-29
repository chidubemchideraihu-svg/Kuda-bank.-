import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, parseFriendlyError, testConnection } from './lib/firebase';
import {
  DEFAULT_SYSTEM_SETTINGS,
  ensureUserAccountInitialized,
  logSessionActivity,
  resolveAdminSession,
  subscribeBeneficiaries,
  subscribeNotifications,
  subscribeSessionActivity,
  subscribeSystemSettings,
  subscribeUserAccount,
  subscribeUserTransactions,
  subscribeWallet,
} from './services/firestoreService';
import type {
  AdminSessionContext,
  BankTransaction,
  Beneficiary,
  SessionActivity,
  SystemSettings,
  UserAccount,
  UserNotification,
  Wallet,
} from './types/fintech';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen } from './components/AuthScreen';
import { UserDashboard } from './components/UserDashboard';
import { AdminDashboard } from './components/AdminDashboard';
import { OfflineIndicator } from './components/OfflineIndicator';

const EMPTY_ADMIN_SESSION: AdminSessionContext = {
  isAdmin: false,
  isBootstrapped: false,
  role: null,
  record: null,
  canManageBalances: false,
  canManageAdmins: false,
  canManageSettings: false,
};

function AppShell() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [emailVerifiedFlag, setEmailVerifiedFlag] = useState(false);
  const [bootError, setBootError] = useState('');
  const [initializingAccount, setInitializingAccount] = useState(false);

  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [transactions, setTransactions] = useState<BankTransaction[]>([]);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([]);
  const [activity, setActivity] = useState<SessionActivity[]>([]);
  const [systemSettings, setSystemSettings] = useState<SystemSettings>({
    ...DEFAULT_SYSTEM_SETTINGS,
    updatedAt: null,
  });
  const [adminSession, setAdminSession] = useState<AdminSessionContext>(EMPTY_ADMIN_SESSION);
  const [view, setView] = useState<'user' | 'admin'>('user');
  const [registrationMeta, setRegistrationMeta] = useState<{
    displayName?: string;
    phone?: string;
  } | null>(null);

  // Startup Firestore connection check
  useEffect(() => {
    void testConnection().then((res) => {
      if (!res.online && res.error) setBootError(res.error);
    });
  }, []);

  // Auth readiness gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setEmailVerifiedFlag(Boolean(user?.emailVerified));
      setAuthReady(true);
      if (!user) {
        setUserAccount(null);
        setWallet(null);
        setTransactions([]);
        setNotifications([]);
        setBeneficiaries([]);
        setActivity([]);
        setAdminSession(EMPTY_ADMIN_SESSION);
        setView('user');
        setRegistrationMeta(null);
      }
    });
    return unsub;
  }, []);

  // Initialize cloud account & resolve admin session once verified user signs in
  const uid = firebaseUser?.uid || null;
  useEffect(() => {
    if (!authReady || !firebaseUser || !emailVerifiedFlag) return;
    let cancelled = false;

    const bootstrap = async () => {
      setInitializingAccount(true);
      setBootError('');
      try {
        const account = await ensureUserAccountInitialized(
          firebaseUser,
          registrationMeta || undefined,
        );
        const adminCtx = await resolveAdminSession(firebaseUser);
        if (cancelled) return;
        setUserAccount(account);
        setAdminSession(adminCtx);
        void logSessionActivity(firebaseUser.uid, 'Signed in').catch(() => undefined);
      } catch (err) {
        if (!cancelled) {
          setBootError(parseFriendlyError(err));
        }
      } finally {
        if (!cancelled) setInitializingAccount(false);
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [authReady, uid, emailVerifiedFlag]);

  // Attach real-time cloud listeners only when auth is ready & email is verified & account initialized
  const accountReady = Boolean(userAccount?.uid);
  useEffect(() => {
    if (!authReady || !uid || !emailVerifiedFlag || !accountReady) return;
    const unsubs = [
      subscribeUserAccount(uid, (acct) => {
        if (acct) setUserAccount(acct);
      }),
      subscribeWallet(uid, setWallet),
      subscribeUserTransactions(uid, setTransactions),
      subscribeNotifications(uid, setNotifications),
      subscribeBeneficiaries(uid, setBeneficiaries),
      subscribeSessionActivity(uid, setActivity),
      subscribeSystemSettings(setSystemSettings),
    ];
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, uid, emailVerifiedFlag, accountReady]);

  const handleVerificationRefresh = async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    setEmailVerifiedFlag(Boolean(auth.currentUser.emailVerified));
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#09070B] text-white flex items-center justify-center p-6">
        <div className="text-sm text-[#A9A3B5]">Connecting to Kuda Cloud...</div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <AuthScreen
        pendingVerificationUser={null}
        onVerificationRefresh={handleVerificationRefresh}
        onRegistrationMeta={(meta) =>
          setRegistrationMeta({ displayName: meta.displayName, phone: meta.phone })
        }
      />
    );
  }

  if (!emailVerifiedFlag) {
    return (
      <AuthScreen
        pendingVerificationUser={firebaseUser}
        onVerificationRefresh={handleVerificationRefresh}
      />
    );
  }

  if (bootError) {
    return (
      <div className="min-h-screen bg-[#09070B] text-white flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-[#16111B] border border-[#7F1D1D] rounded-2xl p-6 space-y-4">
          <h1 className="text-lg font-bold text-white">Unable to sync cloud account</h1>
          <p className="text-xs text-[#FCA5A5] leading-relaxed">{bootError}</p>
          <button
            type="button"
            onClick={() => {
              setBootError('');
              setInitializingAccount(true);
              void ensureUserAccountInitialized(firebaseUser)
                .then(setUserAccount)
                .then(() => resolveAdminSession(firebaseUser).then(setAdminSession))
                .catch((err) => setBootError(parseFriendlyError(err)))
                .finally(() => setInitializingAccount(false));
            }}
            className="px-4 py-2.5 rounded-xl bg-[#5E239D] text-white text-sm font-semibold"
          >
            Retry sync
          </button>
        </div>
      </div>
    );
  }

  if (initializingAccount || !userAccount || !wallet) {
    return (
      <div className="min-h-screen bg-[#09070B] text-white flex items-center justify-center p-6">
        <div className="text-sm text-[#A9A3B5]">Synchronizing your cloud account...</div>
      </div>
    );
  }

  if (view === 'admin' && adminSession.isAdmin) {
    return (
      <AdminDashboard
        adminSession={adminSession}
        systemSettings={systemSettings}
        onExitToApp={() => setView('user')}
      />
    );
  }

  return (
    <UserDashboard
      userAccount={userAccount}
      wallet={wallet}
      transactions={transactions}
      notifications={notifications}
      beneficiaries={beneficiaries}
      activity={activity}
      settings={systemSettings}
      adminSession={adminSession}
      onOpenAdmin={() => {
        if (adminSession.isAdmin) setView('admin');
      }}
    />
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <OfflineIndicator />
      <AppShell />
    </ErrorBoundary>
  );
}
