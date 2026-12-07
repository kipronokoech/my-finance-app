/**
 * Rebuilds the tables of a Safaricom M-PESA statement from positioned text.
 *
 * Layout (2026 statements): page 1 has the customer block, a SUMMARY table and
 * the start of the DETAILED STATEMENT; every page repeats the column header
 * (Receipt No. | Completion Time | Details | Transaction Status | Paid In |
 * Withdrawn | Balance) and ends with a disclaimer and verification-code footer.
 * A row starts on the line with its receipt number; long details wrap onto the
 * following lines, sometimes onto the next page. Amounts are right-aligned.
 *
 * The customer block (name, phone, email) is never read: only the period.
 */
import type { TextItem } from './pdf';

export interface RawRow {
  page: number;
  receipt: string;
  time: string;
  details: string;
  status: string;
  paidIn: string;
  withdrawn: string;
  balance: string;
}

export interface RawSummaryLine {
  label: string;
  paidIn: string;
  paidOut: string;
}

export interface LayoutProblem {
  page: number;
  message: string;
  /** The statement's own text, for showing the user. Mask it before logging. */
  text: string;
}

export interface StatementLayout {
  /** Raw "Statement Period" value, e.g. "07 Jun 2026 - 07 Dec 2026". */
  period?: string;
  summary: RawSummaryLine[];
  rows: RawRow[];
  problems: LayoutProblem[];
}

type Line = TextItem[];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, '').trim();
const right = (it: TextItem) => it.x + it.width;
const text = (items: TextItem[]) => items.map((i) => i.str.trim()).join(' ').replace(/\s+/g, ' ').trim();

export const RECEIPT_RE = /^[A-Z0-9]{10}$/;
export const TIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
export const AMOUNT_RE = /^-?[\d,]+\.\d{2}$/;

/** Items of each page grouped into lines (top to bottom, left to right). */
export function toLines(items: TextItem[], tolerance = 1.5): Line[] {
  const sorted = [...items].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
  const lines: Line[] = [];
  let line: Line = [];
  for (const it of sorted) {
    const first = line[0];
    if (first && (first.page !== it.page || Math.abs(it.y - first.y) > tolerance)) {
      lines.push(line);
      line = [];
    }
    line.push(it);
  }
  if (line.length) lines.push(line);
  return lines.map((l) => l.sort((a, b) => a.x - b.x));
}

interface Columns {
  /** Details text starts at or right of this x... */
  detailsFrom: number;
  /** ...and left of this x, where the status column starts. */
  statusFrom: number;
  /** Amounts start right of this x. */
  amountsFrom: number;
  /** An amount whose right edge is left of this is Paid In, else left of the next is Withdrawn, else Balance. */
  paidInEnd: number;
  withdrawnEnd: number;
}

const HEADER_CELLS = ['receipt no', 'completion time', 'details', 'transaction status', 'paid in', 'withdrawn', 'balance'];

function columnsFrom(line: Line): Columns | null {
  const find = (label: string) => line.find((i) => norm(i.str) === label);
  const cells = HEADER_CELLS.map(find);
  if (cells.some((c) => !c)) return null;
  const [, time, , status, paidIn, withdrawn, balance] = cells as TextItem[];
  return {
    detailsFrom: right(time) - 2,
    statusFrom: status.x - 4,
    amountsFrom: right(status),
    paidInEnd: (right(paidIn) + right(withdrawn)) / 2,
    withdrawnEnd: (right(withdrawn) + right(balance)) / 2,
  };
}

/** Joins a wrapped line; a word broken at its hyphen ("MALI-" + "FUND") is joined without a space. */
export const joinWrapped = (a: string, b: string) => (/\p{L}-$/u.test(a) ? a + b : `${a} ${b}`).trim();

const isFooter = (line: Line) => {
  const first = norm(line[0].str);
  return first.startsWith('disclaimer') || first.startsWith('statement verification code') || text(line).includes('Terms and');
};

function readSummary(lines: Line[], problems: LayoutProblem[]): RawSummaryLine[] {
  const start = lines.findIndex((l) => l.length === 1 && norm(l[0].str) === 'summary');
  if (start < 0) return [];
  const header = lines[start + 1];
  const paidInHead = header?.find((i) => norm(i.str) === 'paid in');
  const paidOutHead = header?.find((i) => norm(i.str) === 'paid out');
  if (!paidInHead || !paidOutHead) return [];
  const split = (right(paidInHead) + right(paidOutHead)) / 2;
  const out: RawSummaryLine[] = [];
  for (const line of lines.slice(start + 2)) {
    if (line[0].page !== header[0].page || norm(text(line)).startsWith('detailed statement')) break;
    const amounts = line.filter((i) => AMOUNT_RE.test(i.str.trim()));
    const label = text(line.filter((i) => !amounts.includes(i))).replace(/:$/, '');
    if (!label || amounts.length !== 2) {
      problems.push({ page: line[0].page, message: 'Summary line not understood', text: text(line) });
      continue;
    }
    out.push({
      label,
      paidIn: amounts.find((a) => right(a) < split)?.str.trim() ?? '',
      paidOut: amounts.find((a) => right(a) >= split)?.str.trim() ?? '',
    });
  }
  return out;
}

export function readLayout(items: TextItem[]): StatementLayout {
  const lines = toLines(items);
  const problems: LayoutProblem[] = [];
  const periodLine = lines.find((l) => l.some((i) => norm(i.str) === 'statement period'));
  const period = periodLine ? text(periodLine.filter((i) => norm(i.str) !== 'statement period')) : undefined;
  const summary = readSummary(lines, problems);

  const rows: RawRow[] = [];
  let cols: Columns | null = null;
  let page = 0;
  let inTable = false;
  for (const line of lines) {
    if (line[0].page !== page) {
      page = line[0].page;
      inTable = false;
    }
    const header = columnsFrom(line);
    if (header) {
      cols = header;
      inTable = true;
      continue;
    }
    if (!inTable || !cols) {
      // Never drop a transaction quietly, e.g. one printed below a page footer.
      if (line.some((i) => TIME_RE.test(i.str.trim())) && line.some((i) => RECEIPT_RE.test(i.str.trim())))
        problems.push({ page, message: 'Transaction outside the table', text: text(line) });
      continue;
    }
    if (isFooter(line)) {
      inTable = false;
      continue;
    }
    const c = cols;
    const time = line.find((i) => TIME_RE.test(i.str.trim()) && i.x < c.detailsFrom);
    const receipt = time && line.find((i) => RECEIPT_RE.test(i.str.trim()) && i.x < time.x);
    const status = line.filter((i) => i.x >= c.statusFrom && i.x < c.amountsFrom && !AMOUNT_RE.test(i.str.trim()));
    const amounts = line.filter((i) => right(i) > c.amountsFrom && AMOUNT_RE.test(i.str.trim()));
    const details = line.filter((i) => i.x >= c.detailsFrom && i.x < c.statusFrom);
    const used = new Set([time, receipt, ...status, ...amounts, ...details]);
    const leftover = line.filter((i) => !used.has(i));

    if (time && receipt) {
      const cell = (from: number, to: number) => amounts.find((a) => right(a) > from && right(a) <= to)?.str.trim() ?? '';
      rows.push({
        page,
        receipt: receipt.str.trim(),
        time: time.str.trim(),
        details: text(details),
        status: text(status),
        paidIn: cell(-Infinity, c.paidInEnd),
        withdrawn: cell(c.paidInEnd, c.withdrawnEnd),
        balance: cell(c.withdrawnEnd, Infinity),
      });
      if (leftover.length || amounts.length > 2 || amounts.length < 1)
        problems.push({ page, message: 'Row has unexpected cells', text: text(line) });
    } else if (details.length && !leftover.length && !status.length && !amounts.length && rows.length) {
      // A wrapped details line, possibly continuing the last row of the previous page.
      const last = rows[rows.length - 1];
      last.details = joinWrapped(last.details, text(details));
    } else {
      problems.push({ page, message: 'Line not understood', text: text(line) });
    }
  }
  if (!cols) problems.push({ page: 1, message: 'No transaction table found', text: '' });
  return { period, summary, rows, problems };
}
