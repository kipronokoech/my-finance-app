/**
 * Synthetic M-PESA statements laid out like the real 2026 PDF (A4, positions
 * measured from a real statement). Every name and number here is made up.
 */
import type { TextItem } from '../../src/lib/mpesa/pdf';

export interface Entry {
  /** Oldest first. Positive = paid in, negative = withdrawn, in shillings. */
  amount: number;
  details: string | string[];
  time: string;
  receipt?: string;
}

export interface Row {
  receipt: string;
  time: string;
  /** Details as wrapped on the page, one string per printed line; " | " splits a line into two pieces. */
  lines: string[];
  status: string;
  paidIn: string;
  withdrawn: string;
  balance: string;
  /** Move the rest of this row's lines onto the next page after this many. */
  breakAfterLine?: number;
}

export const fmt = (shillings: number) =>
  (shillings < 0 ? '-' : '') + Math.abs(shillings).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Wraps at about the width of the real Details column. */
export function wrap(details: string, width = 30): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of details.split(' ')) {
    if (line && (line + ' ' + word).length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  return [...lines, line];
}

let receiptSeq = 0;
export const receipt = () => `TK${(++receiptSeq).toString(36).toUpperCase().padStart(8, '0')}`;

/** Rows newest first with running balances, as a statement prints them. */
export function ledger(opening: number, entries: Entry[]): Row[] {
  let balance = opening;
  const rows = entries.map((e) => {
    balance = Math.round((balance + e.amount) * 100) / 100;
    return {
      receipt: e.receipt ?? receipt(),
      time: e.time,
      lines: Array.isArray(e.details) ? e.details : wrap(e.details),
      status: 'Completed',
      paidIn: e.amount > 0 ? fmt(e.amount) : '',
      withdrawn: e.amount < 0 ? fmt(e.amount) : '',
      balance: fmt(balance),
    };
  });
  return rows.reverse();
}

export interface StatementOptions {
  rows: Row[];
  period?: string;
  /** SUMMARY lines [label, paid in, paid out]; TOTAL is added from the rows unless given. */
  summary?: [string, string, string][];
  total?: [string, string];
  /** Rows per page after page 1 (page 1 holds fewer). */
  rowsPerPage?: number;
  /** Text width, for right-aligned amounts. Defaults to an estimate of the real font. */
  measure?: (s: string) => number;
}

const COL = { receipt: 38, time: 108, details: 178, status: 282, paidInEnd: 418, withdrawnEnd: 487, balanceEnd: 557 };

export function statementItems(opts: StatementOptions): TextItem[] {
  const measure = opts.measure ?? ((s: string) => s.length * 3.4);
  const items: TextItem[] = [];
  const put = (page: number, x: number, y: number, str: string) => items.push({ page, x, y, width: measure(str), str });
  const putRight = (page: number, end: number, y: number, str: string) => str && put(page, end - measure(str), y, str);
  let page = 1;

  const header = (y: number) => {
    put(page, 51, y, 'Receipt No.');
    put(page, 111, y, 'Completion Time');
    put(page, 216, y, 'Details');
    put(page, 282, y, 'Transaction Status');
    put(page, 373, y, 'Paid In');
    put(page, 436, y, 'Withdrawn');
    put(page, 510, y, 'Balance');
  };
  const footer = () => {
    put(page, 521, 44, `Page ${page} of NN`);
    put(page, 38, 730.5, 'Disclaimer: Any discrepancies in this statement should be reported within the period stated in the Data');
    put(page, 38, 741, 'for review and resolution.');
    put(page, 44, 760, 'Statement Verification Code');
    put(page, 231, 760, 'To verify the validity of this M-PESA statement dial *234#, select My account and choose the');
    put(page, 45, 783, 'QWERTY1Z');
    put(page, 56, 825.9, 'For self care dial *234# | Twitter: @Example | Email: care@example.com | Terms and');
    put(page, 269, 832.9, 'conditions apply');
  };

  // Page 1: customer block (synthetic), summary, start of the table.
  put(page, 227, 70, 'M-PESA STATEMENT');
  put(page, 38, 99.5, 'Customer Name:');
  put(page, 195, 99.5, 'JANE TESTER');
  put(page, 38, 116.5, 'Mobile Number:');
  put(page, 195, 116.5, '0700000001');
  put(page, 38, 133.5, 'Email Address:');
  put(page, 195, 133.5, 'jane.tester@example.com');
  put(page, 38, 150.5, 'Statement Period:');
  put(page, 195, 150.5, opts.period ?? '01 Nov 2026 - 30 Nov 2026');
  put(page, 38, 167.5, 'Request Date:');
  put(page, 195, 167.5, '01 Dec 2026');
  put(page, 270, 207.5, 'SUMMARY');
  put(page, 38, 221.5, 'TRANSACTION TYPE');
  put(page, 389, 221.5, 'PAID IN');
  put(page, 490, 221.5, 'PAID OUT');
  const toNumber = (s: string) => Number(s.replace(/,/g, '') || 0);
  const totalIn = opts.rows.reduce((s, r) => s + toNumber(r.paidIn), 0);
  const totalOut = opts.rows.reduce((s, r) => s - toNumber(r.withdrawn), 0);
  const summary = [...(opts.summary ?? [['OTHERS:', fmt(totalIn), fmt(totalOut)]]), ['TOTAL:', ...(opts.total ?? [fmt(totalIn), fmt(totalOut)])]];
  summary.forEach(([label, paidIn, paidOut], i) => {
    const y = 231.5 + i * 10;
    put(page, 38, y, label);
    putRight(page, 426, y, paidIn);
    putRight(page, 530, y, paidOut);
  });
  put(page, 235, 326, 'DETAILED STATEMENT');
  header(340);

  let y = 350;
  let onPage = 0;
  const firstPageRows = Math.max(1, (opts.rowsPerPage ?? 22) - 6);
  const newPage = () => {
    footer();
    page++;
    header(63);
    y = 73;
    onPage = 0;
  };
  for (const row of opts.rows) {
    const full = onPage >= (page === 1 ? firstPageRows : (opts.rowsPerPage ?? 22));
    // Like the real statement, a row (unless told to split) never runs into the footer at y 730.
    if (full || (row.breakAfterLine === undefined && y + 6 * (row.lines.length - 1) > 720)) newPage();
    put(page, COL.receipt, y, row.receipt);
    put(page, COL.time, y, row.time);
    put(page, COL.status, y, row.status);
    putRight(page, COL.paidInEnd, y, row.paidIn);
    putRight(page, COL.withdrawnEnd, y, row.withdrawn);
    putRight(page, COL.balanceEnd, y, row.balance);
    row.lines.forEach((line, i) => {
      if (row.breakAfterLine !== undefined && i === row.breakAfterLine) {
        newPage();
        y -= 6;
      }
      // "a | b" prints as two pieces on one line, as real statements sometimes do.
      let x = COL.details;
      for (const part of line.split(' | ')) {
        put(page, x, y + (i && 6), part);
        x += measure(part) + 3;
      }
      if (i) y += 6;
    });
    y += 10;
    onPage++;
  }
  footer();
  return items;
}
