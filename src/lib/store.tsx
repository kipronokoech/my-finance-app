import { useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { advanceDate, todayISO } from './dates';
import { defaultCategories, emptyState, uid } from './defaults';
import { formatMoney, type MoneyFormatOptions } from './money';
import { StoreContext, type StoreValue } from './storeContext';
import type {
  Account, AppState, Budget, Category, Goal, GoalEntry, ISODate, Recurring, Settings, Transaction,
} from './types';

export const STORAGE_KEY = 'my-wallet:v1';

export type Action =
  | { type: 'state/replace'; state: AppState }
  | { type: 'settings/update'; patch: Partial<Settings> }
  | { type: 'account/upsert'; account: Account }
  | { type: 'account/delete'; id: string }
  | { type: 'category/upsert'; category: Category }
  | { type: 'category/delete'; id: string }
  | { type: 'tx/upsert'; tx: Transaction }
  | { type: 'tx/delete'; id: string }
  | { type: 'budget/set'; budget: Budget }
  | { type: 'budget/delete'; categoryId: string }
  | { type: 'goal/upsert'; goal: Goal }
  | { type: 'goal/delete'; id: string }
  | { type: 'goal/entry'; goalId: string; entry: GoalEntry }
  | { type: 'recurring/upsert'; item: Recurring }
  | { type: 'recurring/delete'; id: string }
  | { type: 'recurring/post'; id: string; date: ISODate }
  | { type: 'recurring/skip'; id: string };

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return [...list, item];
  const next = list.slice();
  next[i] = item;
  return next;
}

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'state/replace':
      return action.state;
    case 'settings/update':
      return { ...state, settings: { ...state.settings, ...action.patch } };

    case 'account/upsert':
      return { ...state, accounts: upsert(state.accounts, action.account) };
    case 'account/delete':
      // Cascade: an account's history is meaningless without the account.
      return {
        ...state,
        accounts: state.accounts.filter((a) => a.id !== action.id),
        transactions: state.transactions.filter((t) => t.accountId !== action.id && t.toAccountId !== action.id),
        recurring: state.recurring.filter((r) => r.accountId !== action.id),
      };

    case 'category/upsert':
      return { ...state, categories: upsert(state.categories, action.category) };
    case 'category/delete':
      // Keep the transactions; they just become uncategorised.
      return {
        ...state,
        categories: state.categories.filter((c) => c.id !== action.id),
        transactions: state.transactions.map((t) => (t.categoryId === action.id ? { ...t, categoryId: undefined } : t)),
        budgets: state.budgets.filter((b) => b.categoryId !== action.id),
        recurring: state.recurring.map((r) => (r.categoryId === action.id ? { ...r, categoryId: undefined } : r)),
      };

    case 'tx/upsert':
      return { ...state, transactions: upsert(state.transactions, action.tx) };
    case 'tx/delete':
      return { ...state, transactions: state.transactions.filter((t) => t.id !== action.id) };

    case 'budget/set': {
      const others = state.budgets.filter((b) => b.categoryId !== action.budget.categoryId);
      return { ...state, budgets: [...others, action.budget] };
    }
    case 'budget/delete':
      return { ...state, budgets: state.budgets.filter((b) => b.categoryId !== action.categoryId) };

    case 'goal/upsert':
      return { ...state, goals: upsert(state.goals, action.goal) };
    case 'goal/delete':
      return { ...state, goals: state.goals.filter((g) => g.id !== action.id) };
    case 'goal/entry':
      return {
        ...state,
        goals: state.goals.map((g) => (g.id === action.goalId ? { ...g, entries: [...g.entries, action.entry] } : g)),
      };

    case 'recurring/upsert':
      return { ...state, recurring: upsert(state.recurring, action.item) };
    case 'recurring/delete':
      return { ...state, recurring: state.recurring.filter((r) => r.id !== action.id) };
    case 'recurring/post': {
      const r = state.recurring.find((x) => x.id === action.id);
      if (!r) return state;
      const tx: Transaction = {
        id: uid(),
        type: r.type,
        amount: r.amount,
        date: action.date,
        accountId: r.accountId,
        categoryId: r.categoryId,
        note: r.name,
        recurringId: r.id,
        createdAt: Date.now(),
      };
      return {
        ...state,
        transactions: [...state.transactions, tx],
        recurring: upsert(state.recurring, { ...r, nextDate: advanceDate(r.nextDate, r.frequency, r.anchorDay) }),
      };
    }
    case 'recurring/skip': {
      const r = state.recurring.find((x) => x.id === action.id);
      if (!r) return state;
      return { ...state, recurring: upsert(state.recurring, { ...r, nextDate: advanceDate(r.nextDate, r.frequency, r.anchorDay) }) };
    }
  }
}

/**
 * Validate and normalise anything loaded from storage or an imported backup.
 * Throws with a readable message when the data is not a wallet backup.
 */
export function normaliseState(raw: unknown): AppState {
  if (!raw || typeof raw !== 'object') throw new Error('This file is not a wallet backup.');
  const r = raw as Partial<AppState>;
  const arrays = ['accounts', 'transactions'] as const;
  for (const key of arrays) {
    if (!Array.isArray(r[key])) throw new Error(`Backup is missing "${key}".`);
  }
  if (r.version !== undefined && r.version > 1) {
    throw new Error('This backup was made by a newer version of the app.');
  }
  const base = emptyState();
  return {
    version: 1,
    settings: { ...base.settings, ...(r.settings ?? {}) },
    accounts: r.accounts!,
    categories: Array.isArray(r.categories) && r.categories.length ? r.categories : defaultCategories(),
    transactions: r.transactions!,
    budgets: Array.isArray(r.budgets) ? r.budgets : [],
    goals: Array.isArray(r.goals) ? r.goals : [],
    recurring: Array.isArray(r.recurring) ? r.recurring : [],
  };
}

function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normaliseState(JSON.parse(raw));
  } catch (err) {
    console.error('Could not read saved data; starting fresh.', err);
  }
  return emptyState();
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, loadState);
  const lastSaved = useRef<string>('');
  const [saveOk, setSaveOk] = useState(true);

  useEffect(() => {
    const json = JSON.stringify(state);
    if (json === lastSaved.current) return;
    try {
      localStorage.setItem(STORAGE_KEY, json);
      lastSaved.current = json;
      setSaveOk(true);
    } catch (err) {
      setSaveOk(false);
      console.error('Saving failed', err);
    }
  }, [state]);

  // Keep several open tabs in sync.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue || e.newValue === lastSaved.current) return;
      try {
        lastSaved.current = e.newValue;
        dispatch({ type: 'state/replace', state: normaliseState(JSON.parse(e.newValue)) });
      } catch {
        /* ignore malformed writes from elsewhere */
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const value = useMemo(() => ({ state, dispatch, saveOk }), [state, saveOk]);
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside <StoreProvider>');
  return ctx;
}

/** Formatter bound to the user's currency and decimals preference. */
export function useMoney() {
  const { currency, hideDecimals } = useStore().state.settings;
  return useCallback(
    (minor: number, opts?: MoneyFormatOptions) => formatMoney(minor, currency, !hideDecimals, opts),
    [currency, hideDecimals],
  );
}

/** Lookup maps that most screens need. */
export function useLookups() {
  const { state } = useStore();
  return useMemo(
    () => ({
      category: new Map(state.categories.map((c) => [c.id, c])),
      account: new Map(state.accounts.map((a) => [a.id, a])),
    }),
    [state.categories, state.accounts],
  );
}

export const newTransaction = (patch: Partial<Transaction> = {}): Transaction => ({
  id: uid(),
  type: 'expense',
  amount: 0,
  date: todayISO(),
  accountId: '',
  note: '',
  createdAt: Date.now(),
  ...patch,
});
