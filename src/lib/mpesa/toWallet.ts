/**
 * Turns parsed M-PESA lines into wallet transactions. Pure: the import screen
 * decides accounts, categories and which lines to leave out, this works out
 * the rest.
 *
 * Every line moves money in or out of the M-PESA account. Lines that move it
 * to or from another place you own (agent cash, M-Shwari, a unit trust,
 * Fuliza) become transfers with that place's account; the rest are expenses
 * and income. A Fuliza repayment is split: the part that pays back what was
 * borrowed is a transfer, anything above it is Fuliza's cost, an expense.
 */
import type { ISODate, Minor, Transaction, TxType } from '../types';
import { KIND_LABEL, payeeKey, type MpesaKind, type MpesaTx } from './classify';
import { lineKey } from './dedupe';
import { chronological } from './insights';

export type Place = 'cash' | 'mshwari' | 'investment' | 'fuliza';

export const PLACE_LABEL: Record<Place, string> = {
  cash: 'Agent withdrawals and deposits',
  mshwari: 'M-Shwari',
  investment: 'Unit trust',
  fuliza: 'Fuliza',
};

const PLACES: Partial<Record<MpesaKind, { place: Place; out: boolean }>> = {
  withdrawal: { place: 'cash', out: true },
  deposit: { place: 'cash', out: false },
  'mshwari-deposit': { place: 'mshwari', out: true },
  'mshwari-withdraw': { place: 'mshwari', out: false },
  'investment-buy': { place: 'investment', out: true },
  'investment-sell': { place: 'investment', out: false },
  'fuliza-draw': { place: 'fuliza', out: false },
  'fuliza-repay': { place: 'fuliza', out: true },
};

const EXPENSE_KINDS: MpesaKind[] = ['send', 'paybill', 'till', 'pochi', 'airtime', 'charge'];
const INCOME_KINDS: MpesaKind[] = ['receive', 'business-in'];

export interface ImportLine {
  /** The statement line's identity (`lineKey`), stored on the transaction as `importKey`. */
  key: string;
  tx: MpesaTx;
  /** Transfer to or from another place you own, out of M-PESA when `out`. */
  place?: Place;
  out?: boolean;
  type: TxType;
  /** What the main transaction moves: for a Fuliza repayment, the part that pays back what was borrowed. */
  amount: Minor;
  /** A Fuliza repayment's cost: the part above what was owed, recorded as an expense. */
  cost: Minor;
  /** Expense and income lines are categorised by group: one payee (or kind, without one) and one direction. */
  group?: string;
  groupName?: string;
  /** Built-in category guess. */
  category?: string;
  note: string;
  /** Already in the wallet. */
  duplicate: boolean;
}

export interface PlanOptions {
  /** `importKey`s already in the wallet. */
  existingKeys: ReadonlySet<string>;
  /** Category ids that exist, so guesses never point at a deleted category. */
  categories: ReadonlySet<string>;
  /** What was owed to Fuliza before the statement's first line. */
  fulizaOwed: Minor;
  /** `payeeKey` of the regular income, categorised as salary. */
  incomeKey?: string;
}

function note(t: MpesaTx): string {
  const p = t.counterparty;
  switch (t.kind) {
    case 'airtime':
      return p?.name ? `Airtime for ${p.name}` : 'Airtime';
    case 'mshwari-deposit':
      return 'To M-Shwari';
    case 'mshwari-withdraw':
      return 'From M-Shwari';
    case 'fuliza-draw':
      return 'Fuliza borrowed';
    case 'fuliza-repay':
      return 'Fuliza repaid';
    case 'charge':
    case 'reversal':
    case 'other':
      return t.details;
  }
  const name = p?.name || p?.number;
  if (!name) return t.details;
  return p?.account ? `${name} · ${p.account}` : name;
}

function guess(t: MpesaTx, o: PlanOptions): string | undefined {
  const has = (id: string) => (o.categories.has(id) ? id : undefined);
  if (t.kind === 'airtime') return has('internet:airtime') ?? has('internet');
  if (t.kind === 'charge') return has('fees');
  if (t.kind === 'business-in' && o.incomeKey && payeeKey(t.kind, t.counterparty) === o.incomeKey) return has('salary');
  return undefined;
}

/** Statement lines, oldest first, as they would be imported. */
export function planImport(txs: MpesaTx[], o: PlanOptions): ImportLine[] {
  let owed = Math.max(0, o.fulizaOwed);
  return chronological(txs).map((t) => {
    const key = lineKey(t);
    const duplicate = o.existingKeys.has(key) || o.existingKeys.has(`${key}#cost`);
    const base = { key, tx: t, cost: 0, note: note(t), duplicate };
    const moved = PLACES[t.kind];
    if (moved) {
      if (t.kind === 'fuliza-draw') {
        owed += t.paidIn;
        return { ...base, ...moved, type: 'transfer', amount: t.paidIn };
      }
      if (t.kind === 'fuliza-repay') {
        const amount = Math.min(t.withdrawn, owed);
        owed -= amount;
        return { ...base, ...moved, type: 'transfer', amount, cost: t.withdrawn - amount };
      }
      return { ...base, ...moved, type: 'transfer', amount: t.paidIn || t.withdrawn };
    }
    const type: TxType = EXPENSE_KINDS.includes(t.kind) ? 'expense' : INCOME_KINDS.includes(t.kind) ? 'income' : t.paidIn ? 'income' : 'expense';
    const payee = payeeKey(t.kind, t.counterparty);
    return {
      ...base,
      type,
      amount: t.paidIn || t.withdrawn,
      group: `${type}|${payee ?? `kind:${t.kind}`}`,
      groupName: payee ? t.counterparty?.name || t.counterparty?.number || KIND_LABEL[t.kind] : KIND_LABEL[t.kind],
      category: guess(t, o),
    };
  });
}

/** M-PESA balance before the oldest line, for a new M-PESA account's opening balance. */
export function balanceBefore(txs: MpesaTx[]): Minor {
  const [first] = chronological(txs);
  return first ? first.balance - first.paidIn + first.withdrawn : 0;
}

export interface BuildOptions {
  /** Account ids: `mpesa`, and one for each place the included lines use. */
  accounts: { mpesa: string } & Partial<Record<Place, string>>;
  /** Category for an expense or income line (the import screen's choice). */
  category: (line: ImportLine) => string | undefined;
  /** Category for Fuliza's cost. */
  costCategory?: string;
  /** Base-currency rate of KES, when the base currency is not KES. */
  rate?: number;
  /** Creation time of the first transaction; later lines count up from it so same-day order follows the statement. */
  now: number;
  newId: () => string;
}

/** Wallet transactions for the given lines (leave out duplicates and excluded lines before calling). */
export function buildTransactions(lines: ImportLine[], o: BuildOptions): Transaction[] {
  const out: Transaction[] = [];
  const add = (date: ISODate, patch: Omit<Transaction, 'id' | 'date' | 'createdAt' | 'rate'>) =>
    out.push({ id: o.newId(), date, ...patch, ...(o.rate === undefined ? {} : { rate: o.rate }), createdAt: o.now + out.length });
  for (const l of lines) {
    const date = l.tx.date;
    if (l.place) {
      const other = o.accounts[l.place];
      if (!other) throw new Error(`Choose an account for ${PLACE_LABEL[l.place]}.`);
      if (l.amount > 0) {
        add(date, {
          type: 'transfer',
          amount: l.amount,
          accountId: l.out ? o.accounts.mpesa : other,
          toAccountId: l.out ? other : o.accounts.mpesa,
          note: l.note,
          importKey: l.key,
        });
      }
      if (l.cost > 0) {
        add(date, {
          type: 'expense',
          amount: l.cost,
          accountId: o.accounts.mpesa,
          categoryId: o.costCategory,
          note: 'Fuliza charges',
          importKey: `${l.key}#cost`,
        });
      }
    } else {
      add(date, { type: l.type, amount: l.amount, accountId: o.accounts.mpesa, categoryId: o.category(l), note: l.note, importKey: l.key });
    }
  }
  return out;
}
