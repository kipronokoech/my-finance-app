import { advanceDate } from './dates';
import { uid } from './defaults';
import { buildRates } from './fx';
import type { Account, AppState, Budget, Category, CurrencyRate, Goal, GoalEntry, ISODate, Recurring, Settings, Template, Transaction } from './types';

export type Action =
  | { type: 'batch'; actions: Action[] }
  | { type: 'state/replace'; state: AppState }
  | { type: 'settings/update'; patch: Partial<Settings> }
  | { type: 'account/upsert'; account: Account }
  | { type: 'account/delete'; id: string }
  | { type: 'category/upsert'; category: Category }
  | { type: 'category/delete'; id: string }
  | { type: 'tx/upsert'; tx: Transaction }
  | { type: 'tx/delete'; id: string }
  /** Add an imported statement in one go, with any accounts it needs. */
  | { type: 'import/add'; accounts: Account[]; transactions: Transaction[] }
  /** Undo an import: remove its transactions, then the accounts it created if nothing else uses them. */
  | { type: 'import/remove'; transactionIds: string[]; accountIds: string[] }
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
  | { type: 'recurring/restore'; item: Recurring; removeTxId?: string; expectedItem?: Recurring | null }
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
      const historic = t.rate ?? oldRate.get(cur) ?? 1;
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

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'batch':
      return action.actions.reduce(reducer, state);
    case 'state/replace':
      return action.state;
    case 'settings/update':
      return { ...state, settings: { ...state.settings, ...action.patch } };

    case 'account/upsert': {
      const old = state.accounts.find((a) => a.id === action.account.id);
      if (old && old.currency !== action.account.currency && (state.transactions.some((t) => t.accountId === old.id || t.toAccountId === old.id) || state.recurring.some((r) => r.accountId === old.id) || state.templates.some((t) => t.accountId === old.id || t.toAccountId === old.id))) {
        throw new Error('Currency is fixed while an account has history, bills or templates.');
      }
      return { ...state, accounts: upsert(state.accounts, action.account) };
    }
    case 'account/delete':
      if (state.transactions.some((t) => t.accountId === action.id || t.toAccountId === action.id)) {
        throw new Error('Archive accounts with transaction history to preserve balances.');
      }
      // Cascade: an account's history is meaningless without the account.
      return {
        ...state,
        accounts: state.accounts.filter((a) => a.id !== action.id),
        transactions: state.transactions.filter((t) => t.accountId !== action.id && t.toAccountId !== action.id),
        recurring: state.recurring.filter((r) => r.accountId !== action.id),
        templates: state.templates.filter((t) => t.accountId !== action.id && t.toAccountId !== action.id),
      };

    case 'category/upsert':
      return { ...state, categories: upsert(state.categories, action.category), budgets: action.category.parentId ? state.budgets.filter((b) => b.categoryId !== action.category.id) : state.budgets };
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
    case 'import/add': {
      const ids = new Set([...state.accounts.map((a) => a.id), ...state.transactions.map((t) => t.id)]);
      if ([...action.accounts, ...action.transactions].some((x) => ids.has(x.id))) throw new Error('This import was already added.');
      return { ...state, accounts: [...state.accounts, ...action.accounts], transactions: [...state.transactions, ...action.transactions] };
    }
    case 'import/remove': {
      const ids = new Set(action.transactionIds);
      const transactions = state.transactions.filter((t) => !ids.has(t.id));
      const used = (id: string) =>
        transactions.some((t) => t.accountId === id || t.toAccountId === id) ||
        state.recurring.some((r) => r.accountId === id) ||
        state.templates.some((t) => t.accountId === id || t.toAccountId === id);
      const drop = new Set(action.accountIds.filter((id) => !used(id)));
      return { ...state, transactions, accounts: state.accounts.filter((a) => !drop.has(a.id)) };
    }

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
      if (!r || (action.txId && state.transactions.some((t) => t.id === action.txId))) return state;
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
      if (action.expectedItem !== undefined && JSON.stringify(state.recurring.find((r) => r.id === action.item.id) ?? null) !== JSON.stringify(action.expectedItem)) {
        throw new Error('This bill changed since that action. Review it before undoing.');
      }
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
      if (!t || !t.amount || state.transactions.some((tx) => tx.id === action.txId)) return state;
      if (state.accounts.some((a) => a.archived && (a.id === t.accountId || a.id === t.toAccountId))) throw new Error('Restore the archived account before using this template.');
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

