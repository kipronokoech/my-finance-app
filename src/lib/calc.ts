import { addDays, daysBetween, daysInMonth, monthOf, parseISODate, todayISO } from './dates';
import { ACCOUNT_TYPES } from './defaults';
import { toBase, type LedgerTx, type Rates } from './fx';
import type { Account, AppState, Budget, Goal, ISODate, Minor, MonthKey, Recurring, Transaction } from './types';

// Pure functions only: everything here derives numbers from state and is safe
// to memoise on the inputs.
//
// Money rule: anything that adds up amounts across accounts takes LedgerTx
// (base-currency `base` field). Per-account balances use the native `amount`.

export interface Totals {
  income: Minor;
  expense: Minor;
  net: Minor;
}

export function totals(txs: LedgerTx[]): Totals {
  let income = 0;
  let expense = 0;
  for (const t of txs) {
    if (t.type === 'income') income += t.base;
    else if (t.type === 'expense') expense += t.base;
  }
  return { income, expense, net: income - expense };
}

export const inMonth = <T extends { date: ISODate }>(txs: T[], month: MonthKey) => txs.filter((t) => t.date.startsWith(month));

export const inRange = <T extends { date: ISODate }>(txs: T[], from: ISODate, to: ISODate) =>
  txs.filter((t) => t.date >= from && t.date <= to);

export function savingsRate(t: Totals): number | null {
  return t.income > 0 ? (t.income - t.expense) / t.income : null;
}

/** Signed change in an account's native balance caused by one transaction. */
function deltas(t: Transaction): [accountId: string, delta: Minor][] {
  if (t.type === 'income') return [[t.accountId, t.amount]];
  if (t.type === 'expense') return [[t.accountId, -t.amount]];
  const out: [string, Minor][] = [[t.accountId, -t.amount]];
  if (t.toAccountId) out.push([t.toAccountId, t.toAmount ?? t.amount]);
  return out;
}

/** Current balance of every account in its own currency, keyed by account id. */
export function accountBalances(state: Pick<AppState, 'accounts' | 'transactions'>): Map<string, Minor> {
  const map = new Map<string, Minor>(state.accounts.map((a) => [a.id, a.openingBalance]));
  for (const t of state.transactions) {
    for (const [id, delta] of deltas(t)) if (map.has(id)) map.set(id, map.get(id)! + delta);
  }
  return map;
}

export interface NetWorth {
  total: Minor;
  assets: Minor;
  liabilities: Minor;
}

/** Net worth in the base currency, valuing foreign balances at today's rates. */
export function netWorth(accounts: Account[], balances: Map<string, Minor>, rates: Rates): NetWorth {
  let assets = 0;
  let liabilities = 0;
  for (const a of accounts) {
    // Debts (cards, loans, overdrafts) carry negative balances. Classify by
    // sign rather than account type, so an overpaid card counts as an asset.
    const b = toBase(balances.get(a.id) ?? 0, a.currency, rates);
    if (b >= 0) assets += b;
    else liabilities -= b;
  }
  return { total: assets - liabilities, assets, liabilities };
}

/* -------------------------------------------------------------------------- */
/* Time buckets (day / week / month)                                          */
/* -------------------------------------------------------------------------- */

export type Granularity = 'day' | 'week' | 'month';

export interface Bucket {
  key: string;
  start: ISODate;
  end: ISODate;
}

/** Monday of the week containing `iso`. */
export function weekStart(iso: ISODate): ISODate {
  const dow = (parseISODate(iso).getDay() + 6) % 7;
  return addDays(iso, -dow);
}

/** Consecutive buckets covering [from, to]; the first and last are clipped to the range. */
export function makeBuckets(from: ISODate, to: ISODate, g: Granularity): Bucket[] {
  const out: Bucket[] = [];
  if (from > to) return out;
  if (g === 'day') {
    for (let d = from; d <= to; d = addDays(d, 1)) out.push({ key: d, start: d, end: d });
  } else if (g === 'week') {
    for (let s = weekStart(from); s <= to; s = addDays(s, 7)) {
      const e = addDays(s, 6);
      out.push({ key: s, start: s < from ? from : s, end: e > to ? to : e });
    }
  } else {
    let m = monthOf(from);
    while (m <= monthOf(to)) {
      const s = `${m}-01`;
      const e = `${m}-${String(daysInMonth(m)).padStart(2, '0')}`;
      out.push({ key: m, start: s < from ? from : s, end: e > to ? to : e });
      const [y, mm] = m.split('-').map(Number);
      m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`;
    }
  }
  return out;
}

export interface Flow {
  key: string;
  income: Minor;
  expense: Minor;
  net: Minor;
}

/** Income and spending per bucket, in the base currency. */
export function flowsByBucket(txs: LedgerTx[], buckets: Bucket[]): Flow[] {
  const rows = buckets.map((b) => ({ key: b.key, income: 0, expense: 0, net: 0 }));
  for (const t of txs) {
    if (t.type === 'transfer') continue;
    const i = findBucket(buckets, t.date);
    if (i < 0) continue;
    if (t.type === 'income') rows[i].income += t.base;
    else rows[i].expense += t.base;
  }
  for (const r of rows) r.net = r.income - r.expense;
  return rows;
}

function findBucket(buckets: Bucket[], date: ISODate): number {
  let lo = 0;
  let hi = buckets.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (date < buckets[mid].start) hi = mid - 1;
    else if (date > buckets[mid].end) lo = mid + 1;
    else return mid;
  }
  return -1;
}

export function monthlyFlows(txs: LedgerTx[], months: MonthKey[]): (Flow & { month: MonthKey })[] {
  if (!months.length) return [];
  const buckets = makeBuckets(`${months[0]}-01`, `${months[months.length - 1]}-${daysInMonth(months[months.length - 1])}`, 'month');
  return flowsByBucket(txs, buckets).map((f) => ({ ...f, month: f.key }));
}

/**
 * Total balance (base currency, today's rates) at the end of each given date.
 * Optionally limited to one account. Dates must be ascending.
 */
export function balanceSeries(state: AppState, rates: Rates, ends: ISODate[], accountId?: string): Minor[] {
  const accounts = accountId ? state.accounts.filter((a) => a.id === accountId) : state.accounts;
  const running = new Map(accounts.map((a) => [a.id, a.openingBalance]));
  const events = state.transactions
    .flatMap((t) => deltas(t).map(([id, delta]) => ({ date: t.date, id, delta })))
    .filter((e) => running.has(e.id))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const out: Minor[] = [];
  let i = 0;
  for (const end of ends) {
    while (i < events.length && events[i].date <= end) {
      const e = events[i++];
      running.set(e.id, running.get(e.id)! + e.delta);
    }
    out.push(accounts.reduce((s, a) => s + toBase(running.get(a.id)!, a.currency, rates), 0));
  }
  return out;
}

/** Net worth at the end of each month. */
export function netWorthSeries(state: AppState, rates: Rates, months: MonthKey[]): { month: MonthKey; value: Minor }[] {
  const ends = months.map((m) => `${m}-${String(daysInMonth(m)).padStart(2, '0')}`);
  const values = balanceSeries(state, rates, ends);
  return months.map((month, i) => ({ month, value: values[i] }));
}

/**
 * Spending (or income) per category in the base currency, largest first.
 * Pass `rollup` to merge sub-categories into their parent. `undefined` key = uncategorised.
 */
export function byCategory(
  txs: LedgerTx[],
  kind: 'expense' | 'income' = 'expense',
  rollup: (id: string | undefined) => string | undefined = (id) => id,
) {
  const map = new Map<string | undefined, Minor>();
  for (const t of txs) {
    if (t.type !== kind) continue;
    const key = rollup(t.categoryId);
    map.set(key, (map.get(key) ?? 0) + t.base);
  }
  return [...map.entries()]
    .map(([categoryId, amount]) => ({ categoryId, amount }))
    .sort((a, b) => b.amount - a.amount);
}

export type BudgetHealth = 'ok' | 'warning' | 'over';

export interface BudgetRow {
  budget: Budget;
  spent: Minor;
  remaining: Minor;
  pct: number;
  health: BudgetHealth;
  /** Projected month-end spend at the current daily pace (current month only). */
  projected: Minor | null;
}

/** How far through `month` today is, as a 0-1 fraction (1 for past months, 0 for future). */
export function monthProgress(month: MonthKey, today: ISODate = todayISO()): number {
  const current = monthOf(today);
  if (month < current) return 1;
  if (month > current) return 0;
  return Number(today.slice(8, 10)) / daysInMonth(month);
}

/** Budget status for a month. Budgets apply to top-level categories and include their sub-categories. */
export function budgetRows(
  budgets: Budget[],
  ledger: LedgerTx[],
  rollup: (id: string | undefined) => string | undefined,
  month: MonthKey,
  today: ISODate = todayISO(),
): BudgetRow[] {
  const monthTx = inMonth(ledger, month);
  const spent = new Map(byCategory(monthTx, 'expense', rollup).map((r) => [r.categoryId, r.amount]));
  const count = new Map<string | undefined, number>();
  for (const t of monthTx) {
    if (t.type === 'expense') {
      const key = rollup(t.categoryId);
      count.set(key, (count.get(key) ?? 0) + 1);
    }
  }
  const progress = monthProgress(month, today);
  return budgets
    .map((budget) => {
      const s = spent.get(budget.categoryId) ?? 0;
      const pct = budget.amount > 0 ? s / budget.amount : 0;
      // Extrapolating only makes sense for steady spending (groceries, transport).
      // A once-a-month bill paid early would otherwise look like a runaway pace.
      const steady = (count.get(budget.categoryId) ?? 0) >= 3;
      const projected = steady && progress > 0 && progress < 1 ? Math.round(s / progress) : null;
      const health: BudgetHealth = pct > 1 ? 'over' : pct >= 0.85 || (projected ?? 0) > budget.amount ? 'warning' : 'ok';
      return { budget, spent: s, remaining: budget.amount - s, pct, health, projected };
    })
    .sort((a, b) => b.pct - a.pct);
}

/**
 * What can still be spent per day this month without breaking any budget.
 * Overspent categories do not eat into the others' allowance.
 */
export function safeToSpend(rows: BudgetRow[], month: MonthKey, today: ISODate = todayISO()) {
  const left = rows.reduce((s, r) => s + Math.max(r.remaining, 0), 0);
  const daysLeft = monthOf(today) === month ? daysInMonth(month) - Number(today.slice(8, 10)) + 1 : 0;
  return { left, daysLeft, perDay: daysLeft > 0 ? Math.floor(left / daysLeft) : 0 };
}

export function goalSaved(goal: Goal): Minor {
  return goal.entries.reduce((s, e) => s + e.amount, 0);
}

export interface GoalStatus {
  saved: Minor;
  pct: number;
  remaining: Minor;
  done: boolean;
  monthsLeft: number | null;
  /** Amount to save each month to hit the deadline. */
  perMonth: Minor | null;
}

export function goalStatus(goal: Goal, today: ISODate = todayISO()): GoalStatus {
  const saved = goalSaved(goal);
  const remaining = Math.max(goal.target - saved, 0);
  const done = saved >= goal.target;
  let monthsLeft: number | null = null;
  let perMonth: Minor | null = null;
  if (goal.deadline && !done) {
    monthsLeft = Math.max(daysBetween(today, goal.deadline) / 30.44, 0);
    perMonth = monthsLeft >= 1 ? Math.ceil(remaining / monthsLeft) : remaining;
  }
  return { saved, pct: goal.target > 0 ? saved / goal.target : 0, remaining, done, monthsLeft, perMonth };
}

export interface UpcomingItem {
  item: Recurring;
  daysAway: number;
}

export function upcoming(recurring: Recurring[], horizonDays: number, today: ISODate = todayISO()): UpcomingItem[] {
  const limit = addDays(today, horizonDays);
  return recurring
    .filter((r) => r.active && r.nextDate <= limit)
    .map((item) => ({ item, daysAway: daysBetween(today, item.nextDate) }))
    .sort((a, b) => a.daysAway - b.daysAway);
}

/** Recurring amount normalised to a monthly figure, in the item's account currency. */
export function monthlyEquivalent(r: Recurring): Minor {
  if (r.frequency === 'weekly') return Math.round((r.amount * 52) / 12);
  if (r.frequency === 'yearly') return Math.round(r.amount / 12);
  return r.amount;
}

/** Newest first; same-day ties broken by creation time. */
export function sortTransactions<T extends Transaction>(txs: T[]): T[] {
  return [...txs].sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1));
}

export interface Projection {
  /** Balance without the transaction being added or edited. */
  before: Minor;
  after: Minor;
  /** True when an account that should not go negative ends up below zero because of this change. */
  overdraws: boolean;
}

/**
 * What an account's balance would be after a change of `delta` (in the
 * account's currency), ignoring `excludeTxId` (the transaction being edited).
 * Cards and loans are expected to go negative, so they never "overdraw".
 */
export function projectBalance(
  state: Pick<AppState, 'accounts' | 'transactions'>,
  accountId: string,
  delta: Minor,
  excludeTxId?: string,
): Projection | null {
  const account = state.accounts.find((a) => a.id === accountId);
  if (!account) return null;
  let before = account.openingBalance;
  for (const t of state.transactions) {
    if (t.id === excludeTxId) continue;
    for (const [id, d] of deltas(t)) if (id === accountId) before += d;
  }
  const after = before + delta;
  return { before, after, overdraws: !ACCOUNT_TYPES[account.type].liability && delta < 0 && after < 0 };
}
