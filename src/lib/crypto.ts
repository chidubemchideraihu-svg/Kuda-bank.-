export function randomHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`kuda-pin-v1:${salt}:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyPinHash(pin: string, salt: string, expectedHash: string): Promise<boolean> {
  if (!salt || !expectedHash) return false;
  const computed = await hashPin(pin, salt);
  if (computed.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < computed.length; i += 1) {
    diff |= computed.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

export function generateAccountNumber(): string {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  const tail = String(bytes[0] % 100000000).padStart(8, '0');
  return `20${tail}`;
}

export function generateDocId(prefix: string): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'id';
  return `${safePrefix}_${Date.now().toString(36)}_${randomHex(6)}`;
}

export function generateTxReference(): string {
  const d = new Date();
  const y = String(d.getFullYear()).slice(-2);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const sec = String(d.getSeconds()).padStart(2, '0');
  const rand = randomHex(6).toUpperCase();
  return `KD${y}${m}${day}${h}${min}${sec}${rand}`;
}

export function detectDeviceLabel(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  let os = 'Web Device';
  if (/Android/i.test(ua)) os = 'Android Phone';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iPhone / iPad';
  else if (/Windows/i.test(ua)) os = 'Windows PC';
  else if (/Macintosh/i.test(ua)) os = 'Mac';
  else if (/Linux/i.test(ua)) os = 'Linux PC';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  return `${os} · ${browser}`;
}
