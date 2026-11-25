import type { Minor } from './types';

export interface MoneyFormatOptions {
  /** 'always' shows + for positives; 'never' drops the sign entirely. */
  sign?: 'auto' | 'always' | 'never';
  /** Compact notation for tight spaces: 12.9K, 4.2M. */
  compact?: boolean;
  /** Force-hide decimals (otherwise follows the user setting). */
  decimals?: boolean;
  /** Currency of the amount; defaults to the base currency. */
  currency?: string;
}

interface CachedFormatter {
  format: Intl.NumberFormat;
  /** Set when the currency code is unknown to Intl and must be printed by hand. */
  prefix: string;
}

const cache = new Map<string, CachedFormatter>();

function formatter(currency: string, decimals: boolean, compact: boolean, sign: string): CachedFormatter {
  const key = `${currency}|${decimals}|${compact}|${sign}`;
  let f = cache.get(key);
  if (!f) {
    const signDisplay = sign === 'always' ? 'exceptZero' : sign === 'never' ? 'never' : 'auto';
    const base: Intl.NumberFormatOptions = compact
      ? { notation: 'compact', maximumFractionDigits: 1, signDisplay }
      : decimals
        ? { signDisplay } // the currency's own minor-unit digits (2 for KES, 0 for JPY)
        : { minimumFractionDigits: 0, maximumFractionDigits: 0, signDisplay };
    try {
      f = { format: new Intl.NumberFormat(undefined, { style: 'currency', currency, ...base }), prefix: '' };
    } catch {
      f = { format: new Intl.NumberFormat(undefined, base), prefix: `${currency} ` };
    }
    cache.set(key, f);
  }
  return f;
}

export function formatMoney(
  minor: Minor,
  currency: string,
  showDecimals: boolean,
  opts: MoneyFormatOptions = {},
): string {
  const decimals = opts.decimals ?? showDecimals;
  const f = formatter(currency, decimals, !!opts.compact, opts.sign ?? 'auto');
  return f.prefix + f.format.format(minor / 100);
}

const axisFormat = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });

/** Compact number without a currency symbol, for chart axes: 0, 500, 12K, 1.2M. */
export function formatAxis(minor: Minor): string {
  return axisFormat.format(minor / 100);
}

/**
 * Parse user input such as "1,234.50" or "1234,5" into minor units.
 * Returns null for anything that is not a positive amount.
 */
export function parseAmount(input: string): Minor | null {
  let s = input.trim().replace(/[\s'_]/g, '');
  if (!s) return null;
  // Treat a trailing ",dd" or ",d" as a decimal comma when there is no dot.
  if (!s.includes('.') && /,\d{1,2}$/.test(s)) s = s.replace(/,(\d{1,2})$/, '.$1');
  s = s.replace(/,/g, '');
  if (!/^\d*\.?\d*$/.test(s)) return null;
  const value = Number(s);
  if (!Number.isFinite(value) || value <= 0) return null;
  const minor = Math.round(value * 100);
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

/** Minor units back to an editable string: 123450 -> "1234.5". */
export function toInputValue(minor: Minor): string {
  if (!minor) return '';
  return (minor / 100).toFixed(2).replace(/\.?0+$/, '');
}

export const COMMON_CURRENCIES = [
  'USD', 'EUR', 'GBP', 'KES', 'NGN', 'UGX', 'TZS', 'RWF', 'ZAR', 'GHS', 'ZMW', 'MWK', 'ETB',
  'XOF', 'EGP', 'MAD', 'INR', 'CAD', 'AUD', 'JPY', 'CNY', 'BRL', 'AED', 'CHF',
];

export function allCurrencies(): string[] {
  try {
    const list = Intl.supportedValuesOf('currency');
    return [...COMMON_CURRENCIES, ...list.filter((c) => !COMMON_CURRENCIES.includes(c))];
  } catch {
    return COMMON_CURRENCIES;
  }
}

export function currencyName(code: string): string {
  try {
    return new Intl.DisplayNames(undefined, { type: 'currency' }).of(code) ?? code;
  } catch {
    return code;
  }
}

const REGION_CURRENCY: Record<string, string> = {
  US: 'USD', GB: 'GBP', KE: 'KES', NG: 'NGN', UG: 'UGX', TZ: 'TZS', RW: 'RWF', ZA: 'ZAR', GH: 'GHS',
  ZM: 'ZMW', MW: 'MWK', ET: 'ETB', EG: 'EGP', MA: 'MAD', SN: 'XOF', CI: 'XOF', IN: 'INR', CA: 'CAD',
  AU: 'AUD', JP: 'JPY', CN: 'CNY', BR: 'BRL', AE: 'AED', CH: 'CHF', DE: 'EUR', FR: 'EUR', ES: 'EUR',
  IT: 'EUR', NL: 'EUR', BE: 'EUR', IE: 'EUR', PT: 'EUR', AT: 'EUR', FI: 'EUR', GR: 'EUR',
};

/**
 * Currencies where everyday prices rarely use the minor unit, so decimals
 * are hidden by default to keep amounts readable.
 */
const WHOLE_UNIT_CURRENCIES = new Set(['KES', 'NGN', 'UGX', 'TZS', 'RWF', 'MWK', 'ETB', 'XOF', 'ZMW', 'INR', 'JPY', 'EGP']);

export const prefersWholeUnits = (currency: string) => WHOLE_UNIT_CURRENCIES.has(currency);

/** Best guess at the user's currency from the browser locale (e.g. en-KE -> KES). */
export function guessCurrency(): string {
  try {
    const region = new Intl.Locale(navigator.language).maximize().region;
    return (region && REGION_CURRENCY[region]) || 'USD';
  } catch {
    return 'USD';
  }
}

/* -------------------------------------------------------------------------- */
/* Typing amounts with thousands separators                                   */
/* -------------------------------------------------------------------------- */

/**
 * Clean what the user typed into a raw amount string: digits, at most one
 * dot (the decimal point) with up to 2 decimals, an optional leading minus.
 * Commas are always treated as thousands separators and dropped.
 */
export function cleanTyped(input: string, allowNegative = false): string {
  const negative = allowNegative && input.trim().startsWith('-');
  let s = input.replace(/[^\d.]/g, '');
  const dot = s.indexOf('.');
  if (dot >= 0) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '').slice(0, 2);
  s = s.replace(/^0+(?=\d)/, '');
  return (negative ? '-' : '') + s;
}

/** "1234567.5" -> "1,234,567.5" for display while typing (keeps a trailing dot). */
export function groupTyped(raw: string): string {
  const negative = raw.startsWith('-');
  const body = negative ? raw.slice(1) : raw;
  const [int, dec] = body.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (negative ? '-' : '') + grouped + (dec !== undefined ? `.${dec}` : '');
}
