import { sortTransactions } from './calc';
import { todayISO } from './dates';
import type { AppState, Transaction } from './types';

/** Trigger a browser download of in-memory content. */
export function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportBackup(state: AppState) {
  downloadFile(`wallet-backup-${todayISO()}.json`, JSON.stringify(state, null, 2), 'application/json');
}

const csvCell = (s: string) => {
  // Prefix formula-like text so spreadsheets do not execute it (CSV
  // injection), but leave plain numbers such as "-12.50" alone.
  const isNumber = /^-?\d+(\.\d+)?$/.test(s);
  const safe = /^[=+\-@\t\r]/.test(s) && !isNumber ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function exportCsv(state: AppState, txs: Transaction[], filename = `transactions-${todayISO()}.csv`) {
  const cat = new Map(state.categories.map((c) => [c.id, c.name]));
  const acc = new Map(state.accounts.map((a) => [a.id, a.name]));
  const header = ['Date', 'Type', 'Amount', 'Currency', 'Account', 'To account', 'Category', 'Note'];
  const rows = sortTransactions(txs).map((t) => [
    t.date,
    t.type,
    ((t.type === 'expense' ? -t.amount : t.amount) / 100).toFixed(2),
    state.settings.currency,
    acc.get(t.accountId) ?? '',
    t.toAccountId ? acc.get(t.toAccountId) ?? '' : '',
    t.categoryId ? cat.get(t.categoryId) ?? '' : t.type === 'transfer' ? '' : 'Uncategorized',
    t.note,
  ]);
  const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
  downloadFile(filename, '\uFEFF' + csv, 'text/csv;charset=utf-8');
}
