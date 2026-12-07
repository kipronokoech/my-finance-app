/**
 * Insights over parsed M-PESA lines: month by month, fees and Fuliza, recurring
 * payments and the cash-flow rhythm around payday. Pure functions of the lines,
 * so they work on one statement in memory now and on imported history later.
 *
 * "Money in" and "money out" leave out moves between your own M-PESA, M-Shwari,
 * unit trusts and Fuliza: those are counted as savings and borrowing instead.
 */
import { addDays, addMonths, daysBetween, daysInMonth, parseISODate } from '../dates';
import type { ISODate, Minor, MonthKey } from '../types';
import { payeeKey, type MpesaKind, type MpesaTx } from './classify';

const SAVING: MpesaKind[] = ['mshwari-deposit', 'investment-buy'];
const UNSAVING: MpesaKind[] = ['mshwari-withdraw', 'investment-sell'];
const INTERNAL: MpesaKind[] = [...SAVING, ...UNSAVING, 'fuliza-draw', 'fuliza-repay'];
/** Kinds that pay someone you can name. */
const PAYMENTS: MpesaKind[] = ['send', 'paybill', 'till', 'pochi', 'withdrawal', 'investment-buy'];

const stamp = (t: MpesaTx) => `${t.date} ${t.time}`;

/** Oldest first. Input is newest first in balance order (as parsed); the stable sort keeps same-second order. */
export function chronological(txs: MpesaTx[]): MpesaTx[] {
  return [...txs].reverse().sort((a, b) => (stamp(a) < stamp(b) ? -1 : stamp(a) > stamp(b) ? 1 : 0));
}

export const moneyIn = (t: MpesaTx) => (INTERNAL.includes(t.kind) ? 0 : t.paidIn);
export const moneyOut = (t: MpesaTx) => (INTERNAL.includes(t.kind) ? 0 : t.withdrawn);

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

function monthsBetween(from: MonthKey, to: MonthKey): MonthKey[] {
  const out: MonthKey[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}

/** Months fully inside [from, to]. */
function fullMonths(from: ISODate, to: ISODate): Set<MonthKey> {
  return new Set(
    monthsBetween(from.slice(0, 7), to.slice(0, 7)).filter((m) => from <= `${m}-01` && to >= `${m}-${String(daysInMonth(m)).padStart(2, '0')}`),
  );
}

/* -------------------------------------------------------------------------- */
/* Month by month                                                             */
/* -------------------------------------------------------------------------- */

export interface MonthFlow {
  month: MonthKey;
  moneyIn: Minor;
  /** Includes fees. */
  moneyOut: Minor;
  net: Minor;
  /** Into M-Shwari and unit trusts, minus what came back out. */
  saved: Minor;
  fees: Minor;
  fulizaDrawn: Minor;
  fulizaRepaid: Minor;
  /** Balance after the month's last line. */
  endBalance: Minor;
  lines: number;
  /** The statement covers only part of this month. */
  partial: boolean;
}

export function monthlyFlows(txs: MpesaTx[], period?: { from: ISODate; to: ISODate }): MonthFlow[] {
  const chrono = chronological(txs);
  if (!chrono.length) return [];
  const from = period?.from ?? chrono[0].date;
  const to = period?.to ?? chrono[chrono.length - 1].date;
  const full = fullMonths(from, to);
  const months = new Map<MonthKey, MonthFlow>();
  let balance = chrono[0].balance - chrono[0].paidIn + chrono[0].withdrawn;
  for (const m of monthsBetween(from.slice(0, 7), to.slice(0, 7))) {
    months.set(m, { month: m, moneyIn: 0, moneyOut: 0, net: 0, saved: 0, fees: 0, fulizaDrawn: 0, fulizaRepaid: 0, endBalance: 0, lines: 0, partial: !full.has(m) });
  }
  for (const t of chrono) {
    const f = months.get(t.date.slice(0, 7));
    if (!f) continue;
    f.moneyIn += moneyIn(t);
    f.moneyOut += moneyOut(t);
    if (SAVING.includes(t.kind)) f.saved += t.withdrawn;
    if (UNSAVING.includes(t.kind)) f.saved -= t.paidIn;
    if (t.kind === 'charge') f.fees += t.withdrawn;
    if (t.kind === 'fuliza-draw') f.fulizaDrawn += t.paidIn;
    if (t.kind === 'fuliza-repay') f.fulizaRepaid += t.withdrawn;
    f.lines++;
  }
  // Ending balances carry through months with no lines.
  const byMonth = new Map(chrono.map((t) => [t.date.slice(0, 7), t.balance]));
  return [...months.values()].map((f) => {
    balance = byMonth.get(f.month) ?? balance;
    return { ...f, net: f.moneyIn - f.moneyOut, endBalance: balance };
  });
}

/* -------------------------------------------------------------------------- */
/* Fees                                                                       */
/* -------------------------------------------------------------------------- */

export interface FeeGroup {
  /** What the fee was charged on, found through the shared receipt number. */
  kind: MpesaKind;
  fees: Minor;
  /** Fee lines. */
  count: number;
  /** Lines of that kind, charged or not. */
  of: number;
}

export interface FeeSummary {
  total: Minor;
  count: number;
  byKind: FeeGroup[];
  /** Fees as a share of money out (0 to 1). */
  shareOfSpending: number;
}

export function feeSummary(txs: MpesaTx[]): FeeSummary {
  const parent = new Map<string, MpesaKind>();
  for (const t of txs) if (t.kind !== 'charge' && !parent.has(t.receipt)) parent.set(t.receipt, t.kind);
  const groups = new Map<MpesaKind, FeeGroup>();
  let total = 0;
  for (const t of txs) {
    if (t.kind !== 'charge') continue;
    const kind = parent.get(t.receipt) ?? 'other';
    const g = groups.get(kind) ?? { kind, fees: 0, count: 0, of: txs.filter((x) => x.kind === kind).length };
    g.fees += t.withdrawn;
    g.count++;
    groups.set(kind, g);
    total += t.withdrawn;
  }
  const out = txs.reduce((s, t) => s + moneyOut(t), 0);
  return {
    total,
    count: [...groups.values()].reduce((s, g) => s + g.count, 0),
    byKind: [...groups.values()].sort((a, b) => b.fees - a.fees),
    shareOfSpending: out ? total / out : 0,
  };
}

/* -------------------------------------------------------------------------- */
/* Fuliza                                                                     */
/* -------------------------------------------------------------------------- */

/** From the first draw while nothing is owed until repayments cover what was drawn. */
export interface FulizaSpell {
  start: ISODate;
  /** Missing while still owed when the statement ends. */
  end?: ISODate;
  drawn: Minor;
  repaid: Minor;
  draws: number;
}

export interface FulizaSummary {
  drawn: Minor;
  repaid: Minor;
  draws: number;
  spells: FulizaSpell[];
  /** Days with something owed (a spell repaid the same day counts as one day). */
  daysOwing: number;
  /** Median days from a spell's first draw to its last repayment, repaid spells only. */
  daysToRepay: number;
  /** Repaid minus drawn over spells that were fully repaid: fees and daily charges. */
  cost: Minor;
  /** Cost per KES 100 borrowed in those spells; null when none were repaid. */
  costPer100: number | null;
  /** Repaid for borrowing from before the statement began. */
  owedAtStart: Minor;
  /** Drawn and not yet repaid when the statement ends (before charges). */
  owedAtEnd: Minor;
}

export function fulizaSummary(txs: MpesaTx[]): FulizaSummary {
  const chrono = chronological(txs);
  const spells: FulizaSpell[] = [];
  let open: FulizaSpell | null = null;
  let owedAtStart = 0;
  for (const t of chrono) {
    if (t.kind === 'fuliza-draw') {
      open ??= { start: t.date, drawn: 0, repaid: 0, draws: 0 };
      open.drawn += t.paidIn;
      open.draws++;
    } else if (t.kind === 'fuliza-repay') {
      if (!open) {
        owedAtStart += t.withdrawn;
        continue;
      }
      open.repaid += t.withdrawn;
      if (open.repaid >= open.drawn) {
        spells.push({ ...open, end: t.date });
        open = null;
      }
    }
  }
  if (open) spells.push(open);
  const last = chrono.at(-1)?.date;
  const repaid = spells.filter((s) => s.end);
  const drawnRepaid = repaid.reduce((s, x) => s + x.drawn, 0);
  const cost = repaid.reduce((s, x) => s + x.repaid - x.drawn, 0);
  return {
    drawn: spells.reduce((s, x) => s + x.drawn, 0),
    repaid: spells.reduce((s, x) => s + x.repaid, 0) + owedAtStart,
    draws: spells.reduce((s, x) => s + x.draws, 0),
    spells,
    daysOwing: spells.reduce((s, x) => s + daysBetween(x.start, x.end ?? last ?? x.start) + 1, 0),
    daysToRepay: median(repaid.map((s) => daysBetween(s.start, s.end!))),
    cost,
    costPer100: drawnRepaid ? (cost / drawnRepaid) * 100 : null,
    owedAtStart,
    owedAtEnd: open ? open.drawn - open.repaid : 0,
  };
}

/* -------------------------------------------------------------------------- */
/* Recurring payments                                                         */
/* -------------------------------------------------------------------------- */

export interface RecurringPayment {
  key: string;
  name: string;
  number?: string;
  kind: MpesaKind;
  /** Months with at least one payment, and the full months the statement covers. */
  months: number;
  outOf: number;
  /** Median total in a month it was paid. */
  perMonth: Minor;
  /** Median payments in a month it was paid. */
  timesPerMonth: number;
  /** Bills: paid once or twice a month at a steady amount. Habits: paid often (a shop, a person). */
  type: 'bill' | 'habit';
  /** Median day of the month of the first payment (bills). */
  usualDay?: number;
  last: ISODate;
  /** Next expected payment (bills). */
  next?: ISODate;
}

export function recurringPayments(txs: MpesaTx[], period?: { from: ISODate; to: ISODate }): RecurringPayment[] {
  const chrono = chronological(txs).filter((t) => PAYMENTS.includes(t.kind) && t.withdrawn > 0);
  if (!chrono.length) return [];
  const from = period?.from ?? chrono[0].date;
  const to = period?.to ?? chrono[chrono.length - 1].date;
  const outOf = Math.max(1, fullMonths(from, to).size);
  const groups = new Map<string, MpesaTx[]>();
  for (const t of chrono) {
    const key = payeeKey(t.kind, t.counterparty);
    if (key) groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const out: RecurringPayment[] = [];
  for (const [key, list] of groups) {
    const byMonth = new Map<MonthKey, MpesaTx[]>();
    for (const t of list) byMonth.set(t.date.slice(0, 7), [...(byMonth.get(t.date.slice(0, 7)) ?? []), t]);
    const months = byMonth.size;
    if (months < 3 || months < Math.ceil(outOf * 0.6)) continue;
    const totals = [...byMonth.values()].map((ts) => ts.reduce((s, t) => s + t.withdrawn, 0));
    const perMonth = median(totals);
    const timesPerMonth = median([...byMonth.values()].map((ts) => ts.length));
    // Steady: most months within 35% of the usual amount.
    const steady = totals.filter((x) => Math.abs(x - perMonth) <= perMonth * 0.35).length >= totals.length * 0.75;
    const type = timesPerMonth <= 2 && steady ? 'bill' : 'habit';
    const last = list[list.length - 1];
    const first = list[0];
    let usualDay: number | undefined;
    let next: ISODate | undefined;
    if (type === 'bill') {
      usualDay = median([...byMonth.values()].map((ts) => Number(ts[0].date.slice(8))));
      const month = addMonths(last.date.slice(0, 7), 1);
      next = `${month}-${String(Math.min(usualDay, daysInMonth(month))).padStart(2, '0')}`;
    }
    out.push({
      key,
      name: first.counterparty?.name ?? '',
      number: first.counterparty?.number,
      kind: first.kind,
      months,
      outOf,
      perMonth,
      timesPerMonth,
      type,
      usualDay,
      last: last.date,
      next,
    });
  }
  return out.sort((a, b) => (a.type === b.type ? b.perMonth - a.perMonth : a.type === 'bill' ? -1 : 1));
}

/* -------------------------------------------------------------------------- */
/* Cash-flow rhythm                                                           */
/* -------------------------------------------------------------------------- */

export interface PayCycle {
  payday: ISODate;
  /** The next payday; the cycle runs up to the day before. */
  until: ISODate;
  /** First day the balance ended below the threshold. */
  lowFrom?: ISODate;
  daysLow: number;
}

export interface Rhythm {
  /** End-of-day balance for every day from the first line to the last. */
  daily: { date: ISODate; balance: Minor }[];
  lowest?: { date: ISODate; balance: Minor };
  threshold: Minor;
  daysBelow: number;
  /** The largest regular money in: paid in most months by the same sender. */
  income?: Income;
  paydays: ISODate[];
  /** Complete cycles from one payday to the next. */
  cycles: PayCycle[];
  /** Median days from payday until the balance first ended a day low, over cycles where it did. */
  daysToLow: number;
  /** Fuliza draws in the 7 days before a payday, of all draws. */
  fulizaBeforePayday: { draws: number; of: number };
  /** Money out by weekday, Monday first. */
  byWeekday: { moneyOut: Minor; count: number }[];
  byTime: { band: 'Night' | 'Morning' | 'Afternoon' | 'Evening'; hours: string; moneyOut: Minor; count: number }[];
}

const BANDS = [
  { band: 'Night', hours: '00–06' },
  { band: 'Morning', hours: '06–12' },
  { band: 'Afternoon', hours: '12–18' },
  { band: 'Evening', hours: '18–24' },
] as const;

interface Income {
  key: string;
  name: string;
  usualDay: number;
  amount: Minor;
}

function findIncome(chrono: MpesaTx[]): (Income & { dates: ISODate[] }) | undefined {
  const groups = new Map<string, MpesaTx[]>();
  for (const t of chrono) {
    if ((t.kind !== 'business-in' && t.kind !== 'receive') || !t.paidIn) continue;
    const key = payeeKey(t.kind, t.counterparty);
    if (key) groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  let best: (Income & { dates: ISODate[] }) | undefined;
  for (const [key, list] of groups) {
    const byMonth = new Map<MonthKey, MpesaTx>();
    // The largest credit each month is the pay.
    for (const t of list) {
      const m = t.date.slice(0, 7);
      if (!byMonth.has(m) || byMonth.get(m)!.paidIn < t.paidIn) byMonth.set(m, t);
    }
    if (byMonth.size < 3) continue;
    const pays = [...byMonth.values()];
    const amount = median(pays.map((t) => t.paidIn));
    if (!best || amount > best.amount)
      best = { key, name: list[0].counterparty?.name ?? '', usualDay: median(pays.map((t) => Number(t.date.slice(8)))), amount, dates: pays.map((t) => t.date) };
  }
  return best;
}

/**
 * @param threshold "Running low" means an end-of-day M-PESA balance below this (default KES 500).
 * Money parked in M-Shwari or unit trusts is not in that balance.
 */
export function cashFlowRhythm(txs: MpesaTx[], threshold: Minor = 50000): Rhythm {
  const chrono = chronological(txs);
  const empty: Rhythm = {
    daily: [], threshold, daysBelow: 0, paydays: [], cycles: [], daysToLow: 0, fulizaBeforePayday: { draws: 0, of: 0 },
    byWeekday: Array.from({ length: 7 }, () => ({ moneyOut: 0, count: 0 })),
    byTime: BANDS.map((b) => ({ ...b, moneyOut: 0, count: 0 })),
  };
  if (!chrono.length) return empty;

  const endOfDay = new Map(chrono.map((t) => [t.date, t.balance]));
  const daily: Rhythm['daily'] = [];
  let balance = chrono[0].balance;
  for (let d = chrono[0].date; d <= chrono[chrono.length - 1].date; d = addDays(d, 1)) {
    balance = endOfDay.get(d) ?? balance;
    daily.push({ date: d, balance });
  }
  const lowest = daily.reduce((a, b) => (b.balance < a.balance ? b : a));

  const found = findIncome(chrono);
  const paydays = found?.dates ?? [];
  const cycles: PayCycle[] = [];
  for (let i = 0; i + 1 < paydays.length; i++) {
    const days = daily.filter((d) => d.date >= paydays[i] && d.date < paydays[i + 1]);
    const low = days.filter((d) => d.balance < threshold);
    cycles.push({ payday: paydays[i], until: paydays[i + 1], lowFrom: low[0]?.date, daysLow: low.length });
  }
  const draws = chrono.filter((t) => t.kind === 'fuliza-draw');
  const beforePayday = draws.filter((t) => paydays.some((p) => t.date < p && daysBetween(t.date, p) <= 7)).length;

  const byWeekday = empty.byWeekday.map((x) => ({ ...x }));
  const byTime = empty.byTime.map((x) => ({ ...x }));
  for (const t of chrono) {
    const out = moneyOut(t);
    if (!out) continue;
    const w = byWeekday[(parseISODate(t.date).getDay() + 6) % 7];
    w.moneyOut += out;
    w.count++;
    const b = byTime[Math.min(3, Math.floor(Number(t.time.slice(0, 2)) / 6))];
    b.moneyOut += out;
    b.count++;
  }

  return {
    daily,
    lowest,
    threshold,
    daysBelow: daily.filter((d) => d.balance < threshold).length,
    income: found && { key: found.key, name: found.name, usualDay: found.usualDay, amount: found.amount },
    paydays,
    cycles,
    daysToLow: median(cycles.filter((c) => c.lowFrom).map((c) => daysBetween(c.payday, c.lowFrom!))),
    fulizaBeforePayday: { draws: beforePayday, of: draws.length },
    byWeekday,
    byTime,
  };
}
