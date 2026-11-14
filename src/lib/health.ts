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
  /** Which of the two checks set the score (the weaker one). */
  limitedBy: 'runway' | 'debt' | null;
  /**
   * Cash, bank, mobile money and savings, minus credit card debt. Overdrawn
   * accounts count as negative, so this can go below zero.
   */
  available: Minor;
  avgMonthlySpend: Minor;
  /** How many months the available cash would cover at the usual spending rate. */
  months: number | null;
  /** Everything owned (positive balances) and owed (negative balances, any account type). */
  owned: Minor;
  owed: Minor;
  /** owed / owned; Infinity when owing with nothing owned. */
  debtRatio: number | null;
}

/** Accounts you can spend from at short notice. Investments and loans are excluded. */
const LIQUID = new Set(['cash', 'bank', 'mobile', 'savings']);

/**
 * Balance looks at two things and reports the weaker:
 * 1. Runway: cash you can reach (overdrafts and card debt subtracted) divided
 *    by typical monthly spending. 0 months is at risk, 3 okay, 6+ excellent.
 * 2. Debt load: what you owe against what you own, across every account,
 *    loans included. Owing nothing is excellent, about a third is okay,
 *    owing as much as you own is at risk.
 * Taking the weaker one means a large debt cannot hide behind a healthy
 * bank balance, and vice versa.
 */
export function balanceHealth(state: AppState, ledger: LedgerTx[], rates: Rates, today: ISODate = todayISO()): BalanceHealth {
  const balances = accountBalances(state);
  let available = 0;
  let owned = 0;
  let owed = 0;
  for (const a of state.accounts) {
    const b = toBase(balances.get(a.id) ?? 0, a.currency, rates);
    if (b >= 0) owned += b;
    else owed -= b;
    // Signed on purpose: an overdraft is money you owe, not zero.
    if (LIQUID.has(a.type) || a.type === 'card') available += b;
  }

  const month = monthOf(today);
  const prior = [1, 2, 3].map((i) => addMonths(month, -i));
  const earliestMonth = ledger.reduce((m, t) => (t.date < m ? t.date : m), '9999').slice(0, 7);
  const complete = prior.filter((m) => m >= earliestMonth);
  const spend = complete.map((m) => spentBetween(ledger, `${m}-01`, `${m}-${daysInMonth(m)}`));
  const avgMonthlySpend = spend.length ? Math.round(spend.reduce((s, x) => s + x, 0) / spend.length) : 0;

  const months = avgMonthlySpend > 0 ? Math.max(available, 0) / avgMonthlySpend : null;
  const runwayScore = months === null ? null : interpolate(months, [[0, -1], [1, -0.5], [3, 0], [6, 1]]);

  const debtRatio = owned + owed === 0 ? null : owned > 0 ? owed / owned : Infinity;
  const debtScore =
    debtRatio === null ? null : interpolate(Math.min(debtRatio, 2), [[0, 1], [0.15, 0.5], [0.35, 0], [0.6, -0.6], [1, -1]]);

  let score: number | null = null;
  let limitedBy: BalanceHealth['limitedBy'] = null;
  if (runwayScore !== null && (debtScore === null || runwayScore <= debtScore)) {
    score = runwayScore;
    limitedBy = 'runway';
  } else if (debtScore !== null) {
    score = debtScore;
    limitedBy = 'debt';
  }
  return { score, limitedBy, available, avgMonthlySpend, months, owned, owed, debtRatio };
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
