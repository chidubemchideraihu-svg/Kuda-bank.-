import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { sendPasswordResetEmail, signOut } from 'firebase/auth';
import {
  ArrowLeftRight,
  Bell,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Home,
  Lock,
  LogOut,
  Search,
  Send,
  Settings,
  Shield,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react';
import { auth, parseFriendlyError } from '../lib/firebase';
import {
  formatNairaFromKobo,
  formatTimestamp,
  exportTransactionsCsv,
  getProviderLabel,
} from '../lib/format';
import {
  deleteBeneficiary,
  markAllNotificationsRead,
  markNotificationRead,
  setUserTransactionPin,
  updateUserProfile,
} from '../services/firestoreService';
import type {
  AdminSessionContext,
  BankTransaction,
  Beneficiary,
  SessionActivity,
  SystemSettings,
  UserAccount,
  UserNotification,
  Wallet,
} from '../types/fintech';
import { ReceiptView } from './ReceiptView';
import { TransferFlow } from './TransferFlow';
import { PWAInstallButton } from './PWAInstallButton';
import { usePWAInstall } from '../hooks/usePWAInstall';

type UserTab = 'home' | 'send' | 'transactions' | 'notifications' | 'settings';

interface UserDashboardProps {
  userAccount: UserAccount;
  wallet: Wallet;
  transactions: BankTransaction[];
  notifications: UserNotification[];
  beneficiaries: Beneficiary[];
  activity: SessionActivity[];
  settings: SystemSettings;
  adminSession: AdminSessionContext;
  onOpenAdmin: () => void;
}

export function UserDashboard({
  userAccount,
  wallet,
  transactions,
  notifications,
  beneficiaries,
  activity,
  settings,
  adminSession,
  onOpenAdmin,
}: UserDashboardProps) {
  const { isInstalled } = usePWAInstall();
  const [tab, setTab] = useState<UserTab>('home');
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null);
  const [repeatDraft, setRepeatDraft] = useState<{
    recipientAccount: string;
    recipientBank: string;
    recipientName: string;
    amountText: string;
    description: string;
    category: string;
  } | null>(null);

  const [txFilter, setTxFilter] = useState<string>('All');
  const [txSearch, setTxSearch] = useState('');
  const [contactSegment, setContactSegment] = useState<'Recents' | 'Beneficiaries'>('Recents');
  const [copiedAcct, setCopiedAcct] = useState(false);

  // Settings form state
  const [profileName, setProfileName] = useState(userAccount.displayName);
  const [profilePhone, setProfilePhone] = useState(userAccount.phone);
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [settingsMsg, setSettingsMsg] = useState('');
  const [settingsErr, setSettingsErr] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setProfileName(userAccount.displayName);
    setProfilePhone(userAccount.phone);
  }, [userAccount.displayName, userAccount.phone]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  // Always derive selected transaction from live Firestore snapshot so status updates appear instantly!
  const selectedTx = useMemo(
    () => (selectedTxId ? transactions.find((t) => t.id === selectedTxId) || null : null),
    [selectedTxId, transactions],
  );

  const filteredTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (txFilter !== 'All' && tx.status !== txFilter) return false;
      if (!q) return true;
      return (
        tx.recipientName.toLowerCase().includes(q) ||
        tx.senderName.toLowerCase().includes(q) ||
        tx.reference.toLowerCase().includes(q) ||
        tx.recipientBank.toLowerCase().includes(q) ||
        tx.description.toLowerCase().includes(q)
      );
    });
  }, [transactions, txFilter, txSearch]);

  const savedBeneficiaries = useMemo(
    () => beneficiaries.filter((b) => b.saved),
    [beneficiaries],
  );

  const handleToggleBalance = async () => {
    try {
      await updateUserProfile(userAccount.uid, userAccount.accountNumber, {
        hideBalance: !userAccount.hideBalance,
      });
    } catch {
      // ignore transient toggle error
    }
  };

  const handleCopyAccount = async () => {
    try {
      await navigator.clipboard.writeText(userAccount.accountNumber);
      setCopiedAcct(true);
      setTimeout(() => setCopiedAcct(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSettingsMsg('');
    setSettingsErr('');
    if (!profileName.trim()) {
      setSettingsErr('Display name cannot be empty.');
      return;
    }
    setSaving(true);
    try {
      await updateUserProfile(userAccount.uid, userAccount.accountNumber, {
        displayName: profileName.trim(),
        phone: profilePhone.trim(),
      });
      setSettingsMsg('Profile updated and synced to all devices.');
    } catch (err) {
      setSettingsErr(parseFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleSavePin = async (e: FormEvent) => {
    e.preventDefault();
    setSettingsMsg('');
    setSettingsErr('');
    if (!/^\d{4}$/.test(newPin)) {
      setSettingsErr('Transaction PIN must be exactly 4 digits.');
      return;
    }
    if (newPin !== confirmPin) {
      setSettingsErr('PIN confirmation does not match.');
      return;
    }
    setSaving(true);
    try {
      await setUserTransactionPin(userAccount.uid, newPin);
      setNewPin('');
      setConfirmPin('');
      setSettingsMsg('Transaction PIN saved and encrypted in the cloud.');
    } catch (err) {
      setSettingsErr(parseFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordReset = async () => {
    setSettingsMsg('');
    setSettingsErr('');
    try {
      await sendPasswordResetEmail(auth, userAccount.email);
      setSettingsMsg(`Password reset email sent to ${userAccount.email}.`);
    } catch (err) {
      setSettingsErr(parseFriendlyError(err));
    }
  };

  const navItems: Array<{ id: UserTab; label: string; icon: typeof Home }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'send', label: 'Send', icon: Send },
    { id: 'transactions', label: 'History', icon: ArrowLeftRight },
    { id: 'notifications', label: 'Alerts', icon: Bell },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  // Live Receipt View (takes full content area)
  if (selectedTx) {
    return (
      <div className="min-h-screen bg-[#09070B] text-white">
        <ReceiptView
          transaction={selectedTx}
          onBack={() => setSelectedTxId(null)}
          onRepeat={(tx) => {
            setSelectedTxId(null);
            setRepeatDraft({
              recipientAccount: tx.recipientAccount,
              recipientBank: tx.recipientBank,
              recipientName: tx.recipientName,
              amountText: (tx.amountKobo / 100).toFixed(2),
              description: tx.description,
              category: tx.category,
            });
            setTab('send');
          }}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09070B] text-white flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:justify-between bg-[#110C16] border-r border-[#241C2E] p-5 shrink-0 sticky top-0 h-screen">
        <div className="space-y-8">
          <div className="px-2">
            <span className="text-2xl font-extrabold tracking-tight text-white">kuda.</span>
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
                    setRepeatDraft(null);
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
                  {item.id === 'notifications' && unreadCount > 0 && (
                    <span className="text-xs font-mono text-[#C4A1FF]">{unreadCount}</span>
                  )}
                </button>
              );
            })}

            {adminSession.isAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="w-full mt-4 px-3.5 py-2.5 rounded-xl bg-[#5E239D] hover:bg-[#6E2CB8] text-white text-sm font-semibold flex items-center gap-3"
              >
                <Shield className="w-4 h-4" />
                <span>Admin Console</span>
              </button>
            )}
          </nav>
        </div>

        <div className="space-y-4 pt-4 border-t border-[#241C2E]">
          <PWAInstallButton variant="sidebar" showFallbackAlways />
          <div className="px-2 space-y-0.5">
            <div className="text-sm font-semibold text-white truncate">{userAccount.displayName}</div>
            <div className="text-xs text-[#8E8B96] truncate">{userAccount.email}</div>
          </div>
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
      <div className="flex-1 flex flex-col min-w-0 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] lg:pb-0">
        {/* Mobile Top Bar */}
        <header className="lg:hidden sticky top-0 z-20 min-h-14 pt-safe px-4 bg-[#110C16] border-b border-[#241C2E] flex items-center justify-between gap-2">
          <span className="text-lg font-extrabold tracking-tight text-white py-2">kuda.</span>
          <div className="flex items-center gap-2 py-2">
            <PWAInstallButton variant="compact" />
            {adminSession.isAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="px-3 py-1.5 rounded-lg bg-[#5E239D] text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Admin</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void signOut(auth)}
              aria-label="Sign out"
              className="w-9 h-9 rounded-lg bg-[#1E1826] flex items-center justify-center text-[#C8C3D4]"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* System Announcement / Maintenance Banner */}
        {(settings.maintenanceMode || settings.announcement) && (
          <div
            className={`px-4 lg:px-8 py-2.5 text-xs border-b ${
              settings.maintenanceMode
                ? 'bg-[#2A141A] border-[#7F1D1D] text-[#FCA5A5]'
                : 'bg-[#1B1525] border-[#382B4B] text-[#D7C4FF]'
            }`}
          >
            {settings.maintenanceMode
              ? 'Platform maintenance mode is active. Outgoing transfers are temporarily paused.'
              : settings.announcement}
          </div>
        )}

        <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {/* HOME VIEW */}
          {tab === 'home' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
                <div>
                  <h1 className="text-2xl font-bold text-white">
                    Welcome, {userAccount.displayName.split(' ')[0]}
                  </h1>
                  <div className="text-xs text-[#8E8B96] mt-1 flex flex-wrap items-center gap-2">
                    <span>{userAccount.tier}</span>
                    <span aria-hidden="true">·</span>
                    <span className={userAccount.status === 'active' ? 'text-[#26C281]' : 'text-[#F87171]'}>
                      Account {userAccount.status}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Synced across devices</span>
                  </div>
                </div>
              </div>

              {/* Balance Hero Card */}
              <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl p-6 space-y-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[#9A95A6]">Available NGN Balance</div>
                    <div className="text-4xl font-bold font-mono tabular-nums text-white tracking-tight">
                      {userAccount.hideBalance ? '₦••••••' : formatNairaFromKobo(wallet.balanceKobo)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleBalance}
                    aria-label={userAccount.hideBalance ? 'Show balance' : 'Hide balance'}
                    className="w-10 h-10 rounded-xl bg-[#241C2E] hover:bg-[#31263F] flex items-center justify-center text-[#C8C3D4]"
                  >
                    {userAccount.hideBalance ? <Eye className="w-5 h-5" /> : <EyeOff className="w-5 h-5" />}
                  </button>
                </div>

                <div className="pt-4 border-t border-[#241C2E] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div>
                      <div className="text-xs text-[#8E8B96]">Account Number · {userAccount.bankName}</div>
                      <div className="text-base font-bold font-mono tabular-nums text-white mt-0.5">
                        {userAccount.accountNumber}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyAccount}
                      className="px-3 py-1.5 rounded-lg bg-[#241C2E] hover:bg-[#31263F] text-xs font-semibold text-[#C4A1FF] flex items-center gap-1.5"
                    >
                      {copiedAcct ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedAcct ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setRepeatDraft(null);
                      setTab('send');
                    }}
                    className="px-5 py-2.5 rounded-xl bg-[#5E239D] hover:bg-[#6E2CB8] text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <Send className="w-4 h-4" />
                    <span>Send Money</span>
                  </button>
                </div>
              </div>

              {/* Compact Summary Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-[#16111B] border border-[#261F2F] rounded-xl p-4 space-y-1">
                  <div className="text-xs text-[#8E8B96]">Total Credits</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#26C281]">
                    {userAccount.hideBalance ? '••••' : formatNairaFromKobo(wallet.totalCreditsKobo)}
                  </div>
                </div>
                <div className="bg-[#16111B] border border-[#261F2F] rounded-xl p-4 space-y-1">
                  <div className="text-xs text-[#8E8B96]">Total Debits</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-white">
                    {userAccount.hideBalance ? '••••' : formatNairaFromKobo(wallet.totalDebitsKobo)}
                  </div>
                </div>
                <div className="bg-[#16111B] border border-[#261F2F] rounded-xl p-4 space-y-1">
                  <div className="text-xs text-[#8E8B96]">Transactions</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-white">
                    {transactions.length}
                  </div>
                </div>
              </div>

              {/* Recent Transactions */}
              <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#241C2E] flex items-center justify-between">
                  <h2 className="text-sm font-bold text-white">Recent Transactions</h2>
                  {transactions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setTab('transactions')}
                      className="text-xs font-semibold text-[#C4A1FF] hover:underline"
                    >
                      View all
                    </button>
                  )}
                </div>

                {transactions.length === 0 ? (
                  <div className="p-8 text-center space-y-2">
                    <p className="text-sm font-medium text-[#C8C3D4]">No transactions yet</p>
                    <p className="text-xs text-[#8E8B96]">
                      Your cloud-synchronized transfers and deposits will appear here in real time.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#241C2E]">
                    {transactions.slice(0, 6).map((tx) => {
                      const statusColor =
                        tx.status === 'Completed' || tx.status === 'Send'
                          ? 'text-[#26C281]'
                          : tx.status === 'Failed' || tx.status === 'Reversed'
                            ? 'text-[#F87171]'
                            : 'text-[#F5B041]';
                      return (
                        <button
                          key={tx.id}
                          type="button"
                          onClick={() => setSelectedTxId(tx.id)}
                          className="w-full px-5 py-3.5 hover:bg-[#1E1826] flex items-center justify-between gap-4 text-left"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-white truncate">
                              {tx.direction === 'credit' ? tx.senderName : tx.recipientName}
                            </div>
                            <div className="text-xs text-[#8E8B96] mt-0.5 truncate">
                              {formatTimestamp(tx.createdAt)} ·{' '}
                              <span className={statusColor}>
                                {tx.status === 'Processing' ? 'In progress' : tx.status}
                              </span>
                            </div>
                          </div>
                          <div
                            className={`text-sm font-bold font-mono tabular-nums shrink-0 ${
                              tx.direction === 'credit' ? 'text-[#26C281]' : 'text-white'
                            }`}
                          >
                            {formatNairaFromKobo(tx.amountKobo, true, tx.direction)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SEND MONEY VIEW */}
          {tab === 'send' && (
            <div className="space-y-6">
              <TransferFlow
                userAccount={userAccount}
                wallet={wallet}
                beneficiaries={beneficiaries}
                settings={settings}
                initialDraft={repeatDraft || undefined}
                onCancel={() => {
                  setRepeatDraft(null);
                  setTab('home');
                }}
                onSuccess={(tx) => {
                  setRepeatDraft(null);
                  setSelectedTxId(tx.id);
                }}
              />

              {/* Saved Beneficiaries Manager */}
              <div className="max-w-xl mx-auto px-4 space-y-3 pb-6">
                <div className="flex items-center gap-1 p-1 bg-[#16111B] border border-[#261F2F] rounded-xl w-fit">
                  {(['Recents', 'Beneficiaries'] as const).map((seg) => (
                    <button
                      key={seg}
                      type="button"
                      onClick={() => setContactSegment(seg)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold ${
                        contactSegment === seg ? 'bg-[#261E31] text-white' : 'text-[#8E8B96]'
                      }`}
                    >
                      {seg}
                    </button>
                  ))}
                </div>
                {(contactSegment === 'Recents' ? beneficiaries : savedBeneficiaries).length === 0 ? (
                  <p className="text-xs text-[#8E8B96]">
                    {contactSegment === 'Recents'
                      ? 'No recent recipients yet.'
                      : 'No saved beneficiaries yet.'}
                  </p>
                ) : (
                  <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl divide-y divide-[#241C2E]">
                    {(contactSegment === 'Recents' ? beneficiaries : savedBeneficiaries).map((b) => {
                      const badge = getProviderLabel(b.bankName);
                      return (
                        <div key={b.id} className="px-4 py-3 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className="w-9 h-9 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0"
                              style={{ backgroundColor: badge.color }}
                            >
                              {badge.code}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white truncate uppercase">{b.name}</div>
                              <div className="text-xs text-[#8E8B96] truncate">
                                {b.bankName} · <span className="font-mono">{b.accountNumber}</span>
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            aria-label={`Remove ${b.name}`}
                            onClick={() => void deleteBeneficiary(userAccount.uid, b.id)}
                            className="p-2 rounded-lg text-[#8E8B96] hover:text-[#F87171]"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TRANSACTIONS HISTORY VIEW */}
          {tab === 'transactions' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h1 className="text-2xl font-bold text-white">Transaction History</h1>
                {filteredTransactions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => exportTransactionsCsv(filteredTransactions)}
                    className="px-4 py-2 rounded-xl bg-[#1E1826] border border-[#2C2436] hover:bg-[#282032] text-xs font-semibold text-white flex items-center gap-2 w-fit"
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
                    placeholder="Search reference, recipient, bank..."
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#16111B] border border-[#261F2F] text-sm text-white placeholder-[#6F6A7A] focus:outline-none focus:border-[#7C3AED]"
                  />
                </div>
                <div className="flex items-center gap-1 p-1 bg-[#16111B] border border-[#261F2F] rounded-xl overflow-x-auto">
                  {['All', 'Processing', 'Completed', 'Send', 'Pending', 'Reversed', 'Failed'].map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setTxFilter(status)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                        txFilter === status ? 'bg-[#261E31] text-white' : 'text-[#8E8B96] hover:text-white'
                      }`}
                    >
                      {status}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl overflow-hidden">
                {filteredTransactions.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <p className="text-sm font-medium text-[#C8C3D4]">No transactions yet</p>
                    <p className="text-xs text-[#8E8B96]">Transactions matching your filters will show up here.</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-[#241C2E] text-xs text-[#8E8B96]">
                        <tr>
                          <th className="px-5 py-3 font-medium">Counterparty</th>
                          <th className="px-5 py-3 font-medium">Reference</th>
                          <th className="px-5 py-3 font-medium">Status</th>
                          <th className="px-5 py-3 font-medium">Date</th>
                          <th className="px-5 py-3 font-medium text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#241C2E]">
                        {filteredTransactions.map((tx) => {
                          const statusColor =
                            tx.status === 'Completed' || tx.status === 'Send'
                              ? 'text-[#26C281]'
                              : tx.status === 'Failed' || tx.status === 'Reversed'
                                ? 'text-[#F87171]'
                                : 'text-[#F5B041]';
                          return (
                            <tr
                              key={tx.id}
                              onClick={() => setSelectedTxId(tx.id)}
                              className="hover:bg-[#1E1826] cursor-pointer"
                            >
                              <td className="px-5 py-3.5">
                                <div className="font-semibold text-white">
                                  {tx.direction === 'credit' ? tx.senderName : tx.recipientName}
                                </div>
                                <div className="text-xs text-[#8E8B96]">{tx.recipientBank}</div>
                              </td>
                              <td className="px-5 py-3.5 font-mono text-xs text-[#B7B2C2]">{tx.reference}</td>
                              <td className={`px-5 py-3.5 text-xs font-semibold ${statusColor}`}>
                                {tx.status === 'Processing' ? 'In progress' : tx.status}
                              </td>
                              <td className="px-5 py-3.5 text-xs text-[#8E8B96] whitespace-nowrap">
                                {formatTimestamp(tx.createdAt)}
                              </td>
                              <td
                                className={`px-5 py-3.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                                  tx.direction === 'credit' ? 'text-[#26C281]' : 'text-white'
                                }`}
                              >
                                {formatNairaFromKobo(tx.amountKobo, true, tx.direction)}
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

          {/* NOTIFICATIONS VIEW */}
          {tab === 'notifications' && (
            <div className="space-y-5 max-w-3xl">
              <div className="flex items-center justify-between gap-4">
                <h1 className="text-2xl font-bold text-white">Notifications</h1>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void markAllNotificationsRead(userAccount.uid, notifications)}
                    className="text-xs font-semibold text-[#C4A1FF] hover:underline"
                  >
                    Mark all read
                  </button>
                )}
              </div>

              <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl overflow-hidden">
                {notifications.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <p className="text-sm font-medium text-[#C8C3D4]">No notifications yet</p>
                    <p className="text-xs text-[#8E8B96]">
                      Credits, transfer status updates, and security alerts will sync here live.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[#241C2E]">
                    {notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          if (!n.read) void markNotificationRead(userAccount.uid, n.id);
                          if (n.relatedTxId) setSelectedTxId(n.relatedTxId);
                        }}
                        className="w-full px-5 py-4 text-left hover:bg-[#1E1826] flex items-start justify-between gap-4"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className={`text-sm ${n.read ? 'font-medium text-[#C8C3D4]' : 'font-bold text-white'}`}>
                            {n.title}
                          </div>
                          <p className="text-xs text-[#8E8B96] leading-relaxed">{n.message}</p>
                        </div>
                        <span className="text-xs text-[#7E788A] whitespace-nowrap shrink-0">
                          {formatTimestamp(n.createdAt)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SETTINGS & PROFILE VIEW */}
          {tab === 'settings' && (
            <div className="space-y-6 max-w-3xl">
              <h1 className="text-2xl font-bold text-white">Profile & Security</h1>

              {settingsErr && (
                <div className="p-3.5 rounded-lg bg-[#2A141A] border border-[#7F1D1D] text-xs text-[#FCA5A5]">
                  {settingsErr}
                </div>
              )}
              {settingsMsg && (
                <div className="p-3.5 rounded-lg bg-[#11261E] border border-[#166534] text-xs text-[#86EFAC]">
                  {settingsMsg}
                </div>
              )}

              {/* Account Identity */}
              <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Users className="w-4 h-4 text-[#A864F5]" />
                  <span>Account Identity</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <div className="text-[#8E8B96]">Permanent User ID</div>
                    <div className="font-mono text-white mt-0.5 break-all">{userAccount.uid}</div>
                  </div>
                  <div>
                    <div className="text-[#8E8B96]">Account Number</div>
                    <div className="font-mono text-white mt-0.5">{userAccount.accountNumber}</div>
                  </div>
                  <div>
                    <div className="text-[#8E8B96]">Verified Email</div>
                    <div className="text-white mt-0.5">{userAccount.email}</div>
                  </div>
                  <div>
                    <div className="text-[#8E8B96]">Account Status · Tier</div>
                    <div className="text-white mt-0.5 capitalize">
                      {userAccount.status} · {userAccount.tier}
                    </div>
                  </div>
                </div>

                <form onSubmit={handleSaveProfile} className="pt-4 border-t border-[#241C2E] grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="prof-name" className="block text-xs font-medium text-[#C8C3D4]">
                      Display Name
                    </label>
                    <input
                      id="prof-name"
                      type="text"
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="prof-phone" className="block text-xs font-medium text-[#C8C3D4]">
                      Phone Number
                    </label>
                    <input
                      id="prof-phone"
                      type="tel"
                      value={profilePhone}
                      onChange={(e) => setProfilePhone(e.target.value)}
                      placeholder="+234..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm text-white focus:outline-none focus:border-[#7C3AED]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      disabled={saving}
                      className="px-4 py-2.5 rounded-xl bg-[#5E239D] hover:bg-[#6E2CB8] disabled:opacity-50 text-white text-xs font-semibold"
                    >
                      {saving ? 'Saving...' : 'Save profile changes'}
                    </button>
                  </div>
                </form>
              </div>

              {/* Transaction PIN & Password */}
              <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Lock className="w-4 h-4 text-[#A864F5]" />
                  <span>Transaction PIN & Password</span>
                </div>
                <p className="text-xs text-[#8E8B96]">
                  Status:{' '}
                  <span className="text-white font-semibold">
                    {userAccount.pinHash ? '4-digit PIN configured' : 'PIN not set yet'}
                  </span>
                </p>

                <form onSubmit={handleSavePin} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="New 4-digit PIN"
                    className="px-3.5 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm font-mono text-white focus:outline-none focus:border-[#7C3AED]"
                  />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="Confirm 4-digit PIN"
                    className="px-3.5 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm font-mono text-white focus:outline-none focus:border-[#7C3AED]"
                  />
                  <div className="sm:col-span-2 flex flex-wrap gap-3">
                    <button
                      type="submit"
                      disabled={saving}
                      className="px-4 py-2.5 rounded-xl bg-[#5E239D] hover:bg-[#6E2CB8] disabled:opacity-50 text-white text-xs font-semibold"
                    >
                      {userAccount.pinHash ? 'Update Transaction PIN' : 'Set Transaction PIN'}
                    </button>
                    <button
                      type="button"
                      onClick={handlePasswordReset}
                      className="px-4 py-2.5 rounded-xl bg-[#241C2E] hover:bg-[#31263F] text-white text-xs font-semibold"
                    >
                      Send password reset email
                    </button>
                  </div>
                </form>
              </div>

              {/* Cross-Device Security Activity */}
              <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl overflow-hidden">
                <div className="px-6 py-4 border-b border-[#241C2E]">
                  <h2 className="text-sm font-bold text-white">Recent Device & Security Activity</h2>
                </div>
                {activity.length === 0 ? (
                  <p className="p-6 text-xs text-[#8E8B96]">No recorded activity yet.</p>
                ) : (
                  <div className="divide-y divide-[#241C2E]">
                    {activity.map((item) => (
                      <div key={item.id} className="px-6 py-3 flex items-center justify-between gap-4 text-xs">
                        <div>
                          <div className="text-white font-medium">{item.event}</div>
                          <div className="text-[#8E8B96] mt-0.5">{item.deviceLabel}</div>
                        </div>
                        <div className="text-[#7E788A] whitespace-nowrap">{formatTimestamp(item.createdAt)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Install App (Android & iPhone) */}
              <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl p-6 space-y-3">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Smartphone className="w-4 h-4 text-[#A864F5]" />
                  <span>Install App</span>
                </div>
                {isInstalled ? (
                  <p className="text-xs text-[#26C281]">
                    Kuda is installed on this device and running in app mode.
                  </p>
                ) : (
                  <>
                    <p className="text-xs text-[#8E8B96] leading-relaxed">
                      Add Kuda to your Android or iPhone Home Screen for full-screen access with real-time
                      cloud sync.
                    </p>
                    <PWAInstallButton variant="full" showFallbackAlways />
                  </>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (56px content + safe-area inset for iPhone Home Indicator) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-20 pb-safe bg-[#110C16] border-t border-[#241C2E]">
        <div className="h-14 grid grid-cols-5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setRepeatDraft(null);
                  setTab(item.id);
                }}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                  active ? 'text-[#C4A1FF]' : 'text-[#8E8B96]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
