import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { signOut } from 'firebase/auth';
import {
  Activity,
  ArrowLeft,
  ArrowLeftRight,
  Download,
  LayoutDashboard,
  LogOut,
  Search,
  Settings,
  Shield,
  Users,
} from 'lucide-react';
import { auth, parseFriendlyError } from '../lib/firebase';
import { exportTransactionsCsv, formatNairaFromKobo, formatTimestamp, parseNairaInputToKobo } from '../lib/format';
import {
  adminAdjustUserBalance,
  adminSaveSystemSettings,
  adminSetTransactionStatus,
  adminUpdateUserAccount,
  adminUpsertAdminRecord,
  subscribeAllAdmins,
  subscribeAllTransactions,
  subscribeAllUsers,
  subscribeAllWallets,
  subscribeAuditLogs,
} from '../services/firestoreService';
import type {
  AccountStatus,
  AccountTier,
  AdminRecord,
  AdminRole,
  AdminSessionContext,
  AuditLog,
  BankTransaction,
  SystemSettings,
  TxStatus,
  UserAccount,
  Wallet,
} from '../types/fintech';
import { PWAInstallButton } from './PWAInstallButton';

type AdminTab = 'overview' | 'users' | 'transactions' | 'admins' | 'audit' | 'settings';

interface AdminDashboardProps {
  adminSession: AdminSessionContext;
  systemSettings: SystemSettings;
  onExitToApp: () => void;
}

export function AdminDashboard({ adminSession, systemSettings, onExitToApp }: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [transactions, setTransactions] = useState<BankTransaction[]>([]);
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Filters
  const [userSearch, setUserSearch] = useState('');
  const [txSearch, setTxSearch] = useState('');
  const [txStatusFilter, setTxStatusFilter] = useState('All');
  const [auditSearch, setAuditSearch] = useState('');

  // Selected user balance drawer
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [adjustMode, setAdjustMode] = useState<'credit' | 'debit'>('credit');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  // Admin add/promote form
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<AdminRole>('support_admin');

  // System settings form
  const [settingsDraft, setSettingsDraft] = useState({
    appName: systemSettings.appName,
    maintenanceMode: systemSettings.maintenanceMode,
    transfersEnabled: systemSettings.transfersEnabled,
    maxSingleTransferText: (systemSettings.maxSingleTransferKobo / 100).toFixed(2),
    supportEmail: systemSettings.supportEmail,
    announcement: systemSettings.announcement,
  });

  useEffect(() => {
    setSettingsDraft({
      appName: systemSettings.appName,
      maintenanceMode: systemSettings.maintenanceMode,
      transfersEnabled: systemSettings.transfersEnabled,
      maxSingleTransferText: (systemSettings.maxSingleTransferKobo / 100).toFixed(2),
      supportEmail: systemSettings.supportEmail,
      announcement: systemSettings.announcement,
    });
  }, [systemSettings]);

  // Attach real-time Firestore listeners for ALL centralized admin datasets
  useEffect(() => {
    if (!adminSession.isAdmin) return;
    const unsubs = [
      subscribeAllUsers(setUsers),
      subscribeAllWallets(setWallets),
      subscribeAllTransactions(setTransactions),
      subscribeAllAdmins(setAdmins),
      subscribeAuditLogs(setAuditLogs),
    ];
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [adminSession.isAdmin]);

  const walletMap = useMemo(() => {
    const map = new Map<string, Wallet>();
    wallets.forEach((w) => map.set(w.userId, w));
    return map;
  }, [wallets]);

  const totalBalanceKobo = useMemo(
    () => wallets.reduce((sum, w) => sum + (w.balanceKobo || 0), 0),
    [wallets],
  );

  const pendingTxs = useMemo(
    () => transactions.filter((t) => t.status === 'Processing' || t.status === 'Pending'),
    [transactions],
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.accountNumber.includes(q) ||
        u.uid.toLowerCase().includes(q),
    );
  }, [users, userSearch]);

  const filteredTxs = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (txStatusFilter !== 'All' && tx.status !== txStatusFilter) return false;
      if (!q) return true;
      return (
        tx.reference.toLowerCase().includes(q) ||
        tx.senderName.toLowerCase().includes(q) ||
        tx.recipientName.toLowerCase().includes(q) ||
        tx.recipientAccount.includes(q) ||
        tx.userId.toLowerCase().includes(q)
      );
    });
  }, [transactions, txStatusFilter, txSearch]);

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.actorEmail.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q) ||
        l.targetId.toLowerCase().includes(q),
    );
  }, [auditLogs, auditSearch]);

  const selectedUser = useMemo(
    () => (selectedUserId ? users.find((u) => u.uid === selectedUserId) || null : null),
    [selectedUserId, users],
  );

  const clearFeedback = () => {
    setError('');
    setNotice('');
  };

  const handleAdjustBalance = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    clearFeedback();
    const amountKobo = parseNairaInputToKobo(adjustAmount);
    if (amountKobo <= 0) {
      setError('Enter an amount greater than ₦0.00.');
      return;
    }
    setBusy(true);
    try {
      await adminAdjustUserBalance({
        actor: adminSession,
        targetUser: selectedUser,
        mode: adjustMode,
        amountKobo,
        reason: adjustReason,
      });
      setAdjustAmount('');
      setAdjustReason('');
      setNotice(
        `${adjustMode === 'credit' ? 'Credited' : 'Debited'} ${formatNairaFromKobo(amountKobo)} for ${selectedUser.email}. Synced to all devices.`,
      );
    } catch (err) {
      setError(parseFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUserStatusChange = async (user: UserAccount, status: AccountStatus, tier: AccountTier) => {
    clearFeedback();
    setBusy(true);
    try {
      await adminUpdateUserAccount({ actor: adminSession, targetUser: user, status, tier });
      setNotice(`Updated ${user.email} → ${status} · ${tier}.`);
    } catch (err) {
      setError(parseFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSetTxStatus = async (txId: string, newStatus: TxStatus) => {
    clearFeedback();
    setBusy(true);
    try {
      await adminSetTransactionStatus({ actor: adminSession, txId, newStatus });
      setNotice(`Transaction updated to ${newStatus}. Wallet & receipt synced across devices.`);
    } catch (err) {
      setError(parseFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUpsertAdmin = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!newAdminUid.trim() || !newAdminEmail.trim()) {
      setError('Select a user or provide both UID and verified email address.');
      return;
    }
    setBusy(true);
    try {
      await adminUpsertAdminRecord({
        actor: adminSession,
        targetUid: newAdminUid.trim(),
        email: newAdminEmail.trim(),
        displayName: newAdminName.trim() || newAdminEmail.split('@')[0],
        role: newAdminRole,
        active: true,
      });
      setNewAdminUid('');
      setNewAdminEmail('');
      setNewAdminName('');
      setNotice('Administrator permissions saved centrally and logged.');
    } catch (err) {
      setError(parseFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleAdminActive = async (record: AdminRecord) => {
    clearFeedback();
    setBusy(true);
    try {
      await adminUpsertAdminRecord({
        actor: adminSession,
        targetUid: record.uid,
        email: record.email,
        displayName: record.displayName,
        role: record.role,
        active: !record.active,
      });
      setNotice(`${record.email} is now ${!record.active ? 'active' : 'revoked'}.`);
    } catch (err) {
      setError(parseFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const maxKobo = parseNairaInputToKobo(settingsDraft.maxSingleTransferText);
    if (maxKobo < 1000) {
      setError('Minimum transfer limit is ₦10.00.');
      return;
    }
    setBusy(true);
    try {
      await adminSaveSystemSettings({
        actor: adminSession,
        settings: {
          appName: settingsDraft.appName,
          maintenanceMode: settingsDraft.maintenanceMode,
          transfersEnabled: settingsDraft.transfersEnabled,
          maxSingleTransferKobo: maxKobo,
          supportEmail: settingsDraft.supportEmail,
          announcement: settingsDraft.announcement,
        },
      });
      setNotice('System settings updated globally across all devices.');
    } catch (err) {
      setError(parseFriendlyError(err));
    } finally {
      setBusy(false);
    }
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'transactions', label: 'Transactions', icon: ArrowLeftRight },
    { id: 'admins', label: 'Admins', icon: Shield },
    { id: 'audit', label: 'Audit Logs', icon: Activity },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const roleLabel =
    adminSession.role === 'super_admin'
      ? 'Super Admin'
      : adminSession.role === 'finance_admin'
        ? 'Finance Admin'
        : 'Support Admin';

  return (
    <div className="min-h-screen bg-[#09070B] text-white flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:justify-between bg-[#110C16] border-r border-[#241C2E] p-5 shrink-0 sticky top-0 h-screen">
        <div className="space-y-8">
          <div className="px-2 space-y-1">
            <div className="text-xl font-extrabold tracking-tight text-white">kuda. admin</div>
            <div className="text-xs text-[#A864F5] font-medium">{roleLabel}</div>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    clearFeedback();
                    setTab(item.id);
                  }}
                  className={`w-full px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center justify-between ${
                    active
                      ? 'bg-[#241C2E] text-white'
                      : 'text-[#9A95A6] hover:text-white hover:bg-[#1A1421]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'transactions' && pendingTxs.length > 0 && (
                    <span className="text-xs font-mono text-[#F5B041]">{pendingTxs.length}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 pt-4 border-t border-[#241C2E]">
          <PWAInstallButton variant="sidebar" />
          <button
            type="button"
            onClick={onExitToApp}
            className="w-full px-3.5 py-2 rounded-xl bg-[#1A1421] hover:bg-[#241C2E] text-xs font-semibold text-white flex items-center gap-2.5"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to banking app</span>
          </button>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="w-full px-3.5 py-2 rounded-xl text-xs font-medium text-[#A9A3B5] hover:text-white hover:bg-[#1A1421] flex items-center gap-2.5"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 min-h-14 pt-safe px-4 lg:px-8 bg-[#110C16] border-b border-[#241C2E] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0 py-2">
            <button
              type="button"
              onClick={onExitToApp}
              className="lg:hidden px-2.5 py-1.5 rounded-lg bg-[#1E1826] text-xs font-medium text-white flex items-center gap-1 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>App</span>
            </button>
            <span className="text-sm font-semibold text-white truncate">
              Admin Console · {navItems.find((n) => n.id === tab)?.label}
            </span>
          </div>
          <div className="flex items-center gap-2.5 text-xs text-[#9A95A6] shrink-0 py-2">
            <PWAInstallButton variant="compact" />
            <span className="hidden sm:inline">{auth.currentUser?.email}</span>
            <span className="hidden sm:inline" aria-hidden="true">·</span>
            <span className="text-[#C4A1FF] font-medium">{roleLabel}</span>
          </div>
        </header>

        {/* Mobile Tab Strip */}
        <div className="lg:hidden flex items-center gap-1 px-3 py-2 bg-[#0F0B13] border-b border-[#241C2E] overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                clearFeedback();
                setTab(item.id);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                tab === item.id ? 'bg-[#261E31] text-white' : 'text-[#8E8B96]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
          {error && (
            <div className="p-3.5 rounded-lg bg-[#2A141A] border border-[#7F1D1D] text-xs text-[#FCA5A5]">
              {error}
            </div>
          )}
          {notice && (
            <div className="p-3.5 rounded-lg bg-[#11261E] border border-[#166534] text-xs text-[#86EFAC]">
              {notice}
            </div>
          )}

          {/* OVERVIEW */}
          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl p-5 space-y-1.5">
                  <div className="text-xs text-[#8E8B96]">Total Registered Users</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-white">{users.length}</div>
                </div>
                <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl p-5 space-y-1.5">
                  <div className="text-xs text-[#8E8B96]">Total Platform Balances</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#26C281]">
                    {formatNairaFromKobo(totalBalanceKobo)}
                  </div>
                </div>
                <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl p-5 space-y-1.5">
                  <div className="text-xs text-[#8E8B96]">Awaiting Settlement</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#F5B041]">
                    {pendingTxs.length}
                  </div>
                </div>
                <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl p-5 space-y-1.5">
                  <div className="text-xs text-[#8E8B96]">Total Ledger Entries</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-white">
                    {transactions.length}
                  </div>
                </div>
              </div>

              {/* Actionable Pending Queue */}
              <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#241C2E] flex items-center justify-between">
                  <h2 className="text-sm font-bold text-white">Transfers Awaiting Action</h2>
                  <button
                    type="button"
                    onClick={() => setTab('transactions')}
                    className="text-xs font-semibold text-[#C4A1FF] hover:underline"
                  >
                    Open full ledger
                  </button>
                </div>

                {pendingTxs.length === 0 ? (
                  <p className="p-8 text-center text-xs text-[#8E8B96]">
                    No pending or processing transfers in the queue.
                  </p>
                ) : (
                  <div className="divide-y divide-[#241C2E]">
                    {pendingTxs.slice(0, 8).map((tx) => (
                      <div
                        key={tx.id}
                        className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white">
                            {tx.senderName} → {tx.recipientName}
                          </div>
                          <div className="text-xs text-[#8E8B96] mt-0.5">
                            <span className="font-mono">{tx.reference}</span> · {tx.recipientBank} ·{' '}
                            <span className="text-[#F5B041]">{tx.status}</span> ·{' '}
                            {tx.balanceDeducted ? 'Deducted' : 'Not deducted'}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold font-mono tabular-nums text-white mr-2">
                            {formatNairaFromKobo(tx.amountKobo)}
                          </span>
                          {adminSession.canManageBalances && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleSetTxStatus(tx.id, 'Send')}
                                className="px-3 py-1.5 rounded-lg bg-[#166534] hover:bg-[#15803D] text-white text-xs font-semibold"
                              >
                                Send
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleSetTxStatus(tx.id, 'Pending')}
                                className="px-3 py-1.5 rounded-lg bg-[#92400E] hover:bg-[#B45309] text-white text-xs font-semibold"
                              >
                                Pending
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleSetTxStatus(tx.id, 'Reversed')}
                                className="px-3 py-1.5 rounded-lg bg-[#7F1D1D] hover:bg-[#991B1B] text-white text-xs font-semibold"
                              >
                                Reverse
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* USERS & BALANCE MANAGEMENT */}
          {tab === 'users' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h1 className="text-xl font-bold text-white">User Accounts</h1>
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 text-[#8E8B96] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search name, email, account no..."
                    className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#16111B] border border-[#261F2F] text-sm text-white placeholder-[#6F6A7A] focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>
              </div>

              {selectedUser && (
                <div className="bg-[#16111B] border border-[#3B2E4E] rounded-2xl p-6 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h2 className="text-base font-bold text-white">{selectedUser.displayName}</h2>
                      <p className="text-xs text-[#9A95A6] mt-0.5">
                        {selectedUser.email} · Account{' '}
                        <span className="font-mono text-white">{selectedUser.accountNumber}</span> · Balance{' '}
                        <span className="font-mono text-[#26C281]">
                          {formatNairaFromKobo(walletMap.get(selectedUser.uid)?.balanceKobo || 0)}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedUserId(null)}
                      className="text-xs text-[#9A95A6] hover:text-white"
                    >
                      Close
                    </button>
                  </div>

                  {adminSession.canManageBalances && (
                    <form
                      onSubmit={handleAdjustBalance}
                      className="pt-4 border-t border-[#241C2E] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                    >
                      <div className="space-y-1">
                        <label className="block text-xs text-[#C8C3D4]">Operation</label>
                        <select
                          value={adjustMode}
                          onChange={(e) => setAdjustMode(e.target.value as 'credit' | 'debit')}
                          className="w-full px-3 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm text-white"
                        >
                          <option value="credit">Credit (+ Add Funds)</option>
                          <option value="debit">Debit (- Deduct Funds)</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="block text-xs text-[#C8C3D4]">Amount (NGN)</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={adjustAmount}
                          onChange={(e) => setAdjustAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                          placeholder="100.00"
                          className="w-full px-3 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm font-mono text-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-xs text-[#C8C3D4]">Reason</label>
                        <input
                          type="text"
                          maxLength={120}
                          value={adjustReason}
                          onChange={(e) => setAdjustReason(e.target.value)}
                          placeholder="Account funding"
                          className="w-full px-3 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm text-white"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="py-2.5 px-4 rounded-xl bg-[#5E239D] hover:bg-[#6E2CB8] disabled:opacity-50 text-white text-sm font-semibold"
                      >
                        {busy ? 'Applying...' : 'Apply adjustment'}
                      </button>
                    </form>
                  )}

                  <div className="pt-3 border-t border-[#241C2E] flex flex-wrap items-center gap-3 text-xs">
                    <span className="text-[#8E8B96]">Account status:</span>
                    {(['active', 'frozen', 'suspended'] as AccountStatus[]).map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleUserStatusChange(selectedUser, st, selectedUser.tier)}
                        className={`px-3 py-1.5 rounded-lg font-semibold capitalize ${
                          selectedUser.status === st
                            ? 'bg-[#5E239D] text-white'
                            : 'bg-[#241C2E] text-[#C8C3D4] hover:text-white'
                        }`}
                      >
                        {st}
                      </button>
                    ))}
                    <span className="text-[#8E8B96] ml-2">Tier:</span>
                    {(['Tier 1', 'Tier 2', 'Tier 3'] as AccountTier[]).map((tier) => (
                      <button
                        key={tier}
                        type="button"
                        disabled={busy}
                        onClick={() => void handleUserStatusChange(selectedUser, selectedUser.status, tier)}
                        className={`px-3 py-1.5 rounded-lg font-semibold ${
                          selectedUser.tier === tier
                            ? 'bg-[#26C281] text-[#09070B]'
                            : 'bg-[#241C2E] text-[#C8C3D4] hover:text-white'
                        }`}
                      >
                        {tier}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl overflow-hidden">
                {filteredUsers.length === 0 ? (
                  <p className="p-8 text-center text-xs text-[#8E8B96]">No registered users match your search.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[#241C2E] text-xs text-[#8E8B96]">
                        <tr>
                          <th className="px-5 py-3 font-medium">User</th>
                          <th className="px-5 py-3 font-medium">Account No.</th>
                          <th className="px-5 py-3 font-medium">Status</th>
                          <th className="px-5 py-3 font-medium">Tier</th>
                          <th className="px-5 py-3 font-medium text-right">Balance</th>
                          <th className="px-5 py-3 font-medium text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#241C2E]">
                        {filteredUsers.map((u) => {
                          const w = walletMap.get(u.uid);
                          return (
                            <tr key={u.uid} className="hover:bg-[#1E1826]">
                              <td className="px-5 py-3.5">
                                <div className="font-semibold text-white">{u.displayName}</div>
                                <div className="text-xs text-[#8E8B96]">{u.email}</div>
                              </td>
                              <td className="px-5 py-3.5 font-mono text-xs text-white">{u.accountNumber}</td>
                              <td
                                className={`px-5 py-3.5 text-xs font-semibold capitalize ${
                                  u.status === 'active'
                                    ? 'text-[#26C281]'
                                    : u.status === 'frozen'
                                      ? 'text-[#F5B041]'
                                      : 'text-[#F87171]'
                                }`}
                              >
                                {u.status}
                              </td>
                              <td className="px-5 py-3.5 text-xs text-[#C8C3D4]">{u.tier}</td>
                              <td className="px-5 py-3.5 text-right font-mono font-bold tabular-nums text-white">
                                {formatNairaFromKobo(w?.balanceKobo || 0)}
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    clearFeedback();
                                    setSelectedUserId(u.uid);
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-[#241C2E] hover:bg-[#31263F] text-xs font-semibold text-[#C4A1FF]"
                                >
                                  Manage
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TRANSACTIONS MONITOR */}
          {tab === 'transactions' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h1 className="text-xl font-bold text-white">Global Transaction Monitor</h1>
                {filteredTxs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => exportTransactionsCsv(filteredTxs, 'kuda-admin-ledger.csv')}
                    className="px-4 py-2 rounded-xl bg-[#1E1826] border border-[#2C2436] text-xs font-semibold text-white flex items-center gap-2 w-fit"
                  >
                    <Download className="w-4 h-4" />
                    <span>Export CSV</span>
                  </button>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#8E8B96] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={txSearch}
                    onChange={(e) => setTxSearch(e.target.value)}
                    placeholder="Search reference, sender, recipient..."
                    className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#16111B] border border-[#261F2F] text-sm text-white placeholder-[#6F6A7A] focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>
                <div className="flex items-center gap-1 p-1 bg-[#16111B] border border-[#261F2F] rounded-xl overflow-x-auto">
                  {['All', 'Processing', 'Send', 'Completed', 'Pending', 'Failed', 'Reversed'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setTxStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                        txStatusFilter === st ? 'bg-[#261E31] text-white' : 'text-[#8E8B96]'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl overflow-hidden">
                {filteredTxs.length === 0 ? (
                  <p className="p-8 text-center text-xs text-[#8E8B96]">No transactions found.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[#241C2E] text-xs text-[#8E8B96]">
                        <tr>
                          <th className="px-4 py-3 font-medium">Reference / Date</th>
                          <th className="px-4 py-3 font-medium">Parties</th>
                          <th className="px-4 py-3 font-medium">Amount</th>
                          <th className="px-4 py-3 font-medium">Ledger</th>
                          <th className="px-4 py-3 font-medium">Set Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#241C2E]">
                        {filteredTxs.map((tx) => (
                          <tr key={tx.id} className="hover:bg-[#1E1826]">
                            <td className="px-4 py-3.5">
                              <div className="font-mono text-xs text-white">{tx.reference}</div>
                              <div className="text-xs text-[#8E8B96] mt-0.5">{formatTimestamp(tx.createdAt)}</div>
                            </td>
                            <td className="px-4 py-3.5">
                              <div className="text-xs font-semibold text-white">
                                {tx.senderName} → {tx.recipientName}
                              </div>
                              <div className="text-xs text-[#8E8B96]">
                                {tx.recipientBank} · <span className="font-mono">{tx.recipientAccount}</span>
                              </div>
                            </td>
                            <td className="px-4 py-3.5 font-mono font-bold tabular-nums text-white whitespace-nowrap">
                              {formatNairaFromKobo(tx.amountKobo, true, tx.direction)}
                            </td>
                            <td className="px-4 py-3.5 text-xs">
                              <div
                                className={
                                  tx.status === 'Completed' || tx.status === 'Send'
                                    ? 'text-[#26C281] font-semibold'
                                    : tx.status === 'Failed' || tx.status === 'Reversed'
                                      ? 'text-[#F87171] font-semibold'
                                      : 'text-[#F5B041] font-semibold'
                                }
                              >
                                {tx.status}
                              </div>
                              <div className="text-[#8E8B96] mt-0.5">
                                {tx.balanceDeducted
                                  ? tx.refunded
                                    ? 'Refunded'
                                    : 'Deducted'
                                  : 'Not deducted'}
                              </div>
                            </td>
                            <td className="px-4 py-3.5">
                              {adminSession.canManageBalances && tx.direction === 'debit' && tx.type === 'transfer' ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {(['Send', 'Completed', 'Pending', 'Failed', 'Reversed'] as TxStatus[]).map((st) => (
                                    <button
                                      key={st}
                                      type="button"
                                      disabled={busy || tx.status === st}
                                      onClick={() => void handleSetTxStatus(tx.id, st)}
                                      className={`px-2 py-1 rounded text-[11px] font-semibold ${
                                        tx.status === st
                                          ? 'bg-[#5E239D] text-white'
                                          : 'bg-[#241C2E] text-[#C8C3D4] hover:text-white disabled:opacity-40'
                                      }`}
                                    >
                                      {st}
                                    </button>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-xs text-[#7E788A]">Settled ledger entry</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ADMINISTRATOR MANAGEMENT */}
          {tab === 'admins' && (
            <div className="space-y-6">
              <h1 className="text-xl font-bold text-white">Administrator Management (RBAC)</h1>

              {adminSession.canManageAdmins && (
                <form
                  onSubmit={handleUpsertAdmin}
                  className="bg-[#16111B] border border-[#261F2F] rounded-2xl p-6 space-y-4"
                >
                  <div className="text-sm font-bold text-white">Add or Update Administrator</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <select
                      onChange={(e) => {
                        const found = users.find((u) => u.uid === e.target.value);
                        if (found) {
                          setNewAdminUid(found.uid);
                          setNewAdminEmail(found.email);
                          setNewAdminName(found.displayName);
                        }
                      }}
                      value=""
                      className="px-3 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm text-white"
                    >
                      <option value="">Pick existing user...</option>
                      {users.map((u) => (
                        <option key={u.uid} value={u.uid}>
                          {u.displayName} ({u.email})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      required
                      value={newAdminUid}
                      onChange={(e) => setNewAdminUid(e.target.value)}
                      placeholder="User UID"
                      className="px-3 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm font-mono text-white"
                    />
                    <input
                      type="email"
                      required
                      value={newAdminEmail}
                      onChange={(e) => setNewAdminEmail(e.target.value)}
                      placeholder="Verified Email"
                      className="px-3 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm text-white"
                    />
                    <select
                      value={newAdminRole}
                      onChange={(e) => setNewAdminRole(e.target.value as AdminRole)}
                      className="px-3 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm text-white"
                    >
                      <option value="support_admin">Support Admin (Read &amp; User Status)</option>
                      <option value="finance_admin">Finance Admin (Balances &amp; Ledger)</option>
                      <option value="super_admin">Super Admin (Full Control)</option>
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="text"
                      value={newAdminName}
                      onChange={(e) => setNewAdminName(e.target.value)}
                      placeholder="Display name"
                      className="px-3 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm text-white"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-5 py-2.5 rounded-xl bg-[#5E239D] hover:bg-[#6E2CB8] disabled:opacity-50 text-white text-sm font-semibold"
                    >
                      Save administrator
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#241C2E] text-xs text-[#8E8B96]">
                      <tr>
                        <th className="px-5 py-3 font-medium">Administrator</th>
                        <th className="px-5 py-3 font-medium">Role</th>
                        <th className="px-5 py-3 font-medium">Status</th>
                        <th className="px-5 py-3 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#241C2E]">
                      {admins.map((a) => (
                        <tr key={a.uid}>
                          <td className="px-5 py-3.5">
                            <div className="font-semibold text-white">{a.displayName}</div>
                            <div className="text-xs text-[#8E8B96]">{a.email}</div>
                          </td>
                          <td className="px-5 py-3.5 text-xs text-[#C4A1FF] font-semibold">{a.role}</td>
                          <td className={`px-5 py-3.5 text-xs font-semibold ${a.active ? 'text-[#26C281]' : 'text-[#F87171]'}`}>
                            {a.active ? 'Active' : 'Revoked'}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            {adminSession.canManageAdmins && a.uid !== auth.currentUser?.uid ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleToggleAdminActive(a)}
                                className="px-3 py-1.5 rounded-lg bg-[#241C2E] text-xs font-semibold text-white hover:bg-[#31263F]"
                              >
                                {a.active ? 'Revoke' : 'Restore'}
                              </button>
                            ) : (
                              <span className="text-xs text-[#7E788A]">Current / protected</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* IMMUTABLE AUDIT LOGS */}
          {tab === 'audit' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h1 className="text-xl font-bold text-white">Immutable Audit Logs</h1>
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 text-[#8E8B96] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Filter action, actor, target..."
                    className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#16111B] border border-[#261F2F] text-sm text-white placeholder-[#6F6A7A]"
                  />
                </div>
              </div>

              <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl overflow-hidden">
                {filteredLogs.length === 0 ? (
                  <p className="p-8 text-center text-xs text-[#8E8B96]">No audit events recorded yet.</p>
                ) : (
                  <div className="divide-y divide-[#241C2E]">
                    {filteredLogs.map((log) => (
                      <div key={log.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-0.5 min-w-0">
                          <div className="text-xs font-semibold text-white">
                            <span
                              className={
                                log.severity === 'critical'
                                  ? 'text-[#F87171]'
                                  : log.severity === 'warning'
                                    ? 'text-[#F5B041]'
                                    : 'text-[#C4A1FF]'
                              }
                            >
                              {log.action}
                            </span>{' '}
                            · {log.actorEmail} ({log.actorRole})
                          </div>
                          <p className="text-xs text-[#A9A3B5] break-words">{log.details}</p>
                        </div>
                        <span className="text-xs text-[#7E788A] whitespace-nowrap shrink-0">
                          {formatTimestamp(log.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SYSTEM SETTINGS & SECURITY MONITORING */}
          {tab === 'settings' && (
            <div className="space-y-6 max-w-3xl">
              <h1 className="text-xl font-bold text-white">System Settings & Security</h1>

              <form onSubmit={handleSaveSettings} className="bg-[#16111B] border border-[#261F2F] rounded-2xl p-6 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs text-[#C8C3D4]">Application Name</label>
                    <input
                      type="text"
                      disabled={!adminSession.canManageSettings}
                      value={settingsDraft.appName}
                      onChange={(e) => setSettingsDraft((d) => ({ ...d, appName: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm text-white disabled:opacity-60"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs text-[#C8C3D4]">Max Single Transfer (NGN)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      disabled={!adminSession.canManageSettings}
                      value={settingsDraft.maxSingleTransferText}
                      onChange={(e) =>
                        setSettingsDraft((d) => ({
                          ...d,
                          maxSingleTransferText: e.target.value.replace(/[^0-9.]/g, ''),
                        }))
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm font-mono text-white disabled:opacity-60"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="block text-xs text-[#C8C3D4]">Support Email</label>
                    <input
                      type="email"
                      disabled={!adminSession.canManageSettings}
                      value={settingsDraft.supportEmail}
                      onChange={(e) => setSettingsDraft((d) => ({ ...d, supportEmail: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm text-white disabled:opacity-60"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="block text-xs text-[#C8C3D4]">Global Announcement</label>
                    <input
                      type="text"
                      maxLength={240}
                      disabled={!adminSession.canManageSettings}
                      value={settingsDraft.announcement}
                      onChange={(e) => setSettingsDraft((d) => ({ ...d, announcement: e.target.value }))}
                      placeholder="Optional notice displayed to all signed-in users"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm text-white disabled:opacity-60"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-6 pt-2 text-xs text-[#C8C3D4]">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!adminSession.canManageSettings}
                      checked={settingsDraft.transfersEnabled}
                      onChange={(e) => setSettingsDraft((d) => ({ ...d, transfersEnabled: e.target.checked }))}
                      className="accent-[#7C3AED]"
                    />
                    <span>Enable outgoing transfers globally</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!adminSession.canManageSettings}
                      checked={settingsDraft.maintenanceMode}
                      onChange={(e) => setSettingsDraft((d) => ({ ...d, maintenanceMode: e.target.checked }))}
                      className="accent-[#DC2626]"
                    />
                    <span>Enable maintenance mode</span>
                  </label>
                </div>

                {adminSession.canManageSettings ? (
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-5 py-2.5 rounded-xl bg-[#5E239D] hover:bg-[#6E2CB8] disabled:opacity-50 text-white text-sm font-semibold"
                  >
                    {busy ? 'Saving...' : 'Save global settings'}
                  </button>
                ) : (
                  <p className="text-xs text-[#8E8B96]">Only Super Admins can modify global system settings.</p>
                )}
              </form>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
