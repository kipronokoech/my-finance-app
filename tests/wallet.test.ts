import { describe, expect, it } from 'vitest';
import { accountBalances, balanceSeries, budgetRows, goalStatus, makeBuckets, netWorth, totals } from '../src/lib/calc';
import { advanceDate } from '../src/lib/dates';
import { emptyState } from '../src/lib/defaults';
import { buildRates, toLedger } from '../src/lib/fx';
import { parseAmount, toInputValue } from '../src/lib/money';
import { reducer } from '../src/lib/reducer';
import { buildDemoState } from '../src/lib/seed';
import { normaliseState } from '../src/lib/validation';
import { commitWallet, readWallet, STORAGE_KEY } from '../src/lib/walletRepository';
import type { AppState, Transaction } from '../src/lib/types';

function wallet(): AppState {
  const s = emptyState();
  s.accounts = [
    { id: 'cash', name: 'Cash', type: 'cash', currency: 'USD', openingBalance: 100000, color: 0, archived: false, createdAt: 1 },
    { id: 'bank', name: 'Bank', type: 'bank', currency: 'USD', openingBalance: 0, color: 1, archived: false, createdAt: 1 },
  ];
  return s;
}
const tx = (patch: Partial<Transaction> = {}): Transaction => ({ id: 't', type: 'expense', amount: 1234, date: '2026-11-23', accountId: 'cash', categoryId: 'groceries', note: '', createdAt: 1, ...patch });
function storage(s: AppState) {
  let raw = JSON.stringify(s);
  return { getItem: (_: string) => raw, setItem: (_: string, value: string) => { raw = value; } };
}

describe('money and calendar boundaries', () => {
  it.each([['1,234.50', 123450], ['1234,5', 123450], ['0.01', 1], ['0.001', null], ['-1', null], ['Infinity', null], ['9007199254740992', null]])('parses %s without zero or unsafe amounts', (input, expected) => expect(parseAmount(input)).toBe(expected));
  it.each([1, 10, 100, 1000, 123450])('round trips minor units %s', value => expect(parseAmount(toInputValue(value))).toBe(value));
  it('restores month-end anchors after February', () => {
    expect(advanceDate('2024-01-31', 'monthly', 31)).toBe('2024-02-29');
    expect(advanceDate('2024-02-29', 'monthly', 31)).toBe('2024-03-31');
    expect(advanceDate('2024-02-29', 'yearly', 29)).toBe('2025-02-28');
    expect(advanceDate('2026-12-28', 'weekly', 28)).toBe('2027-01-04');
  });
  it('clips weekly buckets without gaps', () => expect(makeBuckets('2026-11-22', '2026-11-24', 'week')).toEqual([
    { key: '2026-11-16', start: '2026-11-22', end: '2026-11-22' },
    { key: '2026-11-23', start: '2026-11-23', end: '2026-11-24' },
  ]));
});

describe('backup validation and recovery', () => {
  it('round trips demo and empty wallets', () => {
    for (const s of [emptyState(), buildDemoState(emptyState().settings)]) expect(normaliseState(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });
  it('preserves deliberately empty categories', () => expect(normaliseState({ ...emptyState(), categories: [] }).categories).toEqual([]));
  it('migrates legacy currency and account currency', () => {
    const s = wallet();
    const old = { ...s, version: 1, settings: { currency: 'KES' }, accounts: s.accounts.map(({ currency: _, ...a }) => a) };
    expect(normaliseState(old).accounts[0].currency).toBe('KES');
  });
  it.each([
    (s: AppState) => { s.transactions = [tx({ amount: -1 })]; },
    (s: AppState) => { s.transactions = [tx({ amount: 0 })]; },
    (s: AppState) => { s.transactions = [tx({ amount: 1.5 })]; },
    (s: AppState) => { s.transactions = [tx({ date: '2026-02-30' })]; },
    (s: AppState) => { s.transactions = [tx({ accountId: 'missing' })]; },
    (s: AppState) => { s.transactions = [tx(), tx()]; },
    (s: AppState) => { s.transactions = [tx({ type: 'transfer', toAccountId: 'cash', categoryId: undefined })]; },
    (s: AppState) => { s.transactions = [tx({ categoryId: 'salary' })]; },
    (s: AppState) => { s.currencies = [{ code: 'EUR', rate: Infinity, source: 'manual', updatedAt: 1 }]; },
    (s: AppState) => { s.categories[0].parentId = s.categories[0].id; },
    (s: AppState) => { s.accounts[0].openingBalance = Number.MAX_SAFE_INTEGER; s.transactions = [tx()]; },
  ])('rejects invalid records atomically %#', mutate => {
    const s = wallet(); mutate(s); expect(() => normaliseState(s)).toThrow();
  });
  it('never overwrites corrupt storage when reading or committing', () => {
    const saved = { getItem: () => '{broken', setItem: () => { throw new Error('must never write'); } };
    expect(() => readWallet(saved)).toThrow();
    expect(() => commitWallet(saved, wallet(), { type: 'settings/update', patch: { name: 'A' } })).toThrow();
    expect(saved.getItem()).toBe('{broken');
  });
  it('rejects future schema versions', () => expect(() => normaliseState({ ...wallet(), version: 99 })).toThrow());
});

describe('ledger and mutations', () => {
  it('balances income, expenses and transfers without counting transfers as spending', () => {
    const s = wallet();
    s.transactions = [tx(), tx({ id: 'income', type: 'income', amount: 2000, categoryId: 'salary' }), tx({ id: 'transfer', type: 'transfer', amount: 10000, categoryId: undefined, toAccountId: 'bank' })];
    expect([...accountBalances(s).values()]).toEqual([90766, 10000]);
    expect(totals(toLedger(s, buildRates(s)))).toEqual({ income: 2000, expense: 1234, net: 766 });
    expect(netWorth(s.accounts, accountBalances(s), buildRates(s)).total).toBe(100766);
    expect(balanceSeries(s, buildRates(s), ['2026-11-22', '2026-11-23'])).toEqual([100000, 100766]);
  });
  it('preserves both exchange amounts and historical report rates after changing base', () => {
    const s = wallet(); s.accounts[1].currency = 'EUR';
    s.currencies = [{ code: 'EUR', rate: 2, updatedAt: 1, source: 'manual' }];
    s.transactions = [tx({ accountId: 'bank', rate: 1.5, amount: 100 }), tx({ id: 'x', type: 'transfer', categoryId: undefined, amount: 1000, toAccountId: 'bank', toAmount: 480 })];
    const changed = reducer(s, { type: 'currency/setBase', code: 'EUR' });
    expect(toLedger(changed, buildRates(changed))[0].base).toBe(75);
    expect(accountBalances(changed).get('bank')).toBe(380);
    const restored = reducer(changed, { type: 'currency/setBase', code: 'USD' });
    expect(toLedger(restored, buildRates(restored))[0].base).toBe(150);
  });
  it('prevents deleting transfer history or changing its account currency', () => {
    const s = wallet(); s.transactions = [tx({ type: 'transfer', categoryId: undefined, toAccountId: 'bank' })];
    expect(() => reducer(s, { type: 'account/delete', id: 'bank' })).toThrow(/Archive/);
    expect(() => reducer(s, { type: 'account/upsert', account: { ...s.accounts[0], currency: 'EUR' } })).toThrow(/Currency/);
    expect(reducer(s, { type: 'account/upsert', account: { ...s.accounts[0], archived: true } }).transactions).toEqual(s.transactions);
  });
  it('keeps category deletion history and rolls children into budgets', () => {
    const s = wallet(); s.transactions = [tx({ categoryId: 'groceries:market' })];
    const rows = budgetRows([{ categoryId: 'groceries', amount: 1000 }], toLedger(s, buildRates(s)), id => s.categories.find(c => c.id === id)?.parentId ?? id, '2026-11', '2026-11-23');
    expect(rows[0].health).toBe('over');
    const next = reducer(s, { type: 'category/delete', id: 'groceries:market' });
    expect(next.transactions[0].categoryId).toBe('groceries');
    expect(reducer(next, { type: 'category/delete', id: 'groceries' }).transactions[0].categoryId).toBeUndefined();
  });
  it('posts a bill once for a repeated transaction id and supports undo', () => {
    const s = wallet(); s.recurring = [{ id: 'bill', name: 'Rent', type: 'expense', amount: 1000, accountId: 'cash', frequency: 'monthly', anchorDay: 31, nextDate: '2026-01-31', active: true }];
    const action = { type: 'recurring/post' as const, id: 'bill', date: '2026-01-31', txId: 'paid' };
    const next = reducer(s, action);
    expect(next.recurring[0].nextDate).toBe('2026-02-28');
    expect(reducer(next, action)).toEqual(next);
    expect(reducer(next, { type: 'recurring/restore', item: s.recurring[0], removeTxId: 'paid' })).toEqual(s);
  });
  it('posts exchange templates at current rate without duplicate ids', () => {
    const s = wallet(); s.accounts[1].currency = 'EUR'; s.currencies = [{ code: 'EUR', rate: 2, updatedAt: 1, source: 'manual' }];
    s.templates = [{ id: 'template', name: 'Exchange', type: 'transfer', amount: 1000, accountId: 'cash', toAccountId: 'bank', note: '' }];
    const action = { type: 'template/post' as const, id: 'template', date: '2026-11-23', txId: 't' };
    const next = reducer(s, action);
    expect(next.transactions[0].toAmount).toBe(500);
    expect(reducer(next, action).transactions).toHaveLength(1);
  });
  it('calculates goal withdrawals and overdue saving requirements', () => {
    const goal = { id: 'g', name: 'Goal', target: 1000, icon: 'other' as const, color: 0, createdAt: 1, deadline: '2026-01-01', entries: [{ id: 'a', date: '2025-01-01', amount: 500 }, { id: 'b', date: '2025-01-02', amount: -200 }] };
    expect(goalStatus(goal, '2026-11-23')).toMatchObject({ saved: 300, remaining: 700, perMonth: 700 });
  });
});

describe('persistence transactions', () => {
  it('rebases independent changes on the latest durable wallet', () => {
    const s = wallet(), disk = storage(s);
    commitWallet(disk, s, { type: 'tx/upsert', tx: tx() });
    const next = commitWallet(disk, s, { type: 'tx/upsert', tx: tx({ id: 'other' }) });
    expect(next.transactions).toHaveLength(2);
    expect(readWallet(disk)).toEqual(next);
  });
  it('rejects stale overlapping edits and full replacements', () => {
    const s = wallet(); s.transactions = [tx()]; const disk = storage(s);
    commitWallet(disk, s, { type: 'tx/upsert', tx: tx({ amount: 900 }) });
    expect(() => commitWallet(disk, s, { type: 'tx/upsert', tx: tx({ amount: 800 }) })).toThrow(/another tab/);
    expect(() => commitWallet(disk, s, { type: 'state/replace', state: emptyState() })).toThrow(/another tab/);
    expect(readWallet(disk).transactions[0].amount).toBe(900);
  });
  it('does not acknowledge a quota failure or mutate the previous snapshot', () => {
    const s = wallet(), disk = storage(s);
    disk.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
    expect(() => commitWallet(disk, s, { type: 'tx/upsert', tx: tx() })).toThrow('Full');
    expect(readWallet(disk)).toEqual(s);
    expect(s.transactions).toHaveLength(0);
  });
  it('rejects invalid replacement without changing persisted bytes', () => {
    const s = wallet(), disk = storage(s), raw = disk.getItem(STORAGE_KEY);
    expect(() => commitWallet(disk, s, { type: 'state/replace', state: { ...s, transactions: [tx({ amount: NaN })] } })).toThrow();
    expect(disk.getItem(STORAGE_KEY)).toBe(raw);
  });
});

describe('late data integrity regressions', () => {
  it('rejects balance corrections when activity changed while the form was open', () => {
    const s = wallet(), disk = storage(s);
    commitWallet(disk, s, { type: 'tx/upsert', tx: tx() });
    expect(() => commitWallet(disk, s, { type: 'account/upsert', account: { ...s.accounts[0], openingBalance: 500 } })).toThrow(/activity changed/);
    expect(readWallet(disk).accounts[0].openingBalance).toBe(100000);
  });
  it('transaction and optional template commit as one validated unit', () => {
    const s = wallet(), disk = storage(s);
    const template = { id: 'p', name: 'Groceries', type: 'expense' as const, amount: 1234, accountId: 'cash', categoryId: 'groceries', note: '' };
    const actions = [{ type: 'tx/upsert' as const, tx: tx() }, { type: 'template/upsert' as const, template }];
    const next = commitWallet(disk, s, { type: 'batch', actions });
    expect(next.transactions).toHaveLength(1); expect(next.templates).toHaveLength(1);
    const other = storage(s);
    expect(() => commitWallet(other, s, { type: 'batch', actions: [actions[0], { type: 'template/upsert', template: { ...template, accountId: 'missing' } }] })).toThrow();
    expect(readWallet(other)).toEqual(s);
  });
  it('stale bill undo cannot roll back a subsequent payment schedule', () => {
    const s = wallet();
    const item = { id: 'b', name: 'Bill', type: 'expense' as const, amount: 100, accountId: 'cash', frequency: 'monthly' as const, anchorDay: 31, nextDate: '2026-01-31', active: true };
    s.recurring = [item];
    const first = reducer(s, { type: 'recurring/skip', id: 'b' });
    const second = reducer(first, { type: 'recurring/skip', id: 'b' });
    expect(() => reducer(second, { type: 'recurring/restore', item, expectedItem: first.recurring[0] })).toThrow(/changed/);
  });
  it('rejects converted amounts beyond safe precision', () => {
    const s = wallet(); s.accounts[0].currency = 'EUR'; s.currencies = [{ code: 'EUR', rate: 1e300, source: 'manual', updatedAt: 1 }];
    expect(() => normaliseState(s)).toThrow(/precision/);
  });
});
