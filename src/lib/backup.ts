import type { AppState } from './types';

const DAY = 86_400_000;
const SNOOZE_KEY = 'my-wallet:backup-snooze';

/**
 * Days since the data was last safe in a backup file, or null when no
 * reminder is due. A wallet that has never been exported counts from its
 * oldest transaction, so a brand-new wallet is not nagged straight away.
 */
export function backupDue(state: AppState, now = Date.now()): { days: number; never: boolean } | null {
  const { backupReminderDays: every, lastBackupAt } = state.settings;
  if (!every || state.transactions.length === 0) return null;
  const since = lastBackupAt ?? Math.min(...state.transactions.map((t) => t.createdAt));
  const days = Math.floor((now - since) / DAY);
  return days >= every ? { days, never: lastBackupAt === undefined } : null;
}

/** "Later" hides the reminder on this device for a few days. Per device, so kept out of the wallet. */
export function snoozed(now = Date.now()): boolean {
  try {
    return Number(localStorage.getItem(SNOOZE_KEY) ?? 0) > now;
  } catch {
    return false;
  }
}

export function snooze(days = 3, now = Date.now()) {
  try {
    localStorage.setItem(SNOOZE_KEY, String(now + days * DAY));
  } catch {
    /* storage blocked: the reminder simply shows again next time */
  }
}
