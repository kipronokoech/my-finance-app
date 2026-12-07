/** Turns the raw statement table into typed transactions. Pure: no PDF, no I/O. */
import type { ISODate, Minor } from '../types';
import type { LayoutProblem, RawRow, StatementLayout } from './layout';

export interface StatementTx {
  receipt: string;
  date: ISODate;
  /** Local time of completion, HH:mm:ss. */
  time: string;
  /** Details as printed, wrapped lines joined with spaces. */
  details: string;
  status: string;
  /** Money in, minor units, 0 when blank. */
  paidIn: Minor;
  /** Money out as a positive amount (the statement prints it negative), 0 when blank. */
  withdrawn: Minor;
  balance: Minor;
  /** Page it was printed on, for pointing the user at a problem. */
  page: number;
}

export interface SummaryLine {
  label: string;
  paidIn: Minor;
  paidOut: Minor;
}

export interface ParsedRows {
  period?: { from: ISODate; to: ISODate };
  /** In the statement's order: newest first. */
  transactions: StatementTx[];
  /** The statement's SUMMARY table; the TOTAL line is `total`. */
  summary: SummaryLine[];
  total?: SummaryLine;
  problems: LayoutProblem[];
}

/** "1,234.50" -> 123450, "-99.00" -> -9900, "" -> 0. Null for anything else. Exact: no floating point. */
export function parseStatementAmount(s: string): Minor | null {
  const t = s.trim();
  if (!t) return 0;
  const m = t.match(/^(-)?(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})$/);
  if (!m) return null;
  const minor = Number(m[2].replace(/,/g, '')) * 100 + Number(m[3]);
  if (!Number.isSafeInteger(minor)) return null;
  return m[1] ? -minor : minor;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "07 Jun 2026" -> "2026-06-07". */
export function parseStatementDate(s: string): ISODate | null {
  const m = s.trim().match(/^(\d{1,2}) ([A-Za-z]{3})[A-Za-z]* (\d{4})$/);
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) + 1 : 0;
  if (!m || !month || Number(m[1]) > 31) return null;
  return `${m[3]}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

function parsePeriod(raw?: string): ParsedRows['period'] {
  const parts = raw?.split(/\s+-\s+/);
  const from = parts?.length === 2 ? parseStatementDate(parts[0]) : null;
  const to = parts?.length === 2 ? parseStatementDate(parts[1]) : null;
  return from && to ? { from, to } : undefined;
}

function toTx(row: RawRow, problems: LayoutProblem[]): StatementTx | null {
  const paidIn = parseStatementAmount(row.paidIn);
  const withdrawn = parseStatementAmount(row.withdrawn);
  const balance = row.balance ? parseStatementAmount(row.balance) : null;
  const where = { page: row.page, text: `${row.receipt} ${row.time} ${row.details}` };
  if (paidIn === null || withdrawn === null || balance === null) {
    problems.push({ ...where, message: 'Amount not understood' });
    return null;
  }
  if (paidIn < 0) problems.push({ ...where, message: 'Negative amount in Paid In' });
  if ((paidIn === 0) === (withdrawn === 0)) problems.push({ ...where, message: 'Expected exactly one of Paid In and Withdrawn' });
  return {
    receipt: row.receipt,
    date: row.time.slice(0, 10),
    time: row.time.slice(11),
    details: row.details,
    status: row.status,
    paidIn: Math.abs(paidIn),
    withdrawn: Math.abs(withdrawn),
    balance,
    page: row.page,
  };
}

export function parseRows(layout: StatementLayout): ParsedRows {
  const problems = [...layout.problems];
  const transactions = layout.rows.map((r) => toTx(r, problems)).filter((t): t is StatementTx => t !== null);
  const summary: SummaryLine[] = [];
  let total: SummaryLine | undefined;
  for (const s of layout.summary) {
    const paidIn = parseStatementAmount(s.paidIn);
    const paidOut = parseStatementAmount(s.paidOut);
    if (paidIn === null || paidOut === null) {
      problems.push({ page: 1, message: 'Summary amount not understood', text: s.label });
      continue;
    }
    const line = { label: s.label, paidIn: Math.abs(paidIn), paidOut: Math.abs(paidOut) };
    if (line.label.toUpperCase() === 'TOTAL') total = line;
    else summary.push(line);
  }
  const period = parsePeriod(layout.period);
  if (layout.period && !period) problems.push({ page: 1, message: 'Statement period not understood', text: layout.period });
  return { period, transactions, summary, total, problems };
}
