/** Merges overlapping statements without counting a line twice. Pure. */
import type { StatementTx } from './parse';
import { orderByBalance } from './reconcile';

/**
 * Identity of a statement line. The receipt number alone is not enough: a
 * transfer's charge, and the Fuliza draw that paid for it, share its receipt.
 * The balance after the line tells them apart and is the same in every
 * statement that includes it.
 */
export const lineKey = (t: StatementTx) => `${t.receipt}|${t.date} ${t.time}|${t.paidIn}|${t.withdrawn}|${t.balance}`;

const stamp = (t: StatementTx) => `${t.date} ${t.time}`;

/** Lines from several statements, newest first, each once; `duplicates` counts the repeats dropped. */
export function mergeStatements<T extends StatementTx>(statements: T[][]): { transactions: T[]; duplicates: number } {
  const seen = new Set<string>();
  const unique: T[] = [];
  let duplicates = 0;
  for (const t of statements.flat()) {
    const key = lineKey(t);
    if (seen.has(key)) duplicates++;
    else {
      seen.add(key);
      unique.push(t);
    }
  }
  // Stable sort keeps each statement's own order within a second; then fix any same-second order across statements.
  unique.sort((a, b) => (stamp(a) < stamp(b) ? 1 : stamp(a) > stamp(b) ? -1 : 0));
  return { transactions: orderByBalance(unique).transactions as T[], duplicates };
}
