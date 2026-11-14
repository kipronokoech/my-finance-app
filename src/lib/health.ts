import { accountBalances, totals } from './calc';
import { addDays, addMonths, daysInMonth, monthOf, todayISO } from './dates';
import { toBase, type LedgerTx, type Rates } from './fx';
import type { AppState, ISODate, Minor } from './types';

// Three simple, explainable health scores, each from -1 (bad) to +1 (good)
// with 0 meaning "okay". The thresholds are common rules of thumb, not
// financial advice; they live here so they are easy to tune in one place.

/** Linear interpolation through (x, score) points, clamped at both ends. Points ascending by x. */
function interpolate(x: number, points: [number, number][]): number {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x0, y0] = points[i - 1];
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return points[points.length - 1][1];
}

export type HealthLevel = 'at-risk' | 'attention' | 'okay' | 'good' | 'excellent';

export function levelOf(score: number): { level: HealthLevel; label: string } {
  if (score >= 0.6) return { level: 'excellent', label: 'Excellent' };
  if (score >= 0.2) return { level: 'good', label: 'Good' };
  if (score > -0.2) return { level: 'okay', label: 'Okay' };
  if (score > -0.6) return { level: 'attention', label: 'Needs attention' };
  return { level: 'at-risk', label: 'At risk' };
}

/** Spending in a date range, base currency. */
const spentBetween = (ledger: LedgerTx[], from: ISODate, to: ISODate) =>
  ledger.reduce((s, t) => (t.type === 'expense' && t.date >= from && t.date <= to ? s + t.base : s), 0);

/* -------------------------------------------------------------------------- */

export interface BalanceHealth {
  score: number | null;
  /** Cash you can reach quickly, minus credit card debt. */
  available: Minor;
  avgMonthlySpend: Minor;
  /** How many months the available cash would cover at the usual spending rate. */
  months: number | null;
}

/**
 * Balance: months of runway. Cash, bank, mobile money and savings, minus card
 * debt, divided by typical monthly spending (last 3 complete months).
 * 0 months is at risk, 3 months is okay, 6+ months is excellent.
 */
export function balanceHealth(state: AppState, ledger: LedgerTx[], rates: Rates, today: ISODate = todayISO()): BalanceHealth {
  const balances = accountBalances(state);
  let available = 0;
  for (const a of state.accounts) {
    const b = toBase(balances.get(a.id) ?? 0, a.currency, rates);
    if (['cash', 'bank', 'mobile', 'savings'].includes(a.type)) available += Math.max(b, 0);
    else if (a.type === 'card') available += Math.min(b, 0);
  }
  const month = monthOf(today);
  const prior = [1, 2, 3].map((i) => addMonths(month, -i));
  const earliestMonth = ledger.reduce((m, t) => (t.date < m ? t.date : m), '9999').slice(0, 7);
  const complete = prior.filter((m) => m >= earliestMonth);
  const spend = complete.map((m) => spentBetween(ledger, `${m}-01`, `${m}-${daysInMonth(m)}`));
  const avgMonthlySpend = spend.length ? Math.round(spend.reduce((s, x) => s + x, 0) / spend.length) : 0;
  if (avgMonthlySpend <= 0) return { score: null, available, avgMonthlySpend, months: null };
  const months = available / avgMonthlySpend;
  return {
    score: interpolate(months, [[0, -1], [1, -0.5], [3, 0], [6, 1]]),
    available,
    avgMonthlySpend,
    months,
  };
}

/* -------------------------------------------------------------------------- */

export interface CashflowHealth {
  score: number | null;
  income: Minor;
  expense: Minor;
  /** Share of income kept over the last 90 days. */
  rate: number | null;
}

/**
 * Cash flow: savings rate over the last 90 days (smooths out the timing of
 * paydays). Spending more than you earn is at risk, about 10% kept is okay,
 * 35%+ is excellent.
 */
export function cashflowHealth(ledger: LedgerTx[], today: ISODate = todayISO()): CashflowHealth {
  const from = addDays(today, -89);
  const t = totals(ledger.filter((x) => x.date >= from && x.date <= today));
  if (t.income === 0 && t.expense === 0) return { score: null, income: 0, expense: 0, rate: null };
  if (t.income === 0) return { score: -1, income: 0, expense: t.expense, rate: null };
  const rate = (t.income - t.expense) / t.income;
  return {
    score: interpolate(rate, [[-0.25, -1], [0, -0.4], [0.1, 0], [0.2, 0.5], [0.35, 1]]),
    income: t.income,
    expense: t.expense,
    rate,
  };
}

/* -------------------------------------------------------------------------- */

export interface SpendingHealth {
  score: number | null;
  spent: Minor;
  /** What you had usually spent by this day of the month (average of the last 3 months). */
  usual: Minor;
  ratio: number | null;
}

/**
 * Spending: this month so far against what you usually had spent by the same
 * day in the previous 3 months. Comparing like-for-like days means rent on
 * the 1st does not look like a spending spree. 40% above usual is at risk,
 * on par is okay, 30% below is excellent.
 */
export function spendingHealth(ledger: LedgerTx[], today: ISODate = todayISO()): SpendingHealth {
  const month = monthOf(today);
  const day = Number(today.slice(8, 10));
  const spent = spentBetween(ledger, `${month}-01`, today);
  const earliestMonth = ledger.reduce((m, t) => (t.date < m ? t.date : m), '9999').slice(0, 7);
  const prior = [1, 2, 3].map((i) => addMonths(month, -i)).filter((m) => m >= earliestMonth);
  const sameDay = prior.map((m) => {
    const d = String(Math.min(day, daysInMonth(m))).padStart(2, '0');
    return spentBetween(ledger, `${m}-01`, `${m}-${d}`);
  });
  const usual = sameDay.length ? Math.round(sameDay.reduce((s, x) => s + x, 0) / sameDay.length) : 0;
  if (usual <= 0) return { score: null, spent, usual, ratio: null };
  const ratio = spent / usual;
  return { score: interpolate(ratio, [[0.7, 1], [1, 0], [1.4, -1]]), spent, usual, ratio };
}
