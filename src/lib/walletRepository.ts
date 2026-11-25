import { emptyState } from './defaults';
import { reducer, type Action } from './reducer';
import type { AppState } from './types';
import { normaliseState } from './validation';

export const STORAGE_KEY = 'my-wallet:v1';
export interface WalletStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export function readWallet(storage: WalletStorage): AppState {
  const raw = storage.getItem(STORAGE_KEY);
  return raw === null ? emptyState() : normaliseState(JSON.parse(raw));
}
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Reject overlapping edits; independent changes are applied to the latest snapshot. */
export function assertFresh(expected: AppState, current: AppState, action: Action) {
  if (action.type === 'account/upsert') {
    const history = (s: AppState) => s.transactions.filter((t) => t.accountId === action.account.id || t.toAccountId === action.account.id);
    if (!equal(history(expected), history(current))) throw new Error('Account activity changed. Reopen the account before correcting its balance.');
  }
  const proposed = reducer(expected, action);
  for (const key of Object.keys(expected) as (keyof AppState)[]) {
    if (key === 'version' || equal(expected[key], proposed[key])) continue;
    if (key === 'settings') {
      for (const field of Object.keys(expected.settings) as (keyof AppState['settings'])[]) {
        if (!equal(expected.settings[field], proposed.settings[field]) && !equal(expected.settings[field], current.settings[field])) throw new Error('This item changed in another tab. Review it and try again.');
      }
    } else {
      const identity = (item: unknown) => {
        const r = item as { id?: string; code?: string; categoryId?: string };
        return r.id ?? r.code ?? r.categoryId;
      };
      const before = new Map((expected[key] as unknown[]).map((v) => [identity(v), v]));
      const after = new Map((proposed[key] as unknown[]).map((v) => [identity(v), v]));
      const now = new Map((current[key] as unknown[]).map((v) => [identity(v), v]));
      for (const id of new Set([...before.keys(), ...after.keys()])) {
        if (!equal(before.get(id), after.get(id)) && !equal(before.get(id), now.get(id))) throw new Error('This item changed in another tab. Review it and try again.');
      }
    }
  }
  if (action.type === 'state/replace' && !equal(expected, current)) throw new Error('Wallet changed in another tab. Review it before replacing data.');
  if (action.type.startsWith('currency/') && !equal(expected, current)) throw new Error('Wallet changed in another tab. Review rates and try again.');
}

/** Call within an exclusive cross-tab lock. Publish only after durable storage succeeds. */
export function commitWallet(storage: WalletStorage, expected: AppState, action: Action): AppState {
  const current = readWallet(storage);
  assertFresh(expected, current, action);
  const next = normaliseState(reducer(current, action));
  storage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}
