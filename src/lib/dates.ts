import type { Frequency, ISODate, MonthKey } from './types';

// All dates are handled as local calendar dates. We never call
// `new Date('YYYY-MM-DD')`, because that parses as UTC midnight and shifts the
// day for anyone west of Greenwich.

const pad = (n: number) => String(n).padStart(2, '0');

export function toISODate(d: Date): ISODate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseISODate(iso: ISODate): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export const todayISO = (): ISODate => toISODate(new Date());

export const monthOf = (iso: ISODate): MonthKey => iso.slice(0, 7);

export const currentMonth = (): MonthKey => monthOf(todayISO());

export function daysInMonth(month: MonthKey): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

export function addMonths(month: MonthKey, n: number): MonthKey {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function addDays(iso: ISODate, n: number): ISODate {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

/** Inclusive list of months, oldest first, ending at `end`. */
export function lastMonths(end: MonthKey, count: number): MonthKey[] {
  return Array.from({ length: count }, (_, i) => addMonths(end, i - count + 1));
}

export function daysBetween(from: ISODate, to: ISODate): number {
  const ms = parseISODate(to).getTime() - parseISODate(from).getTime();
  return Math.round(ms / 86_400_000);
}

/** Next occurrence after `from`, keeping monthly/yearly items on their anchor day. */
export function advanceDate(from: ISODate, freq: Frequency, anchorDay: number): ISODate {
  if (freq === 'weekly') return addDays(from, 7);
  const months = freq === 'monthly' ? 1 : 12;
  const target = addMonths(monthOf(from), months);
  const day = Math.min(anchorDay, daysInMonth(target));
  return `${target}-${pad(day)}`;
}

const monthFmt = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const monthShortFmt = new Intl.DateTimeFormat(undefined, { month: 'short' });
const monthShortYearFmt = new Intl.DateTimeFormat(undefined, { month: 'short', year: '2-digit' });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const dayYearFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const shortDayFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

const monthDate = (m: MonthKey) => parseISODate(`${m}-01`);

export const formatMonth = (m: MonthKey) => monthFmt.format(monthDate(m));
export const formatMonthShort = (m: MonthKey) => monthShortFmt.format(monthDate(m));
export const formatMonthShortYear = (m: MonthKey) => monthShortYearFmt.format(monthDate(m));
export const formatDate = (iso: ISODate) => dayYearFmt.format(parseISODate(iso));
export const formatShortDate = (iso: ISODate) => shortDayFmt.format(parseISODate(iso));

/** "Today", "Yesterday", "Tomorrow" or "Mon, 12 Nov". */
export function formatRelativeDay(iso: ISODate, today: ISODate = todayISO()): string {
  const diff = daysBetween(today, iso);
  if (diff === 0) return 'Today';
  if (diff === -1) return 'Yesterday';
  if (diff === 1) return 'Tomorrow';
  return dayFmt.format(parseISODate(iso));
}

/** "in 3 days", "today", "2 days overdue". */
export function formatDue(iso: ISODate, today: ISODate = todayISO()): string {
  const diff = daysBetween(today, iso);
  if (diff === 0) return 'Due today';
  if (diff === 1) return 'Due tomorrow';
  if (diff > 1) return `In ${diff} days`;
  if (diff === -1) return '1 day overdue';
  return `${-diff} days overdue`;
}
