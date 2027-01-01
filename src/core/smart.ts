// Zero-typing helpers: inline math evaluator, 1-line natural expense parser,
// UPI QR scanner (BarcodeDetector), and Razorpay-style Payment Page URL codec.

import type { ExpenseCategory, Member } from '../config.ts';

export interface ParsedExpenseLine {
  title: string;
  amount: number;
  paidById: string | null;
  category: ExpenseCategory;
}

export interface PayPageTier {
  label: string;
  amount: number;
}

export interface PayPageConfig {
  pa: string;
  pn: string;
  subtitle: string;
  phone?: string; // 10-digit WhatsApp number for "I've Paid" confirmation
  mode: 'fixed' | 'tiers' | 'flexible';
  amount?: number;
  tiers?: PayPageTier[];
  note?: string;
}

export const PAY_PAGE_TEMPLATES: Array<{ label: string; cfg: Omit<PayPageConfig, 'pa' | 'pn' | 'phone'> }> = [
  { label: 'Freelancer Invoice', cfg: { subtitle: 'Project / Retainer Payment', mode: 'fixed', amount: 5000, note: 'Invoice Payment' } },
  { label: 'Tutor / Coaching', cfg: { subtitle: 'Monthly Tuition & Classes', mode: 'tiers', tiers: [{ label: '1 Month', amount: 1500 }, { label: '3 Months', amount: 4200 }, { label: '1-on-1 Session', amount: 750 }], note: 'Tuition Fee' } },
  { label: 'Creator Tip Jar', cfg: { subtitle: 'Support My Work', mode: 'flexible', note: 'Support Tip' } },
  { label: 'Cafe / Home Bakery', cfg: { subtitle: 'Order Pickup Payment', mode: 'fixed', amount: 450, note: 'Order Payment' } },
  { label: 'Society Maintenance', cfg: { subtitle: 'Monthly RWA Maintenance', mode: 'fixed', amount: 2500, note: 'Maintenance' } },
  { label: 'Event / Workshop', cfg: { subtitle: 'Pass Registration', mode: 'tiers', tiers: [{ label: 'Standard Pass', amount: 499 }, { label: 'VIP Pass', amount: 999 }], note: 'Event Pass' } },
];

/**
 * Evaluates simple positive bill sums like "850+120+50" or "2.4k" safely without eval().
 */
export function evalQuickMath(raw: string): number {
  const cleaned = raw.replace(/[₹,\s]/g, '').toLowerCase();
  if (!cleaned) return 0;
  const parts = cleaned.split('+').filter(Boolean);
  let sum = 0;
  for (const p of parts) {
    const kMatch = p.match(/^(\d+(?:\.\d+)?)k$/);
    if (kMatch) {
      sum += parseFloat(kMatch[1]) * 1000;
    } else if (/^\d+(?:\.\d+)?$/.test(p)) {
      sum += parseFloat(p);
    } else {
      return 0;
    }
  }
  return Math.round(sum * 100) / 100;
}

const CAT_KEYWORDS: Array<[RegExp, ExpenseCategory]> = [
  [/\b(cab|uber|ola|auto|taxi|fuel|petrol|diesel|flight|train|bus|metro|toll)\b/i, 'travel'],
  [/\b(hotel|stay|villa|airbnb|hostel|room|resort)\b/i, 'stay'],
  [/\b(drinks|beer|wine|bar|pub|cocktail|whiskey|shots)\b/i, 'drinks'],
  [/\b(rent|wifi|electricity|bill|water|maid|cook|gas)\b/i, 'rent'],
  [/\b(dinner|lunch|breakfast|food|cafe|coffee|chai|pizza|biryani|swiggy|zomato|groceries|snacks)\b/i, 'food'],
];

/**
 * Parses a natural 1-line expense like "dinner 2400 rahul" or "cab 350+50" or "hotel 6k priya".
 */
export function parseNaturalExpense(raw: string, members: Member[]): ParsedExpenseLine | null {
  const text = raw.trim();
  if (!text) return null;

  const tokens = text.split(/\s+/);
  let amount = 0;
  let paidById: string | null = null;
  const titleTokens: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const lower = tok.toLowerCase();
    if (lower === 'paid' || lower === 'by' || lower === 'rs' || lower === 'inr') continue;

    // Check amount token (supports 2400, ₹2,400, 2.4k, 800+400)
    if (amount === 0 && /^₹?\d[\d.,+]*k?$/i.test(tok)) {
      const val = evalQuickMath(tok);
      if (val > 0) {
        amount = val;
        continue;
      }
    }

    // Check member name match (case-insensitive prefix >= 2 chars)
    if (!paidById && lower.length >= 2) {
      const match = members.find((m) => m.name.toLowerCase() === lower || (lower.length >= 3 && m.name.toLowerCase().startsWith(lower)));
      if (match) {
        paidById = match.id;
        continue;
      }
    }

    titleTokens.push(tok);
  }

  if (amount <= 0) return null;
  const rawTitle = titleTokens.join(' ').trim();
  const title = rawTitle ? rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1) : 'Expense';

  let category: ExpenseCategory = 'other';
  for (const [re, cat] of CAT_KEYWORDS) {
    if (re.test(title)) {
      category = cat;
      break;
    }
  }

  return { title, amount, paidById, category };
}

export function parseUpiQrString(raw: string): { pa: string; pn?: string; am?: string; tn?: string } | null {
  const trimmed = raw.trim();
  if (!trimmed.toLowerCase().startsWith('upi://pay')) return null;
  try {
    const q = trimmed.split('?')[1] || '';
    const params = new URLSearchParams(q);
    const pa = params.get('pa')?.trim();
    if (!pa || !pa.includes('@')) return null;
    return {
      pa,
      pn: params.get('pn')?.trim() || undefined,
      am: params.get('am')?.trim() || undefined,
      tn: params.get('tn')?.trim() || undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Decodes a UPI QR code from an uploaded screenshot (GPay/PhonePe/Paytm/BHIM QR).
 * Works on ALL browsers (iOS Safari, Android Chrome, Firefox, Desktop):
 * tries native BarcodeDetector first, then lazy-loads jsQR over Canvas!
 */
export async function decodeUpiQrFromImage(file: File): Promise<{ pa: string; pn?: string; am?: string; tn?: string } | null> {
  const url = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');
  try {
    // 1. Try native BarcodeDetector first (fastest on Android Chrome / Edge)
    const BD = (window as unknown as {
      BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (img: ImageBitmap) => Promise<Array<{ rawValue: string }>> };
    }).BarcodeDetector;
    if (BD && typeof createImageBitmap === 'function') {
      const bm = await createImageBitmap(file);
      try {
        const codes = await new BD({ formats: ['qr_code'] }).detect(bm);
        for (const c of codes) {
          const parsed = parseUpiQrString(c.rawValue);
          if (parsed) return parsed;
        }
      } catch {
        // fall through to jsQR
      } finally {
        bm.close();
      }
    }

    // 2. Universal jsQR fallback over Canvas (works on iOS Safari, Firefox, Desktop)
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const maxDim = 1200;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const jsQR = (await import('jsqr')).default;
    const result = jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: 'attemptBoth' });
    if (result?.data) {
      return parseUpiQrString(result.data);
    }
    return null;
  } finally {
    canvas.width = 1;
    canvas.height = 1;
    URL.revokeObjectURL(url);
  }
}

export function canPickPhoneContacts(): boolean {
  return typeof navigator !== 'undefined' && 'contacts' in navigator && 'ContactsManager' in window;
}

export async function pickPhoneContacts(): Promise<string[]> {
  if (!canPickPhoneContacts()) return [];
  const nav = navigator as unknown as {
    contacts: { select: (props: string[], opts: { multiple: boolean }) => Promise<Array<{ name?: string[] }>> };
  };
  try {
    const list = await nav.contacts.select(['name'], { multiple: true });
    return list.map((c) => (c.name?.[0] || '').trim()).filter(Boolean);
  } catch {
    return [];
  }
}

export function encodePayPageUrl(cfg: PayPageConfig): string {
  if (typeof window === 'undefined') return '';
  const bytes = new TextEncoder().encode(JSON.stringify(cfg));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${window.location.origin}${window.location.pathname}#p=${b64}`;
}

export function decodePayPageHash(hash: string): PayPageConfig | null {
  const m = hash.match(/p=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const bin = atob(b64 + pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as PayPageConfig;
    if (!parsed.pa) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function buildPaidConfirmationWhatsApp(opts: {
  payeeName: string;
  payeePhone?: string;
  amount: number;
  title: string;
  utr?: string;
  payerName?: string;
}): string {
  const lines = [
    `Hi ${opts.payeeName}, I have paid *₹${opts.amount.toLocaleString('en-IN')}* via UPI for *${opts.title}*.`,
    `UTR / Ref: ${opts.utr?.trim() || '(screenshot attached)'}`,
  ];
  if (opts.payerName?.trim()) lines.push(`From: ${opts.payerName.trim()}`);
  const digits = (opts.payeePhone || '').replace(/\D/g, '');
  const phonePrefix = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${phonePrefix}?text=${encodeURIComponent(lines.join('\n'))}`;
}
