/**
 * Safaricom M-PESA statement (PDF) parser. Runs entirely on the device:
 * PDF text -> table rows -> typed lines -> kinds, checked against the
 * running balance and the statement's own SUMMARY totals.
 */
import { describe, type MpesaTx } from './classify';
import type { LayoutProblem } from './layout';
import { readLayout } from './layout';
import { parseRows, type ParsedRows } from './parse';
import { readPdfText, type PdfJs, type TextItem } from './pdf';
import { orderByBalance, reconcile, type Reconciliation } from './reconcile';

export interface Statement extends Omit<ParsedRows, 'transactions'> {
  /** Newest first, in the order the running balance follows. */
  transactions: MpesaTx[];
  reconciliation: Reconciliation;
  /** Same-second groups put back into balance order. */
  reordered: number;
  problems: LayoutProblem[];
}

/** Parses already-extracted PDF text. Pure, so tests can feed synthetic layouts. */
export function parseStatementText(items: TextItem[]): Statement {
  const parsed = parseRows(readLayout(items));
  const { transactions, reordered } = orderByBalance(parsed.transactions);
  return {
    ...parsed,
    transactions: transactions.map(describe),
    reconciliation: reconcile(transactions, parsed.total),
    reordered,
  };
}

/** Reads and parses a statement PDF. Throws PdfReadError for a missing or wrong password. */
export async function parseStatement(data: Uint8Array, password = '', pdfjs?: PdfJs): Promise<Statement> {
  return parseStatementText(await readPdfText(data, password, pdfjs));
}

export { PdfReadError, type PdfErrorReason, type TextItem } from './pdf';
export { lineKey, mergeStatements } from './dedupe';
export { classify, counterparty, KIND_LABEL, payeeKey, type Counterparty, type MpesaKind, type MpesaTx } from './classify';
export {
  cashFlowRhythm,
  feeSummary,
  fulizaSummary,
  monthlyFlows,
  moneyIn,
  moneyOut,
  recurringPayments,
  type FeeSummary,
  type FulizaSpell,
  type FulizaSummary,
  type MonthFlow,
  type PayCycle,
  type RecurringPayment,
  type Rhythm,
} from './insights';
export { summarise, type KindTotal, type PayeeTotal, type StatementSummary } from './summary';
export type { StatementTx, SummaryLine } from './parse';
export type { Reconciliation } from './reconcile';
export { balanceBefore, buildTransactions, planImport, PLACE_LABEL, type BuildOptions, type ImportLine, type Place, type PlanOptions } from './toWallet';
