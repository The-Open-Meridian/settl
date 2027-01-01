import { describe, expect, it } from 'vitest';
import type { GroupTab } from '../config.ts';
import { decodePayPageHash, encodePayPageUrl, evalQuickMath, parseNaturalExpense, parseUpiQrString } from './smart.ts';
import { computeBalances, computeExpenseShares, computeItemizedSplits, computeMinTransfers } from './settle.ts';
import { buildMultiAppUpiLinks, buildUpiUri, decodeGroupFromHash, extractVpaFromInput, isValidUpiId } from './upi.ts';

describe('Settl debt simplification & UPI engine', () => {
  const sampleGroup: GroupTab = {
    id: 'g1',
    name: 'Trip',
    currency: 'INR',
    members: [
      { id: 'a', name: 'Aarav', upi: 'aarav@oksbi' },
      { id: 'b', name: 'Priya', upi: 'priya@okhdfc' },
      { id: 'c', name: 'Rohan' },
    ],
    expenses: [
      { id: 'e1', title: 'Hotel', amount: 3000, paidBy: 'a', category: 'stay', splitMode: 'equal', splits: { a: 1, b: 1, c: 1 }, createdAt: 1 },
      { id: 'e2', title: 'Dinner', amount: 600, paidBy: 'b', category: 'food', splitMode: 'equal', splits: { a: 1, b: 1, c: 1 }, createdAt: 2 },
    ],
    settledKeys: [],
    createdAt: 1,
  };

  it('computes net balances and minimum transfers accurately', () => {
    const balances = computeBalances(sampleGroup);
    // Total 3600 -> 1200 each. Aarav paid 3000 (+1800), Priya paid 600 (-600), Rohan paid 0 (-1200)
    expect(balances.find((x) => x.memberId === 'a')?.net).toBe(1800);
    expect(balances.find((x) => x.memberId === 'b')?.net).toBe(-600);
    expect(balances.find((x) => x.memberId === 'c')?.net).toBe(-1200);

    const transfers = computeMinTransfers(balances);
    expect(transfers).toHaveLength(2);
    expect(transfers[0]).toMatchObject({ fromId: 'c', toId: 'a', amount: 1200 });
    expect(transfers[1]).toMatchObject({ fromId: 'b', toId: 'a', amount: 600 });
  });

  it('supports shares and exact split modes', () => {
    const shares = computeExpenseShares(
      { id: 'e', title: 'Villa', amount: 3000, paidBy: 'a', category: 'stay', splitMode: 'shares', splits: { a: 2, b: 1, c: 0 }, createdAt: 1 },
      sampleGroup.members,
    );
    expect(shares).toEqual({ a: 2000, b: 1000, c: 0 });
  });

  it('builds valid NPCI UPI URIs and validates VPA IDs', () => {
    expect(isValidUpiId('priya@oksbi')).toBe(true);
    expect(isValidUpiId('bad-vpa')).toBe(false);
    const uri = buildUpiUri({ pa: 'priya@oksbi', pn: 'Priya', am: 640, tn: 'Goa Trip' });
    expect(uri).toContain('upi://pay?');
    expect(uri).toContain('pa=priya%40oksbi');
    expect(uri).toContain('am=640.00');
    expect(uri).toContain('cu=INR');
  });

  it('decodes shared URL hash cleanly', () => {
    const payload = { n: 'Dinner', c: 'INR', m: [['m1', 'A'], ['m2', 'B', 'b@oksbi']], e: [['Pizza', 500, 'm1', 'food', 'equal', { m1: 1, m2: 1 }]] };
    const b64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const decoded = decodeGroupFromHash(`#s=${b64}`);
    expect(decoded?.name).toBe('Dinner');
    expect(decoded?.members[1].upi).toBe('b@oksbi');
    expect(decoded?.expenses[0].amount).toBe(500);
  });

  it('prorates GST and discount across itemized restaurant receipt lines', () => {
    const res = computeItemizedSplits(
      [
        { name: 'Pasta', price: 400, memberIds: ['a'] },
        { name: 'Drinks', price: 600, memberIds: ['b', 'c'] },
      ],
      10, // +10% GST/tip
      0,
    );
    expect(res.total).toBe(1100);
    expect(res.splits).toEqual({ a: 440, b: 330, c: 330 });
  });

  it('builds platform-specific multi-UPI links and extracts VPA from upi:// paste', () => {
    const androidLinks = buildMultiAppUpiLinks({ pa: 'priya@oksbi', pn: 'Priya', am: 500 }, 'android');
    expect(androidLinks.some((l) => l.id === 'gpay' && l.url.includes('com.google.android.apps.nbu.paisa.user'))).toBe(true);
    expect(androidLinks.some((l) => l.id === 'phonepe' && l.url.includes('com.phonepe.app'))).toBe(true);

    const iosLinks = buildMultiAppUpiLinks({ pa: 'priya@oksbi', pn: 'Priya', am: 500 }, 'ios');
    expect(iosLinks.some((l) => l.id === 'gpay' && l.url.startsWith('tez://upi/pay?'))).toBe(true);
    expect(iosLinks.some((l) => l.id === 'paytm' && l.url.startsWith('paytmmp://pay?'))).toBe(true);

    expect(extractVpaFromInput('upi://pay?pa=rahul@ybl&pn=Rahul')).toBe('rahul@ybl');
  });

  it('evaluates inline math, parses 1-line natural expenses, and parses UPI QR strings', () => {
    expect(evalQuickMath('850+120+30')).toBe(1000);
    expect(evalQuickMath('2.4k')).toBe(2400);

    const parsed = parseNaturalExpense('dinner 2400 priya', sampleGroup.members);
    expect(parsed).toEqual({ title: 'Dinner', amount: 2400, paidById: 'b', category: 'food' });

    const qr = parseUpiQrString('upi://pay?pa=shop@oksbi&pn=Cafe%20Bloom&am=250');
    expect(qr).toMatchObject({ pa: 'shop@oksbi', pn: 'Cafe Bloom', am: '250' });

    const hash = encodePayPageUrl({ pa: 'abhi@oksbi', pn: 'Abhi Studio', subtitle: 'Design', mode: 'fixed', amount: 999 });
    expect(decodePayPageHash(hash)).toBeNull(); // window undefined in Node
  });
});
