import type { Account, AppState, Minor, Transaction } from './types';

/**
 * Base-currency units per one unit of each currency. The base currency maps
 * to 1. Built from the user's currency list; these are "today's" rates.
 */
export type Rates = Map<string, number>;

export function buildRates(state: Pick<AppState, 'settings' | 'currencies'>): Rates {
  const rates: Rates = new Map(state.currencies.map((c) => [c.code, c.rate]));
  rates.set(state.settings.baseCurrency, 1);
  return rates;
}

/** Convert an amount in `currency` to the base currency at today's rate. */
export function toBase(minor: Minor, currency: string, rates: Rates): Minor {
  const rate = rates.get(currency) ?? 1;
  return rate === 1 ? minor : Math.round(minor * rate);
}

/** Convert between two currencies via the base, at today's rates. */
export function convert(minor: Minor, from: string, to: string, rates: Rates): Minor {
  if (from === to) return minor;
  const fromRate = rates.get(from) ?? 1;
  const toRate = rates.get(to) ?? 1;
  return Math.round((minor * fromRate) / toRate);
}

/**
 * A transaction as reports see it: `base` is its value in the base currency,
 * using the rate stored on the transaction (so history does not move when
 * rates change), falling back to today's rate. `currency` is the account's.
 */
export interface LedgerTx extends Transaction {
  base: Minor;
  currency: string;
}

export function toLedger(state: Pick<AppState, 'settings' | 'currencies' | 'accounts' | 'transactions'>, rates: Rates): LedgerTx[] {
  const base = state.settings.baseCurrency;
  const accountCurrency = new Map(state.accounts.map((a) => [a.id, a.currency]));
  return state.transactions.map((t) => {
    const currency = accountCurrency.get(t.accountId) ?? base;
    const rate = t.rate ?? rates.get(currency) ?? 1;
    return { ...t, currency, base: rate === 1 ? t.amount : Math.round(t.amount * rate) };
  });
}

/** Current base-currency rate for an account's currency (1 for base accounts). */
export const accountRate = (account: Account | undefined, rates: Rates) => (account ? (rates.get(account.currency) ?? 1) : 1);

/** "1 USD = KES 128.96" style label. */
export function formatRate(from: string, to: string, value: number): string {
  const digits = value >= 100 ? 2 : value >= 1 ? 4 : 6;
  return `1 ${from} = ${to} ${value.toLocaleString(undefined, { maximumFractionDigits: digits })}`;
}

/**
 * Fetch today's rates for every currency in `codes`, against `base`, from
 * ExchangeRate-API's free endpoint. Only the base currency code is sent.
 * Returns base units per one unit of each currency.
 */
export async function fetchOnlineRates(base: string, codes: string[]): Promise<Map<string, number>> {
  const res = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`);
  if (!res.ok) throw new Error(`Rate service returned ${res.status}`);
  const data = (await res.json()) as { result?: string; rates?: Record<string, number> };
  if (data.result !== 'success' || !data.rates) throw new Error('Rate service did not return rates');
  const out = new Map<string, number>();
  for (const code of codes) {
    const perBase = data.rates[code]; // 1 base = perBase units of `code`
    if (typeof perBase === 'number' && Number.isFinite(perBase) && perBase > 0 && Number.isFinite(1 / perBase)) out.set(code, 1 / perBase);
  }
  return out;
}
