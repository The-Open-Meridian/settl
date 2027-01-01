export const APP_CONFIG = {
  name: 'Settl',
  org: 'The Open Meridian',
  tagline: 'Split Bills & Settle via UPI in One Tap',
  description:
    'Zero-login, ad-free group trip & dinner bill splitter with minimum-transfer settle-up, instant pre-filled UPI QR codes, WhatsApp summaries, and shareable links.',
  url: 'https://the-open-meridian.github.io/settl',
} as const;

export type SplitMode = 'equal' | 'exact' | 'shares';
export type ExpenseCategory = 'food' | 'travel' | 'stay' | 'drinks' | 'rent' | 'other';

export interface Member {
  id: string;
  name: string;
  upi?: string; // e.g. priya@oksbi
}

export interface Expense {
  id: string;
  title: string;
  amount: number; // total INR (or chosen currency)
  paidBy: string; // member id
  category: ExpenseCategory;
  splitMode: SplitMode;
  splits: Record<string, number>; // equal: 1/0, exact: amount, shares: weight
  createdAt: number;
}

export interface SettlementMark {
  key: string; // `${fromId}->${toId}:${amount}`
  paidAt: number;
}

export interface GroupTab {
  id: string;
  cloudId?: string; // optional live Supabase room ID (?live=...)
  cloudEditKey?: string; // local-only secret key for zero-login co-editing (?live=...&key=...)
  readOnly?: boolean; // true when opened via view-only ?live=<room> link without edit key
  name: string;
  currency: 'INR' | 'USD' | 'EUR' | 'GBP';
  members: Member[];
  expenses: Expense[];
  settledKeys: string[];
  createdAt: number;
}

export const CURRENCY_SYMBOL: Record<GroupTab['currency'], string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
};

export const CATEGORIES: Array<{ id: ExpenseCategory; label: string }> = [
  { id: 'food', label: 'Food' },
  { id: 'travel', label: 'Travel' },
  { id: 'stay', label: 'Stay' },
  { id: 'drinks', label: 'Drinks' },
  { id: 'rent', label: 'Rent / Bills' },
  { id: 'other', label: 'Other' },
];
