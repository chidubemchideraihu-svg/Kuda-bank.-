import type { Timestamp } from 'firebase/firestore';
import type { BankTransaction } from '../types/fintech';

export function formatNairaFromKobo(kobo: number, showSign = false, direction?: 'debit' | 'credit'): string {
  const safeKobo = Math.round(Number(kobo) || 0);
  const absNaira = Math.abs(safeKobo) / 100;
  const formatted = absNaira.toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (showSign && direction) {
    return `${direction === 'credit' ? '+' : '-'}₦${formatted}`;
  }
  return `${safeKobo < 0 ? '-' : ''}₦${formatted}`;
}

export function parseNairaInputToKobo(raw: string): number {
  const clean = raw.replace(/[^0-9.]/g, '');
  if (!clean) return 0;
  const parts = clean.split('.');
  const naira = parseInt(parts[0] || '0', 10);
  const fracStr = (parts[1] || '').slice(0, 2).padEnd(2, '0');
  const kobo = parseInt(fracStr || '0', 10);
  if (!Number.isFinite(naira) || !Number.isFinite(kobo)) return 0;
  return naira * 100 + kobo;
}

export function formatTimestamp(ts: Timestamp | null | undefined, includeTime = true): string {
  if (!ts) return 'Syncing...';
  const date = typeof ts.toDate === 'function' ? ts.toDate() : new Date();
  if (Number.isNaN(date.getTime())) return '—';
  const datePart = date.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  });
  if (!includeTime) return datePart;
  const timePart = date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} · ${timePart}`;
}

export function maskAccountNumber(acct: string): string {
  if (!acct || acct.length < 6) return acct || '—';
  return `${acct.slice(0, 3)}••••${acct.slice(-3)}`;
}

export function exportTransactionsCsv(transactions: BankTransaction[], fileName = 'kuda-transactions.csv'): void {
  const headers = [
    'Reference',
    'Date',
    'Type',
    'Direction',
    'Amount (NGN)',
    'Status',
    'Sender',
    'Sender Account',
    'Recipient',
    'Recipient Bank',
    'Recipient Account',
    'Description',
    'Balance Deducted',
    'Refunded',
  ];
  const escapeCsv = (val: string | number | boolean) => `"${String(val).replace(/"/g, '""')}"`;
  const rows = transactions.map((tx) => [
    escapeCsv(tx.reference),
    escapeCsv(formatTimestamp(tx.createdAt)),
    escapeCsv(tx.type),
    escapeCsv(tx.direction),
    escapeCsv((tx.amountKobo / 100).toFixed(2)),
    escapeCsv(tx.status),
    escapeCsv(tx.senderName),
    escapeCsv(tx.senderAccount),
    escapeCsv(tx.recipientName),
    escapeCsv(tx.recipientBank),
    escapeCsv(tx.recipientAccount),
    escapeCsv(tx.description),
    escapeCsv(tx.balanceDeducted ? 'Yes' : 'No'),
    escapeCsv(tx.refunded ? 'Yes' : 'No'),
  ]);
  const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function generateReceiptJpgDataUrl(tx: BankTransaction): string {
  const width = 1240;
  const height = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Clean crisp white receipt sheet
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Header accent bar
  ctx.fillStyle = '#40196D';
  ctx.fillRect(0, 0, width, 16);

  // Brand wordmark
  ctx.fillStyle = '#40196D';
  ctx.font = 'bold 58px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('kuda.', 88, 130);

  ctx.fillStyle = '#6B7280';
  ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('Transaction Receipt', width - 88, 126);
  ctx.textAlign = 'left';

  // Divider
  ctx.fillStyle = '#E5E7EB';
  ctx.fillRect(88, 180, width - 176, 2);

  // Amount & status
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 78px "JetBrains Mono", monospace';
  ctx.fillText(formatNairaFromKobo(tx.amountKobo, true, tx.direction), 88, 305);

  const statusColor =
    tx.status === 'Completed' || tx.status === 'Send'
      ? '#15803D'
      : tx.status === 'Failed' || tx.status === 'Reversed'
        ? '#B91C1C'
        : '#B45309';
  ctx.fillStyle = statusColor;
  ctx.font = 'bold 30px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(`Status: ${tx.status}`, 88, 368);

  ctx.fillStyle = '#6B7280';
  ctx.font = '500 26px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText(formatTimestamp(tx.createdAt), 88, 418);

  // Details table
  const rows: Array<[string, string]> = [
    ['Reference', tx.reference],
    ['Transaction Type', tx.type.replace('_', ' ').toUpperCase()],
    ['Sender Name', tx.senderName || '—'],
    ['Sender Account', tx.senderAccount || '—'],
    ['Recipient Name', tx.recipientName || '—'],
    ['Recipient Bank', tx.recipientBank || '—'],
    ['Recipient Account', tx.recipientAccount || '—'],
    ['Description', tx.description || 'Transfer'],
    ['Category', tx.category || 'General'],
    ['Balance Settled', tx.balanceDeducted ? (tx.refunded ? 'Refunded' : 'Yes') : 'Not deducted'],
  ];

  let y = 510;
  rows.forEach(([label, value]) => {
    ctx.fillStyle = '#F3F4F6';
    ctx.fillRect(88, y - 48, width - 176, 2);

    ctx.fillStyle = '#6B7280';
    ctx.font = '500 26px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText(label, 88, y + 6);

    ctx.fillStyle = '#111827';
    ctx.font = '600 28px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'right';
    const clipped = value.length > 40 ? `${value.slice(0, 38)}…` : value;
    ctx.fillText(clipped, width - 88, y + 6);
    ctx.textAlign = 'left';

    y += 96;
  });

  ctx.fillStyle = '#F3F4F6';
  ctx.fillRect(88, y - 34, width - 176, 2);

  // Footer
  ctx.fillStyle = '#6B7280';
  ctx.font = '500 22px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillText('Generated from Kuda Cloud Ledger. Keep this receipt for your records.', 88, height - 104);
  ctx.fillText(`Ledger ID: ${tx.id}`, 88, height - 66);

  return canvas.toDataURL('image/jpeg', 0.92);
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
}

export function buildPdfBlobFromJpeg(dataUrl: string): Blob {
  const base64 = dataUrl.split(',')[1] || '';
  const binStr = atob(base64);
  const imgBytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i += 1) {
    imgBytes[i] = binStr.charCodeAt(i);
  }

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteOffset = 0;

  const pushStr = (s: string) => {
    const b = encoder.encode(s);
    chunks.push(b);
    byteOffset += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteOffset += b.length;
  };

  pushStr('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  offsets.push(byteOffset);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets.push(byteOffset);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  offsets.push(byteOffset);
  pushStr('3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /XObject << /Im0 4 0 R >> >> /MediaBox [0 0 595 842] /Contents 5 0 R >>\nendobj\n');

  offsets.push(byteOffset);
  pushStr(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`);
  pushBytes(imgBytes);
  pushStr('\nendstream\nendobj\n');

  const contentStream = 'q 595 0 0 842 0 0 cm /Im0 Do Q';
  offsets.push(byteOffset);
  pushStr(`5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`);

  const xrefStart = byteOffset;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i += 1) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);

  const parts: BlobPart[] = chunks.map((chunk) => {
    const copy = new Uint8Array(chunk.byteLength);
    copy.set(chunk);
    return copy.buffer;
  });
  return new Blob(parts, { type: 'application/pdf' });
}

export function getProviderLabel(bankName: string): { code: string; color: string } {
  const lower = bankName.toLowerCase();
  if (lower.includes('kuda')) return { code: 'K', color: '#5E239D' };
  if (lower.includes('opay')) return { code: 'O', color: '#059669' };
  if (lower.includes('moniepoint')) return { code: 'M', color: '#1D4ED8' };
  if (lower.includes('palmpay')) return { code: 'P', color: '#7C3AED' };
  if (lower.includes('gtbank') || lower.includes('guaranty')) return { code: 'G', color: '#C2410C' };
  if (lower.includes('access')) return { code: 'A', color: '#EA580C' };
  if (lower.includes('zenith')) return { code: 'Z', color: '#B91C1C' };
  if (lower.includes('uba') || lower.includes('united')) return { code: 'U', color: '#991B1B' };
  return { code: (bankName[0] || 'B').toUpperCase(), color: '#4B5563' };
}
