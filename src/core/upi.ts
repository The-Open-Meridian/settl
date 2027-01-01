// Multi-App NPCI UPI Deep-Link Engine, Branded QR Card Renderer, WhatsApp Nudge & Zero-Login URL Codec.

import QRCode from 'qrcode';
import { CURRENCY_SYMBOL, type GroupTab } from '../config.ts';
import type { Transfer } from './settle.ts';

export interface UpiParams {
  pa: string;
  pn: string;
  am?: number;
  tn?: string;
}

export interface UpiAppLink {
  id: 'generic' | 'gpay' | 'phonepe' | 'paytm' | 'bhim' | 'cred';
  label: string;
  url: string;
}

export const POPULAR_UPI_HANDLES = [
  '@oksbi',
  '@okhdfcbank',
  '@okicici',
  '@okaxis',
  '@ybl',
  '@ibl',
  '@axl',
  '@ptsbi',
  '@pthdfc',
  '@upi',
  '@superyes',
] as const;

export function isValidUpiId(upi: string): boolean {
  return /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/.test(upi.trim());
}

/**
 * Extracts VPA if user pastes a full `upi://pay?pa=...` link.
 */
export function extractVpaFromInput(raw: string): string {
  const s = raw.trim();
  if (s.toLowerCase().startsWith('upi://')) {
    try {
      const q = s.split('?')[1] || '';
      const pa = new URLSearchParams(q).get('pa');
      if (pa) return pa.trim();
    } catch {
      // fall through
    }
  }
  return s;
}

function buildQuery(p: UpiParams): string {
  const params = new URLSearchParams();
  params.set('pa', p.pa.trim());
  params.set('pn', (p.pn.trim() || 'Payee').slice(0, 50));
  if (p.am && p.am > 0) params.set('am', p.am.toFixed(2));
  params.set('cu', 'INR');
  if (p.tn?.trim()) params.set('tn', p.tn.trim().replace(/[&#?]/g, '').slice(0, 40));
  return params.toString();
}

export function buildUpiUri(p: UpiParams): string {
  return `upi://pay?${buildQuery(p)}`;
}

export function detectMobilePlatform(): 'ios' | 'android' | 'desktop' {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

/**
 * Generates platform-optimal multi-UPI app launch links (Android Chrome `intent://` packages vs iOS schemes).
 */
export function buildMultiAppUpiLinks(p: UpiParams, platform: 'ios' | 'android' | 'desktop' = detectMobilePlatform()): UpiAppLink[] {
  const q = buildQuery(p);
  if (platform === 'android') {
    const intent = (pkg: string) => `intent://pay?${q}#Intent;scheme=upi;package=${pkg};end`;
    return [
      { id: 'generic', label: 'Any UPI App', url: `upi://pay?${q}` },
      { id: 'gpay', label: 'GPay', url: intent('com.google.android.apps.nbu.paisa.user') },
      { id: 'phonepe', label: 'PhonePe', url: intent('com.phonepe.app') },
      { id: 'paytm', label: 'Paytm', url: intent('net.one97.paytm') },
      { id: 'bhim', label: 'BHIM', url: intent('in.org.npci.upiapp') },
      { id: 'cred', label: 'CRED', url: intent('com.dreamplug.androidapp') },
    ];
  }
  if (platform === 'ios') {
    return [
      { id: 'gpay', label: 'GPay', url: `tez://upi/pay?${q}` },
      { id: 'phonepe', label: 'PhonePe', url: `phonepe://pay?${q}` },
      { id: 'paytm', label: 'Paytm', url: `paytmmp://pay?${q}` },
      { id: 'bhim', label: 'BHIM', url: `bhim://upi/pay?${q}` },
      { id: 'cred', label: 'CRED', url: `credpay://upi/pay?${q}` },
    ];
  }
  return [
    { id: 'generic', label: 'Open UPI App', url: `upi://pay?${q}` },
    { id: 'gpay', label: 'GPay', url: `gpay://upi/pay?${q}` },
    { id: 'phonepe', label: 'PhonePe', url: `phonepe://pay?${q}` },
    { id: 'paytm', label: 'Paytm', url: `paytmmp://pay?${q}` },
    { id: 'bhim', label: 'BHIM', url: `bhim://upi/pay?${q}` },
  ];
}

export async function renderUpiQrDataUrl(uri: string, size = 260): Promise<string> {
  return QRCode.toDataURL(uri, {
    width: size,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#1c1917', light: '#ffffff' },
  });
}

/**
 * Renders a crisp, self-contained branded PNG QR Card ready for WhatsApp sharing or GPay/PhonePe "Upload from Gallery".
 */
export async function renderBrandedQrCardBlob(opts: {
  title: string;
  subtitle: string;
  amountLabel: string;
  vpa: string;
  uri: string;
}): Promise<Blob> {
  const qrUrl = await renderUpiQrDataUrl(opts.uri, 460);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = qrUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = 760;
  canvas.height = 940;
  const ctx = canvas.getContext('2d')!;

  // Warm alabaster card background
  ctx.fillStyle = '#faf7f3';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Inner crisp white card
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#e5dcd1';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(40, 40, 680, 860, 28);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#57534e';
  ctx.font = '600 24px system-ui, sans-serif';
  ctx.fillText(opts.title.slice(0, 42), 380, 108);

  ctx.fillStyle = '#1c1917';
  ctx.font = '700 34px system-ui, sans-serif';
  ctx.fillText(opts.subtitle.slice(0, 38), 380, 158);

  ctx.fillStyle = '#c2410c';
  ctx.font = '700 54px ui-monospace, Consolas, monospace';
  ctx.fillText(opts.amountLabel, 380, 232);

  // QR Image with generous quiet zone
  ctx.drawImage(img, 150, 268, 460, 460);

  ctx.fillStyle = '#1c1917';
  ctx.font = '600 26px ui-monospace, Consolas, monospace';
  ctx.fillText(opts.vpa, 380, 774);

  ctx.fillStyle = '#78716c';
  ctx.font = '500 20px system-ui, sans-serif';
  ctx.fillText('Scan with GPay · PhonePe · Paytm · BHIM · CRED', 380, 822);

  ctx.fillStyle = '#a8a29e';
  ctx.font = '500 18px system-ui, sans-serif';
  ctx.fillText('Split in 5s · Settl by The Open Meridian', 380, 868);

  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('QR card export failed'))), 'image/png'),
  );
}

/**
 * Shares QR card PNG via Web Share API (handles iOS Safari `files`-only quirk) or downloads PNG cleanly.
 */
export async function shareQrCard(blob: Blob, filename: string, caption: string): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], filename, { type: 'image/png' });
  const isIos = detectMobilePlatform() === 'ios';
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share(isIos ? { files: [file] } : { files: [file], text: caption, title: 'Settl UPI QR' });
      return 'shared';
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return 'shared';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return 'downloaded';
}

export function formatMoney(amount: number, currency: GroupTab['currency'] = 'INR'): string {
  const sym = CURRENCY_SYMBOL[currency] || '₹';
  const formatted = amount.toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US', {
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${sym}${formatted}`;
}

export function buildWhatsAppNudgeUrl(opts: {
  groupName: string;
  fromName: string;
  toName: string;
  toUpi?: string;
  amount: number;
  currency: GroupTab['currency'];
  shareUrl: string;
}): string {
  const amt = formatMoney(opts.amount, opts.currency);
  const vpaLine = opts.toUpi ? ` (\`${opts.toUpi}\`)` : '';
  const msg = [
    `Hey ${opts.fromName}! Quick settle-up for *${opts.groupName}*:`,
    '',
    `Amount: *${amt}*`,
    `Pay to: *${opts.toName}*${vpaLine}`,
    '',
    `Pay or view full split: ${opts.shareUrl}`,
    '',
    `_Split cleanly with Settl_`,
  ].join('\n');
  return `https://wa.me/?text=${encodeURIComponent(msg)}`;
}

export function formatWhatsAppSummary(group: GroupTab, transfers: Transfer[]): string {
  const memberMap = new Map(group.members.map((m) => [m.id, m]));
  const total = group.expenses.reduce((a, e) => a + e.amount, 0);
  const lines = [
    `*${group.name}* (Settl Summary)`,
    `Total spend: ${formatMoney(total, group.currency)} (${group.expenses.length} expenses)`,
    '',
  ];

  if (transfers.length === 0) {
    lines.push('All settled up!');
  } else {
    lines.push(`*Settle up (${transfers.length} minimum transfers):*`);
    for (const t of transfers) {
      const from = memberMap.get(t.fromId);
      const to = memberMap.get(t.toId);
      const settled = group.settledKeys.includes(t.key);
      const upiHint = to?.upi ? ` (\`${to.upi}\`)` : '';
      lines.push(`${settled ? '✓' : '•'} ${from?.name || '?'} → ${to?.name || '?'}: *${formatMoney(t.amount, group.currency)}*${upiHint}`);
    }
  }

  const shareUrl = encodeGroupShareUrl(group);
  if (shareUrl) lines.push('', `View breakdown & pay via UPI QR: ${shareUrl}`);
  return lines.join('\n');
}

export function exportGroupCsv(group: GroupTab): string {
  const memberMap = new Map(group.members.map((m) => [m.id, m.name]));
  const escCsv = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const header = ['Title', 'Category', 'Paid By', 'Amount', 'Currency', 'Split Mode'].join(',');
  const rows = group.expenses.map((e) =>
    [escCsv(e.title), e.category, escCsv(memberMap.get(e.paidBy) || ''), e.amount.toFixed(2), group.currency, e.splitMode].join(','),
  );
  return [header, ...rows].join('\n');
}

export function encodeGroupShareUrl(group: GroupTab): string {
  if (typeof window === 'undefined') return '';
  try {
    const compact = {
      n: group.name,
      c: group.currency,
      m: group.members.map((m) => (m.upi ? [m.id, m.name, m.upi] : [m.id, m.name])),
      e: group.expenses.map((e) => [e.title, e.amount, e.paidBy, e.category, e.splitMode, e.splits]),
      s: group.settledKeys,
    };
    const bytes = new TextEncoder().encode(JSON.stringify(compact));
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return `${window.location.origin}${window.location.pathname}#s=${b64}`;
  } catch {
    return '';
  }
}

export function decodeGroupFromHash(hash: string): GroupTab | null {
  const m = hash.match(/s=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const bin = atob(b64 + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const data = JSON.parse(new TextDecoder().decode(bytes)) as {
      n: string;
      c: GroupTab['currency'];
      m: Array<[string, string, string?]>;
      e: Array<[string, number, string, GroupTab['expenses'][0]['category'], GroupTab['expenses'][0]['splitMode'], Record<string, number>]>;
      s?: string[];
    };
    return {
      id: `shared-${Date.now().toString(36)}`,
      name: data.n || 'Shared Tab',
      currency: data.c || 'INR',
      members: (data.m || []).map(([id, name, upi]) => ({ id, name, upi })),
      expenses: (data.e || []).map(([title, amount, paidBy, category, splitMode, splits], idx) => ({
        id: `exp-${idx}`,
        title,
        amount,
        paidBy,
        category: category || 'other',
        splitMode: splitMode || 'equal',
        splits: splits || {},
        createdAt: Date.now(),
      })),
      settledKeys: Array.isArray(data.s) ? data.s : [],
      createdAt: Date.now(),
    };
  } catch {
    return null;
  }
}

export function buildQuickPayUrl(p: UpiParams): string {
  if (typeof window === 'undefined') return '';
  const q = new URLSearchParams({ pay: '1', pa: p.pa.trim(), pn: p.pn.trim() });
  if (p.am && p.am > 0) q.set('am', String(p.am));
  if (p.tn?.trim()) q.set('tn', p.tn.trim());
  return `${window.location.origin}${window.location.pathname}?${q.toString()}`;
}
