import { beforeEach, describe, expect, it } from 'vitest';
import { backupDue, snooze, snoozed } from '../src/lib/backup';
import { emptyState } from '../src/lib/defaults';
import { normaliseState } from '../src/lib/validation';
import type { AppState } from '../src/lib/types';

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;

function withTransaction(createdAt: number, settings: Partial<AppState['settings']> = {}): AppState {
  const s = emptyState();
  s.settings = { ...s.settings, ...settings };
  s.accounts = [{ id: 'a', name: 'Cash', type: 'cash', currency: 'USD', openingBalance: 0, color: 0, archived: false, createdAt: 1 }];
  s.transactions = [{ id: 't', type: 'expense', amount: 100, date: '2027-01-01', accountId: 'a', note: '', createdAt }];
  return s;
}

describe('backup reminders', () => {
  beforeEach(() => localStorage.clear());

  it('never reminds an empty wallet or when reminders are off', () => {
    expect(backupDue(emptyState(), NOW)).toBeNull();
    expect(backupDue(withTransaction(NOW - 100 * DAY, { backupReminderDays: 0 }), NOW)).toBeNull();
  });

  it('counts a never-exported wallet from its oldest transaction', () => {
    expect(backupDue(withTransaction(NOW - 13 * DAY), NOW)).toBeNull();
    expect(backupDue(withTransaction(NOW - 14 * DAY), NOW)).toEqual({ days: 14, never: true });
  });

  it('counts from the last export once there is one', () => {
    const s = withTransaction(NOW - 100 * DAY, { lastBackupAt: NOW - 6 * DAY, backupReminderDays: 7 });
    expect(backupDue(s, NOW)).toBeNull();
    expect(backupDue(s, NOW + DAY)).toEqual({ days: 7, never: false });
  });

  it('snooze hides the reminder for a few days on this device', () => {
    expect(snoozed(NOW)).toBe(false);
    snooze(3, NOW);
    expect(snoozed(NOW + 2 * DAY)).toBe(true);
    expect(snoozed(NOW + 3 * DAY + 1)).toBe(false);
  });

  it('validates the new settings and keeps older backups loading', () => {
    const s = withTransaction(1, { lastBackupAt: NOW });
    expect(normaliseState(JSON.parse(JSON.stringify(s))).settings.lastBackupAt).toBe(NOW);
    const { backupReminderDays: _, ...older } = s.settings;
    expect(normaliseState({ ...s, settings: older }).settings.backupReminderDays).toBe(14);
    expect(() => normaliseState({ ...s, settings: { ...s.settings, backupReminderDays: -1 } })).toThrow();
    expect(() => normaliseState({ ...s, settings: { ...s.settings, lastBackupAt: 'yesterday' } })).toThrow();
  });
});
