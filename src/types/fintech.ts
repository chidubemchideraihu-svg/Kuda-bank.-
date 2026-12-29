import type { Timestamp } from 'firebase/firestore';

export type AccountStatus = 'active' | 'frozen' | 'suspended';
export type AccountTier = 'Tier 1' | 'Tier 2' | 'Tier 3';
export type TxDirection = 'debit' | 'credit';
export type TxType = 'transfer' | 'admin_credit' | 'admin_debit' | 'reversal';
export type TxStatus = 'Processing' | 'Pending' | 'Completed' | 'Send' | 'Failed' | 'Reversed';
export type AdminRole = 'super_admin' | 'finance_admin' | 'support_admin';
export type AdminPermission =
  | 'manage_users'
  | 'manage_balances'
  | 'manage_transactions'
  | 'manage_admins'
  | 'manage_settings'
  | 'view_audit_logs';
export type AuditTargetType = 'user' | 'wallet' | 'transaction' | 'admin' | 'settings' | 'security';
export type AuditSeverity = 'info' | 'warning' | 'critical';
export type NotificationKind = 'credit' | 'debit' | 'status' | 'security' | 'system';

export interface UserAccount {
  uid: string;
  displayName: string;
  email: string;
  phone: string;
  accountNumber: string;
  bankName: string;
  role: 'user';
  status: AccountStatus;
  tier: AccountTier;
  emailVerified: boolean;
  pinHash: string;
  pinSalt: string;
  hideBalance: boolean;
  notificationsMuted: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface Wallet {
  userId: string;
  currency: 'NGN';
  balanceKobo: number;
  totalCreditsKobo: number;
  totalDebitsKobo: number;
  updatedAt: Timestamp | null;
}

export interface AccountDirectoryEntry {
  accountNumber: string;
  userId: string;
  displayName: string;
  bankName: string;
  updatedAt: Timestamp | null;
}

export interface BankTransaction {
  id: string;
  reference: string;
  userId: string;
  senderName: string;
  senderAccount: string;
  recipientName: string;
  recipientBank: string;
  recipientAccount: string;
  direction: TxDirection;
  type: TxType;
  amountKobo: number;
  feeKobo: number;
  description: string;
  category: string;
  status: TxStatus;
  balanceDeducted: boolean;
  deductedAmountKobo: number;
  refunded: boolean;
  idempotencyKey: string;
  provider: string;
  initiatedBy: string;
  statusNote: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AdminRecord {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  permissions: AdminPermission[];
  active: boolean;
  addedBy: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorRole: AdminRole;
  action: string;
  targetType: AuditTargetType;
  targetId: string;
  details: string;
  severity: AuditSeverity;
  createdAt: Timestamp | null;
}

export interface SystemSettings {
  appName: string;
  maintenanceMode: boolean;
  transfersEnabled: boolean;
  maxSingleTransferKobo: number;
  supportEmail: string;
  announcement: string;
  updatedBy: string;
  updatedAt: Timestamp | null;
}

export interface UserNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  kind: NotificationKind;
  read: boolean;
  relatedTxId: string;
  createdAt: Timestamp | null;
}

export interface Beneficiary {
  id: string;
  userId: string;
  name: string;
  bankName: string;
  accountNumber: string;
  provider: string;
  saved: boolean;
  lastUsedAt: Timestamp | null;
}

export interface SessionActivity {
  id: string;
  userId: string;
  event: string;
  deviceLabel: string;
  createdAt: Timestamp | null;
}

export interface AdminSessionContext {
  isAdmin: boolean;
  isBootstrapped: boolean;
  role: AdminRole | null;
  record: AdminRecord | null;
  canManageBalances: boolean;
  canManageAdmins: boolean;
  canManageSettings: boolean;
}

export const BOOTSTRAPPED_SUPER_ADMIN_EMAIL = 'ihumeziechidera36@gmail.com';

export const NIGERIAN_BANKS = [
  'Kuda Microfinance Bank',
  'Opay Digital Services Limited',
  'Moniepoint Microfinance Bank',
  'PalmPay',
  'Guaranty Trust Bank (GTBank)',
  'Access Bank',
  'Zenith Bank',
  'United Bank for Africa (UBA)',
  'First Bank of Nigeria',
  'Fidelity Bank',
  'Wema Bank',
] as const;

export const ROLE_DEFAULT_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  super_admin: [
    'manage_users',
    'manage_balances',
    'manage_transactions',
    'manage_admins',
    'manage_settings',
    'view_audit_logs',
  ],
  finance_admin: ['manage_users', 'manage_balances', 'manage_transactions', 'view_audit_logs'],
  support_admin: ['manage_users', 'view_audit_logs'],
};
