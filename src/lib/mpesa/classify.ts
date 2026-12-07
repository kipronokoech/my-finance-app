/**
 * What an M-PESA statement line is, read from Safaricom's own wording in the
 * Details column, and who it was with. Pure; the patterns come from real
 * 2026 statements (counts and wording only, no personal data).
 */
import type { StatementTx } from './parse';

export type MpesaKind =
  | 'send' // Customer Transfer to a person
  | 'receive' // Funds received from a person
  | 'paybill' // Pay Bill (Online) to a business number
  | 'till' // Merchant Payment (Buy Goods)
  | 'pochi' // Customer Payment / Send Money to a Small or Micro Business (Pochi la Biashara)
  | 'withdrawal' // cash out at an agent
  | 'deposit' // cash in at an agent
  | 'airtime' // airtime and bundles
  | 'business-in' // Business Payment from: banks, employers, refunds, loan payouts
  | 'mshwari-deposit'
  | 'mshwari-withdraw'
  | 'investment-buy' // Unit Trust purchase (money market fund through M-PESA)
  | 'investment-sell'
  | 'fuliza-draw' // OverDraft of Credit Party: Fuliza lends to cover a payment
  | 'fuliza-repay' // OD Loan Repayment to M-PESA Overdraw
  | 'charge' // transaction fees, printed as their own line
  | 'reversal'
  | 'other';

export const KIND_LABEL: Record<MpesaKind, string> = {
  send: 'Sent to people',
  receive: 'Received from people',
  paybill: 'Paybill',
  till: 'Till (Buy Goods)',
  pochi: 'Pochi la Biashara',
  withdrawal: 'Agent withdrawal',
  deposit: 'Agent deposit',
  airtime: 'Airtime and bundles',
  'business-in': 'From banks and businesses',
  'mshwari-deposit': 'To M-Shwari',
  'mshwari-withdraw': 'From M-Shwari',
  'investment-buy': 'Unit trust: in',
  'investment-sell': 'Unit trust: out',
  'fuliza-draw': 'Fuliza borrowed',
  'fuliza-repay': 'Fuliza repaid',
  charge: 'Fees',
  reversal: 'Reversals',
  other: 'Other',
};

export interface Counterparty {
  /** As printed, e.g. a person's or business's name. */
  name?: string;
  /** Paybill, till or agent number, or a person's partly hidden phone number. */
  number?: string;
  /** Paybill account reference. */
  account?: string;
}

const RULES: [RegExp, MpesaKind][] = [
  [/\bcharge$/i, 'charge'],
  [/^overdraft of credit party/i, 'fuliza-draw'],
  [/^od loan repayment/i, 'fuliza-repay'],
  [/revers/i, 'reversal'],
  [/^m-?shwari deposit/i, 'mshwari-deposit'],
  [/^m-?shwari withdraw/i, 'mshwari-withdraw'],
  [/^unit trust withdraw/i, 'investment-sell'],
  [/^unit trust\b/i, 'investment-buy'],
  [/^customer withdrawal at agent/i, 'withdrawal'],
  [/^deposit of funds at agent/i, 'deposit'],
  [/^(airtime purchase|customer bundle purchase|bundle purchase)/i, 'airtime'],
  [/^pay bill/i, 'paybill'],
  [/^merchant payment/i, 'till'],
  [/^customer (payment|send money) to .*business/i, 'pochi'],
  [/^customer transfer/i, 'send'],
  [/^funds received from business/i, 'business-in'],
  [/^funds received from/i, 'receive'],
  [/^(business payment from|transfer from bank|merchant customer payment from)/i, 'business-in'],
];

export function classify(details: string): MpesaKind {
  return RULES.find(([re]) => re.test(details.trim()))?.[1] ?? 'other';
}

/** Paid with Fuliza: the line itself says so ("... Fuliza M-Pesa ...", "... Fuliza to ..."). */
export const paidWithFuliza = (details: string) => /fuliza\s*m-?pesa|fuliza to\b/i.test(details);

const PHONE_RE = /^(\S*\d\S*\*+\S*|\+?\d{9,12})$/;

export function counterparty(details: string): Counterparty | undefined {
  const m = details.match(/\b(?:to|from|till)\s+(?:(?:business|bank)\s+)?(?:(\d{3,})\s+)?-\s*(.+)$/i);
  if (!m) return undefined;
  let rest = m[2].trim();
  let number = m[1];
  const [first, ...others] = rest.split(' ');
  if (!number && PHONE_RE.test(first)) {
    number = first;
    rest = others.join(' ');
  }
  let account: string | undefined;
  const acc = rest.match(/^(.*?)\s*\bAcc\.\s*(.*)$/);
  if (acc) [, rest, account] = acc;
  rest = rest.replace(/\s+via\s.*$/i, '').replace(/\s+by\s+\S.*$/i, '');
  const name = rest.replace(/[\s.,-]+$/, '').trim();
  return { ...(name && { name }), ...(number && { number }), ...(account?.trim() && { account: account.trim() }) };
}

/**
 * Groups lines by who they were with: business numbers for paybills, tills and
 * agents; names for people, whose phone numbers the statement partly hides.
 */
export function payeeKey(kind: MpesaKind, party?: Counterparty): string | undefined {
  if (!party) return undefined;
  if (['paybill', 'till', 'withdrawal', 'deposit', 'business-in', 'investment-buy', 'investment-sell'].includes(kind) && party.number)
    return `business:${party.number}`;
  return party.name ? `person:${party.name.toUpperCase()}` : undefined;
}

export interface MpesaTx extends StatementTx {
  kind: MpesaKind;
  fuliza: boolean;
  counterparty?: Counterparty;
}

export function describe(tx: StatementTx): MpesaTx {
  return { ...tx, kind: classify(tx.details), fuliza: paidWithFuliza(tx.details), counterparty: counterparty(tx.details) };
}
