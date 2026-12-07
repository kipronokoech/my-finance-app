import { describe, expect, it } from 'vitest';
import { accountBalances } from '../../src/lib/calc';
import { emptyState } from '../../src/lib/defaults';
import { balanceBefore, buildTransactions, parseStatementText, planImport, type ImportLine, type MpesaTx, type PlanOptions } from '../../src/lib/mpesa';
import { reducer } from '../../src/lib/reducer';
import { normaliseState } from '../../src/lib/validation';
import type { Account, AppState } from '../../src/lib/types';
import { ledger, receipt, statementItems, type Entry } from './fixtures';

const at = (day: number, h = 9) => `2026-11-${String(day).padStart(2, '0')} ${String(h).padStart(2, '0')}:00:00`;
const lines = (opening: number, entries: Entry[]): MpesaTx[] => {
  const s = parseStatementText(statementItems({ rows: ledger(opening, entries), period: '01 Nov 2026 - 30 Nov 2026' }));
  expect(s.problems).toEqual([]);
  expect(s.reconciliation.breaks).toEqual([]);
  return s.transactions;
};

const SALARY = 'Business Payment from 222111 - EXAMPLE EMPLOYER LTD via API. Transaction ID is AB12345678.';
const r1 = receipt();
const ENTRIES: Entry[] = [
  { time: at(1, 8), amount: 1000, details: 'Funds received from - 0722***111 MARY SAMPLE' },
  { time: at(1, 8), amount: -150, details: 'OD Loan Repayment to 232323 - M-PESA Overdraw' }, // owed from before the statement
  { time: at(2), amount: 20000, details: SALARY },
  { time: at(3), amount: -1500, details: 'Customer Transfer to - 0712***678 JOHN EXAMPLE', receipt: r1 },
  { time: at(3), amount: -13, details: 'Customer Transfer of Funds Charge', receipt: r1 },
  { time: at(4), amount: -5000, details: 'Pay Bill Online to 555555 - SAMPLE HOMES Acc. FLAT 4' },
  { time: at(5), amount: -100, details: 'Airtime Purchase' },
  { time: at(6), amount: -3000, details: 'M-Shwari Deposit' },
  { time: at(7), amount: -2000, details: 'Customer Withdrawal At Agent Till 654321 - SAMPLE AGENCIES' },
  { time: at(8), amount: -9000, details: 'Merchant Payment Online to 5123456 - CORNER SHOP LTD' },
  { time: at(9), amount: 500, details: 'OverDraft of Credit Party' },
  { time: at(9), amount: -700, details: 'Merchant Payment Fuliza M-Pesa Online to 5123456 - CORNER SHOP LTD' },
  { time: at(12), amount: -508, details: 'OD Loan Repayment to 232323 - M-PESA Overdraw' }, // 500 borrowed + 8 cost
];

const options = (patch: Partial<PlanOptions> = {}): PlanOptions => ({
  existingKeys: new Set(),
  categories: new Set(emptyState().categories.map((c) => c.id)),
  fulizaOwed: 15000,
  incomeKey: 'business:222111',
  ...patch,
});

describe('planning an import', () => {
  const txs = lines(300, ENTRIES);
  const plan = planImport(txs, options());
  const byNote = (n: string) => plan.filter((l) => l.note === n);

  it('makes expenses, income and transfers with notes, groups and guesses', () => {
    expect(plan.map((l) => [l.type, l.place ?? '', l.note, l.category ?? ''])).toEqual([
      ['income', '', 'MARY SAMPLE', ''],
      ['transfer', 'fuliza', 'Fuliza repaid', ''],
      ['income', '', 'EXAMPLE EMPLOYER LTD', 'salary'],
      ['expense', '', 'JOHN EXAMPLE', ''],
      ['expense', '', 'Customer Transfer of Funds Charge', 'fees'],
      ['expense', '', 'SAMPLE HOMES · FLAT 4', ''],
      ['expense', '', 'Airtime', 'internet:airtime'],
      ['transfer', 'mshwari', 'To M-Shwari', ''],
      ['transfer', 'cash', 'SAMPLE AGENCIES', ''],
      ['expense', '', 'CORNER SHOP LTD', ''],
      ['transfer', 'fuliza', 'Fuliza borrowed', ''],
      ['expense', '', 'CORNER SHOP LTD', ''],
      ['transfer', 'fuliza', 'Fuliza repaid', ''],
    ]);
    const shop = byNote('CORNER SHOP LTD');
    expect(new Set(shop.map((l) => l.group))).toEqual(new Set(['expense|business:5123456']));
    expect(plan.find((l) => l.tx.kind === 'charge')?.group).toBe('expense|kind:charge');
    expect(plan.filter((l) => l.place).every((l) => l.group === undefined)).toBe(true);
  });

  it('splits a Fuliza repayment into what was borrowed and its cost', () => {
    const [before, after] = byNote('Fuliza repaid');
    expect([before.amount, before.cost, before.out]).toEqual([15000, 0, true]);
    expect([after.amount, after.cost]).toEqual([50000, 800]);
    // Nothing known to be owed: the whole repayment is cost.
    const [unknown] = planImport(txs, options({ fulizaOwed: 0 })).filter((l) => l.note === 'Fuliza repaid');
    expect([unknown.amount, unknown.cost]).toEqual([0, 15000]);
  });

  it('marks lines already in the wallet, including a split repayment by its cost part', () => {
    const keys = new Set([plan[0].key, `${plan[12].key}#cost`]);
    expect(planImport(txs, options({ existingKeys: keys })).map((l) => l.duplicate).filter(Boolean)).toHaveLength(2);
  });

  it('never guesses a category that was deleted', () => {
    const p = planImport(txs, options({ categories: new Set(['fees', 'internet']) }));
    expect(p.find((l) => l.tx.kind === 'airtime')?.category).toBe('internet');
    expect(p.find((l) => l.tx.kind === 'business-in')?.category).toBeUndefined();
  });
});

describe('adding an import to the wallet', () => {
  const txs = lines(300, ENTRIES);
  const account = (id: string, type: Account['type'], openingBalance = 0): Account => ({
    id, name: id, type, currency: 'KES', openingBalance, color: 0, archived: false, createdAt: 1,
  });
  const start = (): AppState => {
    const s = emptyState();
    s.settings.baseCurrency = 'KES';
    return s;
  };
  let n = 0;
  const build = (plan: ImportLine[], category = (l: ImportLine) => l.category) =>
    buildTransactions(plan.filter((l) => !l.duplicate), {
      accounts: { mpesa: 'mpesa', cash: 'cash', mshwari: 'mshwari', fuliza: 'fuliza' },
      category,
      costCategory: 'fees',
      now: 1000,
      newId: () => `t${++n}`,
    });

  it('ends on the statement balance and can be undone, accounts and all', () => {
    const accounts = [account('mpesa', 'mobile', balanceBefore(txs)), account('cash', 'cash'), account('mshwari', 'savings'), account('fuliza', 'loan', -15000)];
    const transactions = build(planImport(txs, options()));
    expect(transactions).toHaveLength(14); // 13 lines, one repayment split in two
    const before = start();
    const s = normaliseState(reducer(before, { type: 'import/add', accounts, transactions }));
    const balances = accountBalances(s);
    expect(balances.get('mpesa')).toBe(txs[0].balance);
    expect(balances.get('fuliza')).toBe(0);
    expect(balances.get('mshwari')).toBe(300000);
    expect(balances.get('cash')).toBe(200000);
    expect(s.transactions.filter((t) => t.categoryId === 'fees').map((t) => t.amount)).toEqual([1300, 800]);
    // Same-day lines keep the statement's order.
    expect(s.transactions.map((t) => t.createdAt)).toEqual(transactions.map((_, i) => 1000 + i));

    const again = planImport(txs, options({ existingKeys: new Set(s.transactions.map((t) => t.importKey!)) }));
    expect(again.every((l) => l.duplicate)).toBe(true);
    expect(() => reducer(s, { type: 'import/add', accounts: [], transactions })).toThrow('already added');

    const undone = reducer(s, { type: 'import/remove', transactionIds: transactions.map((t) => t.id), accountIds: accounts.map((a) => a.id) });
    expect(undone).toEqual(before);
  });

  it('keeps an account on undo when something else uses it', () => {
    const accounts = [account('mpesa', 'mobile', balanceBefore(txs)), account('cash', 'cash'), account('mshwari', 'savings'), account('fuliza', 'loan')];
    const transactions = build(planImport(txs, options()), (l) => (l.group === 'expense|business:5123456' ? 'groceries' : l.category));
    expect(transactions.filter((t) => t.categoryId === 'groceries')).toHaveLength(2);
    let s = reducer(start(), { type: 'import/add', accounts, transactions });
    s = reducer(s, { type: 'tx/upsert', tx: { id: 'own', type: 'expense', amount: 100, date: '2026-12-01', accountId: 'cash', note: '', createdAt: 1 } });
    s = reducer(s, { type: 'import/remove', transactionIds: transactions.map((t) => t.id), accountIds: accounts.map((a) => a.id) });
    expect(s.accounts.map((a) => a.id)).toEqual(['cash']);
    expect(s.transactions.map((t) => t.id)).toEqual(['own']);
  });

  it('stores the KES rate on every transaction when the main currency is another', () => {
    const built = buildTransactions(planImport(txs, options()), {
      accounts: { mpesa: 'mpesa', cash: 'cash', mshwari: 'mshwari', fuliza: 'fuliza' }, category: () => undefined, rate: 0.0077, now: 1, newId: () => `r${++n}`,
    });
    expect(built.every((t) => t.rate === 0.0077)).toBe(true);
  });

  it('rejects an empty import key in saved data', () => {
    const s = start();
    s.accounts = [account('mpesa', 'mobile')];
    s.transactions = [{ id: 'x', type: 'expense', amount: 1, date: '2026-11-01', accountId: 'mpesa', note: '', createdAt: 1, importKey: '' }];
    expect(() => normaliseState(s)).toThrow('import key');
  });
});
