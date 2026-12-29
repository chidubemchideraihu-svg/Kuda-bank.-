import { useState } from 'react';
import { ArrowLeft, Check, Copy, Download, FileText, Repeat2, Share2, XCircle, Clock } from 'lucide-react';
import type { BankTransaction } from '../types/fintech';
import {
  buildPdfBlobFromJpeg,
  downloadDataUrl,
  formatNairaFromKobo,
  formatTimestamp,
  generateReceiptJpgDataUrl,
  getProviderLabel,
} from '../lib/format';

interface ReceiptViewProps {
  transaction: BankTransaction;
  onBack: () => void;
  onRepeat?: (tx: BankTransaction) => void;
}

export function ReceiptView({ transaction, onBack, onRepeat }: ReceiptViewProps) {
  const [copied, setCopied] = useState(false);
  const [showSharePanel, setShowSharePanel] = useState(false);
  const [shareNote, setShareNote] = useState('');

  const isProcessing = transaction.status === 'Processing';
  const isSuccess = transaction.status === 'Completed' || transaction.status === 'Send';
  const isError = transaction.status === 'Failed' || transaction.status === 'Reversed';
  const provider = getProviderLabel(transaction.recipientBank);

  const handleCopyRef = async () => {
    try {
      await navigator.clipboard.writeText(transaction.reference);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setShareNote('Copy is unavailable in this browser.');
    }
  };

  const handleDownloadJpg = () => {
    const dataUrl = generateReceiptJpgDataUrl(transaction);
    if (!dataUrl) {
      setShareNote('Could not generate image receipt.');
      return;
    }
    downloadDataUrl(dataUrl, `kuda-receipt-${transaction.reference}.jpg`);
    setShareNote('Receipt JPG downloaded.');
  };

  const handleDownloadPdf = () => {
    const dataUrl = generateReceiptJpgDataUrl(transaction);
    if (!dataUrl) {
      setShareNote('Could not generate PDF receipt.');
      return;
    }
    const pdfBlob = buildPdfBlobFromJpeg(dataUrl);
    const url = URL.createObjectURL(pdfBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kuda-receipt-${transaction.reference}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setShareNote('Receipt PDF downloaded.');
  };

  const handleShareDevice = async () => {
    const text = `Kuda Transaction Receipt\nAmount: ${formatNairaFromKobo(transaction.amountKobo, true, transaction.direction)}\nTo: ${transaction.recipientName} (${transaction.recipientBank})\nStatus: ${transaction.status}\nReference: ${transaction.reference}`;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        const dataUrl = generateReceiptJpgDataUrl(transaction);
        if (dataUrl && typeof navigator.canShare === 'function') {
          const res = await fetch(dataUrl);
          const blob = await res.blob();
          const file = new File([blob], `kuda-receipt-${transaction.reference}.jpg`, { type: 'image/jpeg' });
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({ title: 'Kuda Receipt', text, files: [file] });
            return;
          }
        }
        await navigator.share({ title: 'Kuda Receipt', text });
      } catch {
        // User cancelled share sheet
      }
    } else {
      handleDownloadJpg();
      setShareNote('Native sharing is unavailable here. Receipt JPG was downloaded instead.');
    }
  };

  const statusHeadlineColor = isProcessing
    ? 'text-[#F5B041]'
    : isSuccess
      ? 'text-[#26C281]'
      : isError
        ? 'text-[#F87171]'
        : 'text-[#F5B041]';

  const statusSubtitle = isProcessing
    ? 'Your transfer is in progress and awaiting administrator status confirmation. Your balance is not deducted until approved.'
    : transaction.status === 'Send' || transaction.status === 'Completed'
      ? `${transaction.recipientBank} received your transaction.`
      : transaction.status === 'Pending'
        ? 'Transaction is currently pending settlement. Balance is not deducted.'
        : transaction.status === 'Reversed'
          ? transaction.refunded
            ? 'Transaction reversed and deducted funds were returned to your balance.'
            : 'Transaction reversed before deduction. No funds left your balance.'
          : 'Transaction failed. No funds were deducted.';

  return (
    <div className="max-w-xl mx-auto px-4 py-6 space-y-5">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="w-10 h-10 rounded-xl bg-[#1C1623] border border-[#2B2336] flex items-center justify-center text-white hover:bg-[#261E31]"
          aria-label="Back"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-base font-bold text-white">Transaction</h1>
        <span className="w-10" />
      </div>

      {/* Header Amount */}
      <div className="text-center py-2 space-y-1.5">
        <div className="text-3xl font-bold font-mono tabular-nums text-white">
          {formatNairaFromKobo(transaction.amountKobo, true, transaction.direction)}
        </div>
        <div className="text-sm font-semibold text-white uppercase">{transaction.recipientName}</div>
        <div className="text-xs text-[#8E8B96]">{formatTimestamp(transaction.createdAt)}</div>
      </div>

      {/* Status Timeline Card */}
      <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl p-5 space-y-4">
        <div className="space-y-1">
          <div className={`text-sm font-bold ${statusHeadlineColor}`}>
            {isProcessing ? 'In progress' : transaction.status}
          </div>
          <p className="text-xs text-[#A9A3B5] leading-relaxed">{statusSubtitle}</p>
        </div>

        <div className="pt-2 space-y-4">
          {/* Step 1: Initiated */}
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-6 h-6 rounded-full bg-[#26C281] text-[#09070B] flex items-center justify-center shrink-0">
                <Check className="w-3.5 h-3.5 stroke-[3]" />
              </div>
              <span className="text-sm font-semibold text-white">Initiated</span>
            </div>
            <span className="text-xs text-[#8E8B96] tabular-nums">{formatTimestamp(transaction.createdAt)}</span>
          </div>

          {/* Step 2: In progress */}
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div
                className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                  isProcessing ? 'bg-[#F5B041] text-[#09070B]' : 'bg-[#26C281] text-[#09070B]'
                }`}
              >
                {isProcessing ? <Clock className="w-3.5 h-3.5 stroke-[2.5]" /> : <Check className="w-3.5 h-3.5 stroke-[3]" />}
              </div>
              <span className="text-sm font-semibold text-white">In progress</span>
            </div>
            <span className="text-xs text-[#8E8B96] tabular-nums">
              {isProcessing ? 'Awaiting status' : formatTimestamp(transaction.updatedAt || transaction.createdAt)}
            </span>
          </div>

          {/* Step 3: Final status — ONLY shown once admin sets status */}
          {!isProcessing && (
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                    isSuccess ? 'bg-[#26C281] text-[#09070B]' : isError ? 'bg-[#F87171] text-[#09070B]' : 'bg-[#F5B041] text-[#09070B]'
                  }`}
                >
                  {isSuccess ? (
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  ) : isError ? (
                    <XCircle className="w-3.5 h-3.5 stroke-[2.5]" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 stroke-[2.5]" />
                  )}
                </div>
                <span className="text-sm font-semibold text-white">{transaction.status}</span>
              </div>
              <span className="text-xs text-[#8E8B96] tabular-nums">{formatTimestamp(transaction.updatedAt)}</span>
            </div>
          )}
        </div>
      </div>

      {/* Details Card */}
      <div className="bg-[#16111B] border border-[#261F2F] rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs text-[#8E8B96]">To</div>
            <div className="text-sm font-semibold text-white mt-0.5">{transaction.recipientBank}</div>
          </div>
          <div
            className="w-10 h-10 rounded-full flex items-center justify-center text-white text-sm font-bold shrink-0"
            style={{ backgroundColor: provider.color }}
          >
            {provider.code}
          </div>
        </div>

        <div className="border-t border-[#241C2E] pt-3 space-y-3 text-sm">
          <div>
            <div className="text-xs text-[#8E8B96]">Description</div>
            <div className="text-white font-medium mt-0.5">{transaction.description || 'Transfer'}</div>
          </div>
          <div>
            <div className="text-xs text-[#8E8B96]">Account Number</div>
            <div className="text-white font-mono tabular-nums font-medium mt-0.5">
              {transaction.recipientAccount || '—'}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#8E8B96]">Sender</div>
            <div className="text-white font-medium mt-0.5">
              {transaction.senderName} · <span className="font-mono">{transaction.senderAccount}</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[#8E8B96]">Category</div>
            <div className="text-white font-medium mt-0.5">{transaction.category}</div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs text-[#8E8B96]">Transaction Reference</div>
              <div className="text-white font-mono text-xs break-all mt-0.5">{transaction.reference}</div>
            </div>
            <button
              type="button"
              onClick={handleCopyRef}
              className="px-3 py-1.5 rounded-lg bg-[#241C2E] text-xs font-semibold text-[#C4A1FF] hover:bg-[#2F253C] shrink-0 flex items-center gap-1.5"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Share Receipt & Repeat Transaction — HIDDEN while In progress */}
      {!isProcessing && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setShowSharePanel((v) => !v)}
            className="w-full py-3.5 px-4 rounded-xl bg-[#5E239D] hover:bg-[#6E2CB8] text-white text-sm font-semibold flex items-center justify-center gap-2"
          >
            <Share2 className="w-4 h-4" />
            <span>Share receipt</span>
          </button>

          {showSharePanel && (
            <div className="bg-[#16111B] border border-[#2C2436] rounded-2xl p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={handleDownloadJpg}
                  className="py-2.5 px-3 rounded-lg bg-[#241C2E] hover:bg-[#2F253C] text-xs font-semibold text-white flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>Save JPG</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="py-2.5 px-3 rounded-lg bg-[#241C2E] hover:bg-[#2F253C] text-xs font-semibold text-white flex items-center justify-center gap-2"
                >
                  <FileText className="w-4 h-4" />
                  <span>Save PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handleShareDevice}
                  className="py-2.5 px-3 rounded-lg bg-[#241C2E] hover:bg-[#2F253C] text-xs font-semibold text-white flex items-center justify-center gap-2"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share</span>
                </button>
              </div>
              {shareNote && <p className="text-xs text-[#86EFAC]">{shareNote}</p>}
            </div>
          )}

          {onRepeat && transaction.direction === 'debit' && transaction.type === 'transfer' && (
            <button
              type="button"
              onClick={() => onRepeat(transaction)}
              className="w-full py-3.5 px-4 rounded-xl bg-[#1E1824] border border-[#2C2436] hover:bg-[#282032] text-white text-sm font-semibold flex items-center justify-center gap-2"
            >
              <Repeat2 className="w-4 h-4" />
              <span>Repeat transaction</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
