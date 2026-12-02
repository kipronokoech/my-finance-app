import { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { backupDue, snooze, snoozed } from '../lib/backup';
import { exportBackup } from '../lib/io';
import { useStore } from '../lib/store';
import { useToast } from './feedback';

/** Download a backup file and remember when, so reminders can count from it. */
export function useExportBackup() {
  const { getSnapshot, dispatch } = useStore();
  const toast = useToast();
  return async () => {
    // The file records its own export time, so restoring it does not bring the reminder back.
    const snapshot = getSnapshot();
    const lastBackupAt = Date.now();
    exportBackup({ ...snapshot, settings: { ...snapshot.settings, lastBackupAt } });
    if (await dispatch({ type: 'settings/update', patch: { lastBackupAt } })) toast('Backup downloaded');
  };
}

/** Overview banner when the last backup is older than the chosen reminder interval. */
export function BackupReminder() {
  const { state } = useStore();
  const exportNow = useExportBackup();
  const [hidden, setHidden] = useState(snoozed);
  const due = backupDue(state);
  if (!due || hidden) return null;
  return (
    <div className="callout warn backup-reminder" role="status">
      <ShieldAlert size={18} />
      <span style={{ flex: 1 }}>
        {due.never ? (
          <>
            <strong>You haven't backed up yet.</strong> Your wallet lives only in this browser; a backup file lets you restore it if
            the browser data is cleared or the device is lost.
          </>
        ) : (
          <>
            <strong>Last backup was {due.days} days ago.</strong> Download a fresh one so recent changes are safe.
          </>
        )}
      </span>
      <span className="row" style={{ gap: 6 }}>
        <button type="button" className="btn sm primary" onClick={exportNow}>
          Back up now
        </button>
        <button
          type="button"
          className="btn sm ghost"
          onClick={() => {
            snooze();
            setHidden(true);
          }}
        >
          Later
        </button>
      </span>
    </div>
  );
}
