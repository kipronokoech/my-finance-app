import { useCallback, useContext, useMemo, useRef } from 'react';
import { todayISO } from './dates';
import { uid } from './defaults';
import { buildRates, toLedger } from './fx';
import { formatMoney, prefersWholeUnits, type MoneyFormatOptions } from './money';
import { StoreContext, type StoreValue } from './storeContext';
import type {
  Category, Transaction,
} from './types';

export { STORAGE_KEY, StoreProvider } from './persistence';
export { normaliseState } from './validation';
export type { Action } from './reducer';

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside <StoreProvider>');
  return ctx;
}

/** A form retains its original snapshot so background edits cannot be overwritten. */
export function useFormStore(): StoreValue {
  const store = useStore();
  const expected = useRef(store.state);
  return { ...store, dispatch: async (action) => {
    const saved = await store.dispatch(action, expected.current);
    if (saved) expected.current = store.getSnapshot();
    return saved;
  } };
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
