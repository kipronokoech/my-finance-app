/** Checks a parsed statement against itself: the running balance and the SUMMARY totals. Pure. */
import type { Minor } from '../types';
import type { StatementTx, SummaryLine } from './parse';

export interface BalanceBreak {
  /** Index in the statement's order (newest first) of the row whose balance does not follow. */
  index: number;
  receipt: string;
  expected: Minor;
  actual: Minor;
}

export interface Reconciliation {
  /** Rows whose balance is not the older row's balance plus Paid In minus Withdrawn. */
  breaks: BalanceBreak[];
  /** Rows printed out of time order (the statement lists newest first). */
  outOfOrder: number;
  /** Rows whose status is not "Completed". */
  notCompleted: number;
  paidIn: Minor;
  paidOut: Minor;
  /** Whether the rows add up to the SUMMARY's TOTAL line; undefined when there is none. */
  matchesSummary?: boolean;
}

const stamp = (t: StatementTx) => `${t.date} ${t.time}`;

/** Whether rows (oldest first) each follow from the one before, starting from `start`. */
function chains(rows: StatementTx[], start: Minor | null): boolean {
  let prev = start;
  for (const t of rows) {
    if (prev !== null && prev + t.paidIn - t.withdrawn !== t.balance) return false;
    prev = t.balance;
  }
  return true;
}

/** Order (oldest first) of a group's rows that chains from `start`, or null. Depth-first, pruned at each step. */
function chain(rows: StatementTx[], start: Minor | null): StatementTx[] | null {
  if (!rows.length) return [];
  for (let i = 0; i < rows.length; i++) {
    const t = rows[i];
    if (start !== null && start + t.paidIn - t.withdrawn !== t.balance) continue;
    const rest = chain([...rows.slice(0, i), ...rows.slice(i + 1)], t.balance);
    if (rest) return [t, ...rest];
  }
  return null;
}

/**
 * Statements print rows completed in the same second in no reliable order (a
 * charge can come before its transfer, a Fuliza draw after the payment it
 * paid for). Reorders each same-second group, when possible, so the running
 * balance follows. Returns the rows newest first and how many groups moved.
 */
export function orderByBalance(txs: StatementTx[]): { transactions: StatementTx[]; reordered: number } {
  const oldestFirst = [...txs].reverse();
  const out: StatementTx[] = [];
  let reordered = 0;
  for (let i = 0; i < oldestFirst.length; ) {
    let j = i + 1;
    while (j < oldestFirst.length && stamp(oldestFirst[j]) === stamp(oldestFirst[i])) j++;
    const group = oldestFirst.slice(i, j);
    const prev = out.length ? out[out.length - 1].balance : null;
    // Keep the printed order when it already chains. Large groups are rare;
    // the cap keeps a malformed statement from stalling the search.
    const found = group.length > 1 && group.length <= 8 && !chains(group, prev) ? chain(group, prev) : null;
    if (found) reordered++;
    out.push(...(found ?? group));
    i = j;
  }
  return { transactions: out.reverse(), reordered };
}

export function reconcile(txs: StatementTx[], total?: SummaryLine): Reconciliation {
  const breaks: BalanceBreak[] = [];
  let outOfOrder = 0;
  for (let i = 0; i + 1 < txs.length; i++) {
    const t = txs[i];
    const older = txs[i + 1];
    const expected = older.balance + t.paidIn - t.withdrawn;
    if (expected !== t.balance) breaks.push({ index: i, receipt: t.receipt, expected, actual: t.balance });
    if (stamp(older) > stamp(t)) outOfOrder++;
  }
  const paidIn = txs.reduce((s, t) => s + t.paidIn, 0);
  const paidOut = txs.reduce((s, t) => s + t.withdrawn, 0);
  return {
    breaks,
    outOfOrder,
    notCompleted: txs.filter((t) => t.status.toLowerCase() !== 'completed').length,
    paidIn,
    paidOut,
    matchesSummary: total ? total.paidIn === paidIn && total.paidOut === paidOut : undefined,
  };
}
