// Core Settle-Up Math: Exact expense share calculation + greedy minimum-transfer debt simplification.

import type { Expense, GroupTab, Member } from '../config.ts';

export interface MemberBalance {
  memberId: string;
  paid: number;
  owed: number;
  net: number; // positive = gets back, negative = owes
}

export interface Transfer {
  fromId: string;
  toId: string;
  amount: number; // rounded to 2 decimals
  key: string;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function computeExpenseShares(expense: Expense, members: Member[]): Record<string, number> {
  const shares: Record<string, number> = {};
  for (const m of members) shares[m.id] = 0;
  if (expense.amount <= 0) return shares;

  if (expense.splitMode === 'exact') {
    for (const m of members) {
      shares[m.id] = round2(Math.max(0, Number(expense.splits[m.id]) || 0));
    }
    return shares;
  }

  if (expense.splitMode === 'shares') {
    let totalWeight = 0;
    for (const m of members) totalWeight += Math.max(0, Number(expense.splits[m.id]) || 0);
    if (totalWeight <= 0) return shares;
    for (const m of members) {
      const w = Math.max(0, Number(expense.splits[m.id]) || 0);
      shares[m.id] = round2((expense.amount * w) / totalWeight);
    }
    return shares;
  }

  // Equal split among included members (value > 0, or all if splits empty)
  const included = members.filter((m) => (expense.splits[m.id] ?? 1) > 0);
  if (included.length === 0) return shares;
  const each = round2(expense.amount / included.length);
  for (const m of included) shares[m.id] = each;
  return shares;
}

export function computeBalances(group: GroupTab): MemberBalance[] {
  const paidMap = new Map<string, number>();
  const owedMap = new Map<string, number>();
  for (const m of group.members) {
    paidMap.set(m.id, 0);
    owedMap.set(m.id, 0);
  }

  for (const exp of group.expenses) {
    paidMap.set(exp.paidBy, (paidMap.get(exp.paidBy) || 0) + exp.amount);
    const shares = computeExpenseShares(exp, group.members);
    for (const [mid, amt] of Object.entries(shares)) {
      owedMap.set(mid, (owedMap.get(mid) || 0) + amt);
    }
  }

  return group.members.map((m) => {
    const paid = round2(paidMap.get(m.id) || 0);
    const owed = round2(owedMap.get(m.id) || 0);
    return {
      memberId: m.id,
      paid,
      owed,
      net: round2(paid - owed),
    };
  });
}

/**
 * Computes the minimum number of transfers required to settle all balances.
 */
export function computeMinTransfers(balances: MemberBalance[]): Transfer[] {
  const debtors = balances
    .filter((b) => b.net < -0.01)
    .map((b) => ({ id: b.memberId, amt: -b.net }))
    .sort((a, b) => b.amt - a.amt);

  const creditors = balances
    .filter((b) => b.net > 0.01)
    .map((b) => ({ id: b.memberId, amt: b.net }))
    .sort((a, b) => b.amt - a.amt);

  const transfers: Transfer[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const d = debtors[i];
    const c = creditors[j];
    const amt = round2(Math.min(d.amt, c.amt));
    if (amt >= 0.01) {
      transfers.push({
        fromId: d.id,
        toId: c.id,
        amount: amt,
        key: `${d.id}->${c.id}:${amt.toFixed(2)}`,
      });
    }
    d.amt = round2(d.amt - amt);
    c.amt = round2(c.amt - amt);
    if (d.amt < 0.01) i++;
    if (c.amt < 0.01) j++;
  }

  return transfers;
}

export function getTotalSpend(group: GroupTab): number {
  return round2(group.expenses.reduce((sum, e) => sum + e.amount, 0));
}

export interface ReceiptLineItem {
  name: string;
  price: number;
  memberIds: string[];
}

/**
 * Splits an itemized restaurant/delivery bill with proportional GST/tip & discount across participants.
 */
export function computeItemizedSplits(
  items: ReceiptLineItem[],
  taxPct: number,
  discountAmt = 0,
): { total: number; splits: Record<string, number> } {
  const raw: Record<string, number> = {};
  let subtotal = 0;

  for (const item of items) {
    if (item.price <= 0 || item.memberIds.length === 0) continue;
    subtotal += item.price;
    const each = item.price / item.memberIds.length;
    for (const mid of item.memberIds) {
      raw[mid] = (raw[mid] || 0) + each;
    }
  }

  if (subtotal <= 0) return { total: 0, splits: {} };

  const netSubtotal = Math.max(0, subtotal - Math.max(0, discountAmt));
  const multiplier = (netSubtotal / subtotal) * (1 + Math.max(0, taxPct) / 100);
  const splits: Record<string, number> = {};
  let total = 0;
  for (const [mid, amt] of Object.entries(raw)) {
    const finalAmt = round2(amt * multiplier);
    splits[mid] = finalAmt;
    total += finalAmt;
  }
  return { total: round2(total), splits };
}

export function computeCategoryBreakdown(group: GroupTab): Array<{ category: string; amount: number; pct: number }> {
  const total = getTotalSpend(group);
  const map = new Map<string, number>();
  for (const e of group.expenses) {
    map.set(e.category, (map.get(e.category) || 0) + e.amount);
  }
  return [...map.entries()]
    .map(([category, amount]) => ({
      category,
      amount: round2(amount),
      pct: total > 0 ? Math.round((amount / total) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);
}
