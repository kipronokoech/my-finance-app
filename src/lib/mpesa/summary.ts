/** Totals over parsed M-PESA lines: by kind, fees, Fuliza and who the money went to. Pure. */
import type { Minor } from '../types';
import { payeeKey, type MpesaKind, type MpesaTx } from './classify';

export interface KindTotal {
  kind: MpesaKind;
  count: number;
  paidIn: Minor;
  withdrawn: Minor;
}

export interface PayeeTotal {
  key: string;
  name: string;
  number?: string;
  count: number;
  withdrawn: Minor;
}

export interface StatementSummary {
  paidIn: Minor;
  withdrawn: Minor;
  /** Transaction charges, printed as their own lines. */
  fees: Minor;
  fuliza: {
    drawn: Minor;
    repaid: Minor;
    /** Payments made with Fuliza money. */
    payments: number;
  };
  /** Sorted by money moved, largest first. */
  byKind: KindTotal[];
  /** Where money went (people, paybills, tills, agents), largest first. */
  topPayees: PayeeTotal[];
}

/** Kinds that pay someone, for the "where it went" list. */
const PAYMENTS: MpesaKind[] = ['send', 'paybill', 'till', 'pochi', 'withdrawal'];

export function summarise(txs: MpesaTx[], payees = 10): StatementSummary {
  const kinds = new Map<MpesaKind, KindTotal>();
  const people = new Map<string, PayeeTotal>();
  let paidIn = 0;
  let withdrawn = 0;
  for (const t of txs) {
    paidIn += t.paidIn;
    withdrawn += t.withdrawn;
    const k = kinds.get(t.kind) ?? { kind: t.kind, count: 0, paidIn: 0, withdrawn: 0 };
    k.count++;
    k.paidIn += t.paidIn;
    k.withdrawn += t.withdrawn;
    kinds.set(t.kind, k);

    const key = PAYMENTS.includes(t.kind) ? payeeKey(t.kind, t.counterparty) : undefined;
    if (key) {
      const p = people.get(key) ?? { key, name: t.counterparty?.name ?? '', number: t.counterparty?.number, count: 0, withdrawn: 0 };
      p.count++;
      p.withdrawn += t.withdrawn;
      people.set(key, p);
    }
  }
  const total = (kind: MpesaKind) => kinds.get(kind);
  return {
    paidIn,
    withdrawn,
    fees: total('charge')?.withdrawn ?? 0,
    fuliza: {
      drawn: total('fuliza-draw')?.paidIn ?? 0,
      repaid: total('fuliza-repay')?.withdrawn ?? 0,
      payments: txs.filter((t) => t.fuliza).length,
    },
    byKind: [...kinds.values()].sort((a, b) => b.paidIn + b.withdrawn - (a.paidIn + a.withdrawn)),
    topPayees: [...people.values()].sort((a, b) => b.withdrawn - a.withdrawn).slice(0, payees),
  };
}
