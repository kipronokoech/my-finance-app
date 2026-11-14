import { useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { advanceDate, todayISO } from './dates';
import { defaultCategories, emptyState, uid } from './defaults';
import { buildRates, toLedger } from './fx';
import { formatMoney, prefersWholeUnits, type MoneyFormatOptions } from './money';
import { StoreContext, type StoreValue } from './storeContext';
import type {
  Account, AppState, Budget, Category, CurrencyRate, Goal, GoalEntry, ISODate, Recurring, Settings, Template, Transaction,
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
  /** Record a payment of a recurring item and move its due date on. Overrides default to the item's own values. */
  | { type: 'recurring/post'; id: string; date: ISODate; txId?: string; amount?: number; accountId?: string; note?: string }
  | { type: 'recurring/skip'; id: string }
  /** Undo for pay/skip/pause: put the item back as it was and remove the payment it created. */
  | { type: 'recurring/restore'; item: Recurring; removeTxId?: string }
  | { type: 'template/upsert'; template: Template }
  | { type: 'template/delete'; id: string }
  /** Records a template with a fixed amount as a transaction right away. */
  | { type: 'template/post'; id: string; date: ISODate; txId: string }
  | { type: 'currency/upsert'; currency: CurrencyRate }
  | { type: 'currency/delete'; code: string }
  /** Replace several rates at once (online refresh). */
  | { type: 'currency/rates'; rates: Map<string, number>; source: CurrencyRate['source'] }
  /** Make another held currency the base; re-expresses rates, budgets and goals. */
  | { type: 'currency/setBase'; code: string }
  /**
   * Fix a wrongly chosen base currency: renames it (and base-currency
   * accounts) without converting amounts. Only when no other currencies are held.
   */
  | { type: 'currency/relabelBase'; code: string };

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return [...list, item];
  const next = list.slice();
  next[i] = item;
  return next;
}

/** Today's base rate for an account's currency, or undefined for base-currency accounts. */
function rateForAccount(state: AppState, accountId: string): number | undefined {
  const currency = state.accounts.find((a) => a.id === accountId)?.currency;
  if (!currency || currency === state.settings.baseCurrency) return undefined;
  return state.currencies.find((c) => c.code === currency)?.rate;
}

/**
 * Switch the base currency to `code`. Accounts keep their own currencies;
 * everything denominated in the base (rates, budgets, goals, stored
 * transaction rates) is re-expressed at today's rate of the new base.
 */
function changeBase(state: AppState, code: string): AppState {
  const oldBase = state.settings.baseCurrency;
  const target = state.currencies.find((c) => c.code === code);
  if (!target || code === oldBase) return state;
  const r = target.rate; // old-base units per 1 new-base unit
  const now = Date.now();
  const scale = (m: number) => Math.round(m / r);
  const accountCurrency = new Map(state.accounts.map((a) => [a.id, a.currency]));
  const oldRate = new Map(state.currencies.map((c) => [c.code, c.rate]));
  oldRate.set(oldBase, 1);

  return {
    ...state,
    settings: { ...state.settings, baseCurrency: code },
    currencies: [
      ...state.currencies.filter((c) => c.code !== code).map((c) => ({ ...c, rate: c.rate / r })),
      { code: oldBase, rate: 1 / r, updatedAt: now, source: 'manual' as const },
    ],
    transactions: state.transactions.map((t) => {
      const cur = accountCurrency.get(t.accountId) ?? oldBase;
      if (cur === code) return { ...t, rate: undefined };
      const historic = cur === oldBase ? 1 : (t.rate ?? oldRate.get(cur) ?? 1);
      return { ...t, rate: historic / r };
    }),
    budgets: state.budgets.map((b) => ({ ...b, amount: scale(b.amount) })),
    goals: state.goals.map((g) => ({
      ...g,
      target: scale(g.target),
      entries: g.entries.map((e) => ({ ...e, amount: scale(e.amount) })),
    })),
  };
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
        templates: state.templates.filter((t) => t.accountId !== action.id && t.toAccountId !== action.id),
      };

    case 'category/upsert':
      return { ...state, categories: upsert(state.categories, action.category) };
    case 'category/delete': {
      // A deleted sub-category hands its transactions to its parent. A deleted
      // top-level category takes its sub-categories with it, and their
      // transactions become uncategorised. Transactions are never deleted.
      const target = state.categories.find((c) => c.id === action.id);
      if (!target) return state;
      const removed = new Set([action.id, ...state.categories.filter((c) => c.parentId === action.id).map((c) => c.id)]);
      const moveTo = target.parentId;
      const remap = <T extends { categoryId?: string }>(x: T): T =>
        x.categoryId && removed.has(x.categoryId) ? { ...x, categoryId: moveTo } : x;
      return {
        ...state,
        categories: state.categories.filter((c) => !removed.has(c.id)),
        transactions: state.transactions.map(remap),
        budgets: state.budgets.filter((b) => !removed.has(b.categoryId)),
        recurring: state.recurring.map(remap),
        templates: state.templates.map(remap),
      };
    }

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
      const accountId = action.accountId ?? r.accountId;
      const tx: Transaction = {
        id: action.txId ?? uid(),
        type: r.type,
        amount: action.amount ?? r.amount,
        date: action.date,
        accountId,
        categoryId: r.categoryId,
        note: action.note ?? r.name,
        recurringId: r.id,
        rate: rateForAccount(state, accountId),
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

    case 'recurring/restore':
      return {
        ...state,
        recurring: upsert(state.recurring, action.item),
        transactions: action.removeTxId ? state.transactions.filter((t) => t.id !== action.removeTxId) : state.transactions,
      };

    case 'template/upsert':
      return { ...state, templates: upsert(state.templates, action.template) };
    case 'template/delete':
      return { ...state, templates: state.templates.filter((t) => t.id !== action.id) };
    case 'template/post': {
      const t = state.templates.find((x) => x.id === action.id);
      if (!t || !t.amount) return state;
      const tx: Transaction = {
        id: action.txId,
        type: t.type,
        amount: t.amount,
        date: action.date,
        accountId: t.accountId,
        toAccountId: t.type === 'transfer' ? t.toAccountId : undefined,
        categoryId: t.type === 'transfer' ? undefined : t.categoryId,
        note: t.note,
        rate: rateForAccount(state, t.accountId),
        createdAt: Date.now(),
      };
      // A cross-currency transfer template converts at today's rate.
      if (tx.type === 'transfer' && tx.toAccountId) {
        const rates = buildRates(state);
        const from = state.accounts.find((a) => a.id === tx.accountId)?.currency;
        const to = state.accounts.find((a) => a.id === tx.toAccountId)?.currency;
        if (from && to && from !== to) {
          tx.toAmount = Math.round((tx.amount * (rates.get(from) ?? 1)) / (rates.get(to) ?? 1));
        }
      }
      return { ...state, transactions: [...state.transactions, tx] };
    }

    case 'currency/upsert':
      if (action.currency.code === state.settings.baseCurrency) return state;
      return {
        ...state,
        currencies: [...state.currencies.filter((c) => c.code !== action.currency.code), action.currency],
      };
    case 'currency/delete':
      // Never orphan an account's currency.
      if (state.accounts.some((a) => a.currency === action.code)) return state;
      return { ...state, currencies: state.currencies.filter((c) => c.code !== action.code) };
    case 'currency/rates': {
      const now = Date.now();
      return {
        ...state,
        currencies: state.currencies.map((c) =>
          action.rates.has(c.code) ? { ...c, rate: action.rates.get(c.code)!, updatedAt: now, source: action.source } : c,
        ),
      };
    }
    case 'currency/setBase':
      return changeBase(state, action.code);
    case 'currency/relabelBase': {
      const old = state.settings.baseCurrency;
      if (state.currencies.length > 0 || action.code === old) return state;
      return {
        ...state,
        settings: { ...state.settings, baseCurrency: action.code },
        accounts: state.accounts.map((a) => (a.currency === old ? { ...a, currency: action.code } : a)),
      };
    }
  }
}

type AnyBackup = Partial<Omit<AppState, 'version' | 'settings'>> & {
  version?: number;
  settings?: Partial<Settings> & { currency?: string };
};

/**
 * Validate, migrate and normalise anything loaded from storage or an imported
 * backup. Throws with a readable message when the data is not a wallet backup.
 *
 * v1 -> v2: single `currency` became `baseCurrency`; accounts gained a
 * currency; currencies and templates lists were added.
 */
export function normaliseState(raw: unknown): AppState {
  if (!raw || typeof raw !== 'object') throw new Error('This file is not a wallet backup.');
  const r = raw as AnyBackup;
  for (const key of ['accounts', 'transactions'] as const) {
    if (!Array.isArray(r[key])) throw new Error(`Backup is missing "${key}".`);
  }
  if (r.version !== undefined && r.version > 2) {
    throw new Error('This backup was made by a newer version of the app.');
  }
  const defaults = emptyState().settings;
  const { currency: legacyCurrency, ...savedSettings } = r.settings ?? {};
  const settings: Settings = {
    ...defaults,
    ...savedSettings,
    baseCurrency: savedSettings.baseCurrency ?? legacyCurrency ?? defaults.baseCurrency,
  };
  return {
    version: 2,
    settings,
    currencies: Array.isArray(r.currencies) ? r.currencies : [],
    accounts: r.accounts!.map((a) => ({ ...a, currency: a.currency ?? settings.baseCurrency })),
    categories: Array.isArray(r.categories) && r.categories.length ? r.categories : defaultCategories(),
    transactions: r.transactions!,
    templates: Array.isArray(r.templates) ? r.templates : [],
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

/** Formatter bound to the base currency (override per call) and the decimals preference. */
export function useMoney() {
  const { baseCurrency, hideDecimals } = useStore().state.settings;
  return useCallback(
    (minor: number, opts?: MoneyFormatOptions) => {
      const currency = opts?.currency ?? baseCurrency;
      // "Hide cents" is meant for the base currency (and others priced in whole
      // units); a USD balance should still show its cents.
      const hide = hideDecimals && (currency === baseCurrency || prefersWholeUnits(currency));
      return formatMoney(minor, currency, !hide, opts);
    },
    [baseCurrency, hideDecimals],
  );
}

/** Today's rates: base-currency units per unit of each held currency. */
export function useRates() {
  const { settings, currencies } = useStore().state;
  return useMemo(() => buildRates({ settings, currencies }), [settings, currencies]);
}

/** Transactions with their base-currency value attached; use this for any totals. */
export function useLedger() {
  const { state } = useStore();
  const rates = useRates();
  return useMemo(() => toLedger(state, rates), [state, rates]);
}

/** Lookup maps that most screens need. */
export function useLookups() {
  const { state } = useStore();
  return useMemo(() => {
    const category = new Map(state.categories.map((c) => [c.id, c]));
    const children = new Map<string, Category[]>();
    for (const c of state.categories) {
      if (c.parentId) children.set(c.parentId, [...(children.get(c.parentId) ?? []), c]);
    }
    return {
      category,
      children,
      account: new Map(state.accounts.map((a) => [a.id, a])),
      /** Top-level category id for any category id (itself if top-level). */
      rollup: (id: string | undefined) => (id ? (category.get(id)?.parentId ?? id) : undefined),
    };
  }, [state.categories, state.accounts]);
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
