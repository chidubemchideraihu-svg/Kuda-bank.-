import { useEffect, useState } from 'react';
import { ArrowLeft, Delete, Lock, Search } from 'lucide-react';
import {
  NIGERIAN_BANKS,
  type BankTransaction,
  type Beneficiary,
  type SystemSettings,
  type UserAccount,
  type Wallet,
} from '../types/fintech';
import {
  createOutgoingTransfer,
  lookupAccountByNumber,
  setUserTransactionPin,
} from '../services/firestoreService';
import { generateDocId, verifyPinHash } from '../lib/crypto';
import { parseFriendlyError } from '../lib/firebase';
import { formatNairaFromKobo, getProviderLabel, parseNairaInputToKobo } from '../lib/format';

interface TransferDraft {
  recipientAccount: string;
  recipientBank: string;
  recipientName: string;
  amountText: string;
  description: string;
  category: string;
  saveBeneficiary: boolean;
}

interface TransferFlowProps {
  userAccount: UserAccount;
  wallet: Wallet;
  beneficiaries: Beneficiary[];
  settings: SystemSettings;
  initialDraft?: Partial<TransferDraft>;
  onCancel: () => void;
  onSuccess: (tx: BankTransaction) => void;
}

type Step = 'recipient' | 'amount' | 'review';

export function TransferFlow({
  userAccount,
  wallet,
  beneficiaries,
  settings,
  initialDraft,
  onCancel,
  onSuccess,
}: TransferFlowProps) {
  const [step, setStep] = useState<Step>(
    initialDraft?.recipientAccount && initialDraft?.recipientName ? 'amount' : 'recipient',
  );
  const [draft, setDraft] = useState<TransferDraft>({
    recipientAccount: initialDraft?.recipientAccount || '',
    recipientBank: initialDraft?.recipientBank || 'Kuda Microfinance Bank',
    recipientName: initialDraft?.recipientName || '',
    amountText: initialDraft?.amountText || '',
    description: initialDraft?.description || '',
    category: initialDraft?.category || 'General',
    saveBeneficiary: false,
  });

  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupStatus, setLookupStatus] = useState('');
  const [error, setError] = useState('');
  const [pinBuffer, setPinBuffer] = useState('');
  const [newPinSetup, setNewPinSetup] = useState('');
  const [confirmPinSetup, setConfirmPinSetup] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateDocId('tx'));

  const hasPin = Boolean(userAccount.pinHash && userAccount.pinSalt);
  const amountKobo = parseNairaInputToKobo(draft.amountText);
  const insufficientFunds = amountKobo > wallet.balanceKobo;
  const exceedsLimit = amountKobo > settings.maxSingleTransferKobo;
  const transfersBlocked = !settings.transfersEnabled || settings.maintenanceMode || userAccount.status !== 'active';

  // Auto-resolve Kuda account numbers from non-PII cloud directory
  useEffect(() => {
    const clean = draft.recipientAccount.replace(/\D/g, '');
    if (clean.length !== 10) {
      setLookupStatus('');
      return;
    }
    let cancelled = false;
    const runLookup = async () => {
      setLookupBusy(true);
      setLookupStatus('');
      try {
        const entry = await lookupAccountByNumber(clean);
        if (cancelled) return;
        if (entry) {
          setDraft((d) => ({
            ...d,
            recipientAccount: clean,
            recipientBank: entry.bankName,
            recipientName: entry.displayName.toUpperCase(),
          }));
          setLookupStatus(`Verified Kuda account: ${entry.displayName.toUpperCase()}`);
        } else {
          setLookupStatus('No Kuda user found with that account number. Enter recipient name to transfer externally.');
        }
      } catch {
        if (!cancelled) setLookupStatus('');
      } finally {
        if (!cancelled) setLookupBusy(false);
      }
    };
    void runLookup();
    return () => {
      cancelled = true;
    };
  }, [draft.recipientAccount]);

  const handleSelectBeneficiary = (b: Beneficiary) => {
    setDraft((d) => ({
      ...d,
      recipientAccount: b.accountNumber,
      recipientBank: b.bankName,
      recipientName: b.name.toUpperCase(),
    }));
    setError('');
    setStep('amount');
  };

  const handleContinueToAmount = () => {
    setError('');
    const acct = draft.recipientAccount.replace(/\D/g, '');
    if (acct.length !== 10) {
      setError('Enter a valid 10-digit account number.');
      return;
    }
    if (!draft.recipientBank) {
      setError('Choose a destination bank.');
      return;
    }
    if (!draft.recipientName.trim()) {
      setError('Enter the recipient name.');
      return;
    }
    setDraft((d) => ({ ...d, recipientAccount: acct, recipientName: d.recipientName.trim().toUpperCase() }));
    setStep('amount');
  };

  const handleContinueToReview = () => {
    setError('');
    if (transfersBlocked) {
      setError(
        settings.maintenanceMode
          ? 'Transfers are temporarily paused during maintenance.'
          : !settings.transfersEnabled
            ? 'Outgoing transfers are currently disabled by the administrator.'
            : `Your account is ${userAccount.status}. Transfers are unavailable.`,
      );
      return;
    }
    if (amountKobo <= 0) {
      setError('Enter a transfer amount greater than ₦0.00.');
      return;
    }
    if (insufficientFunds) {
      setError('Insufficient funds');
      return;
    }
    if (exceedsLimit) {
      setError(`Exceeds single transfer limit of ${formatNairaFromKobo(settings.maxSingleTransferKobo)}.`);
      return;
    }
    setPinBuffer('');
    setIdempotencyKey(generateDocId('tx'));
    setStep('review');
  };

  const submitTransfer = async (pinToVerify: string) => {
    if (submitting) return;
    setError('');

    if (amountKobo > wallet.balanceKobo) {
      setError('Insufficient funds');
      setPinBuffer('');
      return;
    }

    const ok = await verifyPinHash(pinToVerify, userAccount.pinSalt, userAccount.pinHash);
    if (!ok) {
      setError('Incorrect Transaction PIN.');
      setPinBuffer('');
      return;
    }

    setSubmitting(true);
    try {
      const tx = await createOutgoingTransfer({
        user: userAccount,
        wallet,
        recipientName: draft.recipientName,
        recipientBank: draft.recipientBank,
        recipientAccount: draft.recipientAccount,
        amountKobo,
        description: draft.description,
        category: draft.category,
        saveBeneficiary: draft.saveBeneficiary,
        idempotencyKey,
      });
      onSuccess(tx);
    } catch (err) {
      setError(parseFriendlyError(err));
      setPinBuffer('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeypadDigit = (digit: string) => {
    if (submitting || pinBuffer.length >= 4) return;
    setError('');
    const next = `${pinBuffer}${digit}`;
    setPinBuffer(next);
    if (next.length === 4) {
      void submitTransfer(next);
    }
  };

  const handleKeypadBackspace = () => {
    if (submitting) return;
    setError('');
    setPinBuffer((prev) => prev.slice(0, -1));
  };

  const handleCreatePin = async () => {
    setError('');
    if (!/^\d{4}$/.test(newPinSetup)) {
      setError('Choose a 4-digit numeric PIN.');
      return;
    }
    if (newPinSetup !== confirmPinSetup) {
      setError('PIN confirmation does not match.');
      return;
    }
    setSubmitting(true);
    try {
      await setUserTransactionPin(userAccount.uid, newPinSetup);
      setNewPinSetup('');
      setConfirmPinSetup('');
      setPinBuffer('');
    } catch (err) {
      setError(parseFriendlyError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const provider = getProviderLabel(draft.recipientBank);

  // STEP 1: Recipient
  if (step === 'recipient') {
    return (
      <div className="max-w-xl mx-auto px-4 py-6 space-y-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onCancel}
            className="w-10 h-10 rounded-xl bg-[#1C1623] border border-[#2B2336] flex items-center justify-center text-white"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-base font-bold text-white">Send Money</h1>
          <span className="w-10" />
        </div>

        <div className="space-y-3">
          <h2 className="text-xs font-semibold text-[#A9A3B5]">Recents</h2>
          {beneficiaries.length === 0 ? (
            <p className="text-xs text-[#8E8B96] py-2">No recent recipients yet</p>
          ) : (
            <div className="grid grid-cols-1 gap-2">
              {beneficiaries.slice(0, 6).map((b) => {
                const badge = getProviderLabel(b.bankName);
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handleSelectBeneficiary(b)}
                    className="w-full p-3.5 rounded-xl bg-[#16111B] border border-[#261F2F] hover:bg-[#1E1826] flex items-center justify-between gap-3 text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-10 h-10 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0"
                        style={{ backgroundColor: badge.color }}
                      >
                        {badge.code}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate uppercase">{b.name}</div>
                        <div className="text-xs text-[#8E8B96] truncate">
                          {b.bankName} · <span className="font-mono">{b.accountNumber}</span>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl p-5 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="tx-acct" className="block text-xs font-medium text-[#C8C3D4]">
              Account Number (10 digits)
            </label>
            <div className="relative">
              <input
                id="tx-acct"
                type="text"
                inputMode="numeric"
                maxLength={10}
                value={draft.recipientAccount}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, recipientAccount: e.target.value.replace(/\D/g, '').slice(0, 10) }))
                }
                placeholder="2012345678"
                className="w-full px-3.5 py-3 pr-10 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm font-mono tabular-nums text-white placeholder-[#6F6A7A] focus:outline-none focus:border-[#7C3AED]"
              />
              <Search className="w-4 h-4 text-[#7E788A] absolute right-3.5 top-1/2 -translate-y-1/2" />
            </div>
            {lookupBusy && <p className="text-xs text-[#A9A3B5]">Looking up account directory...</p>}
            {!lookupBusy && lookupStatus && <p className="text-xs text-[#A8C5F5]">{lookupStatus}</p>}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="tx-bank" className="block text-xs font-medium text-[#C8C3D4]">
              Destination Bank
            </label>
            <select
              id="tx-bank"
              value={draft.recipientBank}
              onChange={(e) => setDraft((d) => ({ ...d, recipientBank: e.target.value }))}
              className="w-full px-3.5 py-3 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm text-white focus:outline-none focus:border-[#7C3AED]"
            >
              {NIGERIAN_BANKS.map((bank) => (
                <option key={bank} value={bank} className="bg-[#16111B]">
                  {bank}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="tx-name" className="block text-xs font-medium text-[#C8C3D4]">
              Recipient Name
            </label>
            <input
              id="tx-name"
              type="text"
              maxLength={120}
              value={draft.recipientName}
              onChange={(e) => setDraft((d) => ({ ...d, recipientName: e.target.value }))}
              placeholder="Recipient full name"
              className="w-full px-3.5 py-3 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm text-white placeholder-[#6F6A7A] focus:outline-none focus:border-[#7C3AED]"
            />
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-[#2A141A] border border-[#7F1D1D] text-xs text-[#FCA5A5]">{error}</div>
          )}

          <button
            type="button"
            onClick={handleContinueToAmount}
            className="w-full py-3.5 rounded-xl bg-[#5E239D] hover:bg-[#6E2CB8] text-white text-sm font-semibold"
          >
            Next
          </button>
        </div>
      </div>
    );
  }

  // STEP 2: Amount
  if (step === 'amount') {
    return (
      <div className="max-w-xl mx-auto px-4 py-6 space-y-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setError('');
              setStep('recipient');
            }}
            className="w-10 h-10 rounded-xl bg-[#1C1623] border border-[#2B2336] flex items-center justify-center text-white"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-base font-bold text-white">Enter Amount</h1>
          <span className="w-10" />
        </div>

        <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl p-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-11 h-11 rounded-full flex items-center justify-center text-white font-bold text-sm shrink-0"
              style={{ backgroundColor: provider.color }}
            >
              {provider.code}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-white uppercase truncate">{draft.recipientName}</div>
              <div className="text-xs text-[#8E8B96] truncate">
                {draft.recipientBank} · <span className="font-mono">{draft.recipientAccount}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl p-5 space-y-5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#A9A3B5]">Available Balance</span>
            <span className="font-mono tabular-nums font-semibold text-white">
              {formatNairaFromKobo(wallet.balanceKobo)}
            </span>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="tx-amount" className="sr-only">
              Amount in Naira
            </label>
            <div className="flex items-center gap-2 border-b border-[#2C2436] pb-3">
              <span className={`text-3xl font-bold font-mono ${insufficientFunds ? 'text-[#F87171]' : 'text-white'}`}>
                ₦
              </span>
              <input
                id="tx-amount"
                type="text"
                inputMode="decimal"
                value={draft.amountText}
                onChange={(e) => {
                  const raw = e.target.value.replace(/[^0-9.]/g, '');
                  const parts = raw.split('.');
                  const sanitized = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : raw;
                  setDraft((d) => ({ ...d, amountText: sanitized }));
                  setError('');
                }}
                placeholder="0.00"
                className={`w-full bg-transparent text-3xl font-bold font-mono tabular-nums focus:outline-none placeholder-[#524B5E] ${
                  insufficientFunds ? 'text-[#F87171]' : 'text-white'
                }`}
              />
            </div>
            {insufficientFunds && (
              <p className="text-xs font-semibold text-[#F87171]">Insufficient funds</p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="tx-category" className="block text-xs font-medium text-[#C8C3D4]">
                Category
              </label>
              <select
                id="tx-category"
                value={draft.category}
                onChange={(e) => setDraft((d) => ({ ...d, category: e.target.value }))}
                className="w-full px-3 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm text-white focus:outline-none focus:border-[#7C3AED]"
              >
                {['General', 'Family', 'Bills', 'Food', 'Transport', 'Business'].map((c) => (
                  <option key={c} value={c} className="bg-[#16111B]">
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="tx-desc" className="block text-xs font-medium text-[#C8C3D4]">
                  What's this for?
                </label>
                <span className="text-xs text-[#7E788A] tabular-nums">{draft.description.length}/100</span>
              </div>
              <input
                id="tx-desc"
                type="text"
                maxLength={100}
                value={draft.description}
                onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                placeholder="Optional note"
                className="w-full px-3 py-2.5 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-sm text-white placeholder-[#6F6A7A] focus:outline-none focus:border-[#7C3AED]"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-[#C8C3D4] cursor-pointer">
            <input
              type="checkbox"
              checked={draft.saveBeneficiary}
              onChange={(e) => setDraft((d) => ({ ...d, saveBeneficiary: e.target.checked }))}
              className="accent-[#7C3AED]"
            />
            <span>Save recipient to Beneficiaries</span>
          </label>

          {error && (
            <div className="p-3 rounded-lg bg-[#2A141A] border border-[#7F1D1D] text-xs text-[#FCA5A5]">{error}</div>
          )}

          <button
            type="button"
            disabled={amountKobo <= 0 || insufficientFunds || transfersBlocked}
            onClick={handleContinueToReview}
            className="w-full py-3.5 rounded-xl bg-[#5E239D] hover:bg-[#6E2CB8] disabled:opacity-40 text-white text-sm font-semibold"
          >
            Confirm
          </button>
        </div>
      </div>
    );
  }

  // STEP 3: Review & Kuda-style Transaction PIN dock
  return (
    <div className="min-h-[calc(100vh-4rem)] flex flex-col justify-between max-w-xl mx-auto pt-4">
      <div className="px-4 space-y-6">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              setError('');
              setPinBuffer('');
              setStep('amount');
            }}
            className="w-10 h-10 rounded-xl bg-[#1C1623] border border-[#2B2336] flex items-center justify-center text-white"
            aria-label="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-base font-bold text-white">Review</h1>
          <span className="w-10" />
        </div>

        <div className="flex flex-col items-center text-center space-y-3 py-2">
          <div
            className="w-14 h-14 rounded-full flex items-center justify-center text-white text-xl font-bold"
            style={{ backgroundColor: provider.color }}
          >
            {provider.code}
          </div>
          <div className="text-xs font-bold uppercase tracking-wide text-white">{draft.recipientName}</div>
          <div className="text-4xl font-bold font-mono tabular-nums text-white">
            {formatNairaFromKobo(amountKobo)}
          </div>
        </div>

        <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl px-5 py-4 flex items-center justify-between text-sm">
          <span className="text-[#9A95A6]">From:</span>
          <span className="font-semibold text-white">NGN Balance</span>
        </div>
      </div>

      {/* Flush Rounded-Top Kuda Transaction PIN Dock */}
      <div className="mt-6 bg-[#18131E] border-t border-x border-[#2C2436] rounded-t-3xl px-6 pt-6 pb-6 space-y-5">
        {!hasPin ? (
          <div className="space-y-4">
            <div className="flex items-center justify-center gap-2 text-sm font-semibold text-white">
              <Lock className="w-4 h-4 text-[#A864F5]" />
              <span>Set Your 4-Digit Transaction PIN</span>
            </div>
            <p className="text-xs text-center text-[#9A95A6]">
              Your PIN is encrypted and synchronized across all your devices.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={newPinSetup}
                onChange={(e) => setNewPinSetup(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="New PIN"
                className="px-3.5 py-3 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-center font-mono text-white focus:outline-none focus:border-[#7C3AED]"
              />
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={confirmPinSetup}
                onChange={(e) => setConfirmPinSetup(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="Confirm PIN"
                className="px-3.5 py-3 rounded-xl bg-[#0F0B13] border border-[#2C2436] text-center font-mono text-white focus:outline-none focus:border-[#7C3AED]"
              />
            </div>
            {error && <p className="text-xs text-center text-[#F87171]">{error}</p>}
            <button
              type="button"
              disabled={submitting}
              onClick={handleCreatePin}
              className="w-full py-3 rounded-xl bg-[#5E239D] hover:bg-[#6E2CB8] text-white text-sm font-semibold"
            >
              {submitting ? 'Saving PIN...' : 'Save Transaction PIN'}
            </button>
          </div>
        ) : (
          <>
            <div className="flex flex-col items-center gap-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Lock className="w-4 h-4 text-[#A864F5]" />
                <span>Enter Your Transaction Pin</span>
              </div>

              <div className="flex items-center gap-4 py-1" aria-label="Transaction PIN digits entered">
                {[0, 1, 2, 3].map((idx) => (
                  <span
                    key={idx}
                    className={`w-3.5 h-3.5 rounded-full ${
                      idx < pinBuffer.length ? 'bg-[#A864F5]' : 'bg-[#3A3147]'
                    }`}
                  />
                ))}
              </div>

              {error && <p className="text-xs font-medium text-[#F87171]">{error}</p>}
              {submitting && <p className="text-xs text-[#C4A1FF]">Submitting transfer to cloud ledger...</p>}
            </div>

            <div className="grid grid-cols-3 gap-3 max-w-sm mx-auto">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  disabled={submitting}
                  onClick={() => handleKeypadDigit(digit)}
                  className="h-14 rounded-xl bg-[#241D2E] hover:bg-[#31273F] text-white text-xl font-semibold tabular-nums"
                >
                  {digit}
                </button>
              ))}
              <div />
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleKeypadDigit('0')}
                className="h-14 rounded-xl bg-[#241D2E] hover:bg-[#31273F] text-white text-xl font-semibold tabular-nums"
              >
                0
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleKeypadBackspace}
                aria-label="Backspace"
                className="h-14 rounded-xl bg-white hover:bg-[#F3F4F6] text-[#111827] flex items-center justify-center"
              >
                <Delete className="w-5 h-5" />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
