import { emptyState } from './defaults';
import type { AppState } from './types';

function requireValue(ok: unknown, path: string): asserts ok {
  if (!ok) throw new Error(`Invalid wallet data: ${path}.`);
}
function record(value: unknown, path: string): asserts value is Record<string, unknown> {
  requireValue(value !== null && typeof value === 'object' && !Array.isArray(value), path);
}
const text = (v: unknown) => typeof v === 'string';
const id = (v: unknown) => text(v) && (v as string).trim().length > 0;
const money = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v);
const positiveMoney = (v: unknown) => money(v) && (v as number) > 0;
const rate = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
const currency = (v: unknown) => typeof v === 'string' && /^[A-Z]{3}$/.test(v);
const timestamp = (v: unknown) => money(v) && (v as number) >= 0;
const color = (v: unknown) => money(v) && (v as number) >= 0 && (v as number) < 8;
const oneOf = (v: unknown, values: string[]) => typeof v === 'string' && values.includes(v);
export function validDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  return y >= 1000 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(y, m, 0).getDate();
}

/** Validate every record before it can replace a wallet. Never silently drop bad records. */
export function normaliseState(raw: unknown): AppState {
  record(raw, 'backup');
  requireValue(raw.version === undefined || raw.version === 1 || raw.version === 2, 'unsupported backup version');
  const legacy = raw.version !== 2;
  const saved = raw.settings ?? {};
  record(saved, 'settings');
  const defaults = emptyState();
  const settings = { ...defaults.settings, ...saved, baseCurrency: saved.baseCurrency ?? saved.currency ?? defaults.settings.baseCurrency };
  requireValue(text(settings.name) && currency(settings.baseCurrency) && oneOf(settings.theme, ['system', 'light', 'dark']), 'settings');
  for (const key of ['hideDecimals', 'privacy', 'onboarded'] as const) requireValue(typeof settings[key] === 'boolean', `settings.${key}`);
  requireValue(settings.lastBackupAt === undefined || timestamp(settings.lastBackupAt), 'settings.lastBackupAt');
  requireValue(Number.isInteger(settings.backupReminderDays) && settings.backupReminderDays >= 0 && settings.backupReminderDays <= 365, 'settings.backupReminderDays');
  const arrays = ['accounts', 'categories', 'transactions', 'currencies', 'templates', 'budgets', 'goals', 'recurring'] as const;
  const normalized: Record<string, unknown> = { version: 2, settings };
  for (const key of arrays) {
    const value = raw[key] ?? (legacy && key !== 'accounts' && key !== 'transactions' ? defaults[key] : undefined);
    requireValue(Array.isArray(value), key);
    const seen = new Set<unknown>();
    normalized[key] = value.map((item, index) => {
      record(item, `${key}[${index}]`);
      const identifier = key === 'currencies' ? item.code : key === 'budgets' ? item.categoryId : item.id;
      requireValue(id(identifier) && !seen.has(identifier), `${key} duplicate or missing identifier`);
      seen.add(identifier);
      return key === 'accounts' && legacy ? { ...item, currency: item.currency ?? settings.baseCurrency } : { ...item };
    });
  }
  // The cast is confined here; all fields and references are checked below.
  const s = normalized as unknown as AppState;
  const held = new Set([s.settings.baseCurrency]);
  for (const c of s.currencies) {
    requireValue(currency(c.code) && !held.has(c.code) && rate(c.rate) && timestamp(c.updatedAt) && oneOf(c.source, ['manual', 'online']), 'currency');
    held.add(c.code);
  }
  const accounts = new Map(s.accounts.map((a) => [a.id, a]));
  for (const a of s.accounts) requireValue(id(a.name) && oneOf(a.type, ['cash', 'bank', 'mobile', 'card', 'savings', 'investment', 'loan']) && held.has(a.currency) && money(a.openingBalance) && color(a.color) && typeof a.archived === 'boolean' && timestamp(a.createdAt), 'account');
  const categories = new Map(s.categories.map((c) => [c.id, c]));
  for (const c of s.categories) {
    requireValue(id(c.name) && oneOf(c.kind, ['income', 'expense']) && id(c.icon) && color(c.color), 'category');
    if (c.parentId !== undefined) {
      const parent = categories.get(c.parentId);
      requireValue(parent && parent.id !== c.id && !parent.parentId && parent.kind === c.kind, 'category parent');
    }
  }
  const categoryRef = (categoryId: string | undefined, kind: string) => categoryId === undefined || categories.get(categoryId)?.kind === kind;
  for (const t of [...s.transactions, ...s.templates]) {
    requireValue(oneOf(t.type, ['income', 'expense', 'transfer']) && accounts.has(t.accountId) && text(t.note), 'transaction or template');
    if (t.type === 'transfer') requireValue(t.toAccountId && accounts.has(t.toAccountId) && t.toAccountId !== t.accountId && t.categoryId === undefined, 'transfer accounts');
    else requireValue(t.toAccountId === undefined && categoryRef(t.categoryId, t.type), 'transaction category');
  }
  for (const t of s.transactions) {
    requireValue(positiveMoney(t.amount) && validDate(t.date) && timestamp(t.createdAt), 'transaction amount or date');
    requireValue(t.rate === undefined || rate(t.rate), 'transaction rate');
    requireValue(t.recurringId === undefined || id(t.recurringId), 'transaction recurring identifier');
    requireValue(t.importKey === undefined || id(t.importKey), 'transaction import key');
    if (t.type === 'transfer' && accounts.get(t.accountId)!.currency !== accounts.get(t.toAccountId!)!.currency) requireValue(positiveMoney(t.toAmount), 'exchange received amount');
    else requireValue(t.toAmount === undefined, 'unexpected received amount');
  }
  for (const t of s.templates) requireValue(id(t.name) && (t.amount === undefined || positiveMoney(t.amount)), 'template');
  for (const b of s.budgets) requireValue(positiveMoney(b.amount) && categories.get(b.categoryId)?.kind === 'expense' && !categories.get(b.categoryId)?.parentId, 'budget');
  for (const g of s.goals) {
    requireValue(id(g.name) && positiveMoney(g.target) && id(g.icon) && color(g.color) && timestamp(g.createdAt) && (g.deadline === undefined || validDate(g.deadline)) && Array.isArray(g.entries), 'goal');
    const entries = new Set<string>();
    for (const e of g.entries) {
      requireValue(e && id(e.id) && !entries.has(e.id) && validDate(e.date) && money(e.amount) && e.amount !== 0, 'goal entry');
      entries.add(e.id);
    }
    requireValue(money(g.entries.reduce((sum, e) => sum + e.amount, 0)), 'goal total exceeds safe precision');
  }
  for (const r of s.recurring) requireValue(id(r.name) && oneOf(r.type, ['income', 'expense']) && positiveMoney(r.amount) && accounts.has(r.accountId) && categoryRef(r.categoryId, r.type) && oneOf(r.frequency, ['weekly', 'monthly', 'yearly']) && money(r.anchorDay) && r.anchorDay >= 1 && r.anchorDay <= 31 && validDate(r.nextDate) && typeof r.active === 'boolean', 'recurring item');
  // Guard cumulative arithmetic, not just individual input amounts.
  const exposure = new Map(s.accounts.map((a) => [a.id, Math.abs(a.openingBalance)]));
  for (const t of s.transactions) {
    exposure.set(t.accountId, exposure.get(t.accountId)! + t.amount);
    if (t.toAccountId) exposure.set(t.toAccountId, exposure.get(t.toAccountId)! + (t.toAmount ?? t.amount));
  }
  requireValue([...exposure.values()].every(Number.isSafeInteger), 'account totals exceed safe precision');
  const rates = new Map(s.currencies.map((c) => [c.code, c.rate]));
  rates.set(s.settings.baseCurrency, 1);
  const valuedExposure = s.accounts.reduce((sum, a) => sum + Math.round(exposure.get(a.id)! * rates.get(a.currency)!), 0);
  requireValue(Number.isSafeInteger(valuedExposure), 'converted account totals exceed safe precision');
  const reportExposure = s.transactions.reduce((sum, t) => sum + Math.round(t.amount * (t.rate ?? rates.get(accounts.get(t.accountId)!.currency)!)), 0);
  requireValue(Number.isSafeInteger(reportExposure), 'converted transaction totals exceed safe precision');
  return s;
}
