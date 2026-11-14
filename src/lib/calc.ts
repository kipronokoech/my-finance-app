import { addDays, daysBetween, daysInMonth, monthOf, todayISO } from './dates';
import type { Account, AppState, Budget, Goal, ISODate, Minor, MonthKey, Recurring, Transaction } from './types';

// Pure functions only: everything here derives numbers from state and is safe
// to memoise on the inputs.

export interface Totals {
  income: Minor;
  expense: Minor;
  net: Minor;
}

export function totals(txs: Transaction[]): Totals {
  let income = 0;
  let expense = 0;
  for (const t of txs) {
    if (t.type === 'income') income += t.amount;
    else if (t.type === 'expense') expense += t.amount;
  }
  return { income, expense, net: income - expense };
}

export const inMonth = (txs: Transaction[], month: MonthKey) => txs.filter((t) => t.date.startsWith(month));

export function savingsRate(t: Totals): number | null {
  return t.income > 0 ? (t.income - t.expense) / t.income : null;
}

/** Current balance of every account, keyed by account id. */
export function accountBalances(state: Pick<AppState, 'accounts' | 'transactions'>): Map<string, Minor> {
  const map = new Map<string, Minor>(state.accounts.map((a) => [a.id, a.openingBalance]));
  const bump = (id: string | undefined, delta: number) => {
    if (id && map.has(id)) map.set(id, map.get(id)! + delta);
  };
  for (const t of state.transactions) {
    if (t.type === 'income') bump(t.accountId, t.amount);
    else if (t.type === 'expense') bump(t.accountId, -t.amount);
    else {
      bump(t.accountId, -t.amount);
      bump(t.toAccountId, t.amount);
    }
  }
  return map;
}

export interface NetWorth {
  total: Minor;
  assets: Minor;
  liabilities: Minor;
}

export function netWorth(accounts: Account[], balances: Map<string, Minor>): NetWorth {
  let assets = 0;
  let liabilities = 0;
  for (const a of accounts) {
    // Debts (cards, loans, overdrafts) carry negative balances. Classify by
    // sign rather than account type, so an overpaid card counts as an asset.
    const b = balances.get(a.id) ?? 0;
    if (b >= 0) assets += b;
    else liabilities -= b;
  }
  return { total: assets - liabilities, assets, liabilities };
}

export interface MonthFlow {
  month: MonthKey;
  income: Minor;
  expense: Minor;
  net: Minor;
}

export function monthlyFlows(txs: Transaction[], months: MonthKey[]): MonthFlow[] {
  const index = new Map(months.map((m, i) => [m, i]));
  const rows = months.map((month) => ({ month, income: 0, expense: 0, net: 0 }));
  for (const t of txs) {
    const i = index.get(monthOf(t.date));
    if (i === undefined) continue;
    if (t.type === 'income') rows[i].income += t.amount;
    else if (t.type === 'expense') rows[i].expense += t.amount;
  }
  for (const r of rows) r.net = r.income - r.expense;
  return rows;
}

/**
 * Net worth at the end of each month. Opening balances are treated as
 * existing before the first transaction; transfers cancel out because both
 * sides are tracked accounts.
 */
export function netWorthSeries(state: AppState, months: MonthKey[]): { month: MonthKey; value: Minor }[] {
  const opening = state.accounts.reduce((s, a) => s + a.openingBalance, 0);
  const flowByMonth = new Map<MonthKey, number>();
  for (const t of state.transactions) {
    if (t.type === 'transfer') continue;
    const m = monthOf(t.date);
    flowByMonth.set(m, (flowByMonth.get(m) ?? 0) + (t.type === 'income' ? t.amount : -t.amount));
  }
  const sortedMonths = [...flowByMonth.keys()].sort();
  return months.map((month) => {
    let value = opening;
    for (const m of sortedMonths) {
      if (m > month) break;
      value += flowByMonth.get(m)!;
    }
    return { month, value };
  });
}

/** Spending (or income) per category, largest first. `undefined` key = uncategorised. */
export function byCategory(txs: Transaction[], kind: 'expense' | 'income' = 'expense') {
  const map = new Map<string | undefined, Minor>();
  for (const t of txs) {
    if (t.type !== kind) continue;
    map.set(t.categoryId, (map.get(t.categoryId) ?? 0) + t.amount);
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

export function budgetRows(state: AppState, month: MonthKey, today: ISODate = todayISO()): BudgetRow[] {
  const monthTx = inMonth(state.transactions, month);
  const spent = new Map(byCategory(monthTx).map((r) => [r.categoryId, r.amount]));
  const count = new Map<string | undefined, number>();
  for (const t of monthTx) if (t.type === 'expense') count.set(t.categoryId, (count.get(t.categoryId) ?? 0) + 1);
  const progress = monthProgress(month, today);
  return state.budgets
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

/** Recurring amount normalised to a monthly figure, for "fixed costs per month". */
export function monthlyEquivalent(r: Recurring): Minor {
  if (r.frequency === 'weekly') return Math.round((r.amount * 52) / 12);
  if (r.frequency === 'yearly') return Math.round(r.amount / 12);
  return r.amount;
}

/** Newest first; same-day ties broken by creation time. */
export function sortTransactions(txs: Transaction[]): Transaction[] {
  return [...txs].sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1));
}
