import { sortTransactions } from './calc';
import { todayISO } from './dates';
import { buildRates, toLedger } from './fx';
import { isNativeApp, shareFileNatively } from './native';
import type { AppState, Transaction } from './types';

/**
 * Give the user a generated file: a normal download on the web, the share
 * sheet inside the APK. Resolves false only when the user backs out.
 */
export async function downloadFile(filename: string, content: string, mime: string): Promise<boolean> {
  if (isNativeApp()) return shareFileNatively(filename, content);
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export function exportBackup(state: AppState): Promise<boolean> {
  return downloadFile(`wallet-backup-${todayISO()}.json`, JSON.stringify(state, null, 2), 'application/json');
}

const csvCell = (s: string) => {
  // Prefix formula-like text so spreadsheets do not execute it (CSV
  // injection), but leave plain numbers such as "-12.50" alone.
  const isNumber = /^-?\d+(\.\d+)?$/.test(s);
  const safe = /^[=+\-@\t\r]/.test(s) && !isNumber ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function exportCsv(state: AppState, txs: Transaction[], filename = `transactions-${todayISO()}.csv`): Promise<boolean> {
  const base = state.settings.baseCurrency;
  const ledger = new Map(toLedger(state, buildRates(state)).map((t) => [t.id, t]));
  const cat = new Map(state.categories.map((c) => [c.id, c]));
  const acc = new Map(state.accounts.map((a) => [a.id, a]));
  const header = ['Date', 'Type', 'Amount', 'Currency', `Amount (${base})`, 'Account', 'To account', 'Received', 'Category', 'Sub-category', 'Note'];
  const money = (minor: number) => (minor / 100).toFixed(2);
  const rows = sortTransactions(txs).map((t) => {
    const c = t.categoryId ? cat.get(t.categoryId) : undefined;
    const parent = c?.parentId ? cat.get(c.parentId) : c;
    const sign = t.type === 'expense' ? -1 : 1;
    return [
      t.date,
      t.type,
      money(sign * t.amount),
      acc.get(t.accountId)?.currency ?? base,
      money(sign * (ledger.get(t.id)?.base ?? t.amount)),
      acc.get(t.accountId)?.name ?? '',
      t.toAccountId ? (acc.get(t.toAccountId)?.name ?? '') : '',
      t.toAmount !== undefined ? money(t.toAmount) : '',
      parent?.name ?? (t.type === 'transfer' ? '' : 'Uncategorized'),
      c?.parentId ? c.name : '',
      t.note,
    ];
  });
  const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
  return downloadFile(filename, '\uFEFF' + csv, 'text/csv;charset=utf-8');
}
