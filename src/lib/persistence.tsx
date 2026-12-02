import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { downloadFile } from './io';
import { StoreContext } from './storeContext';
import type { Action } from './reducer';
import type { AppState } from './types';
import { transactWallet, recoveryBytes } from './indexedDbRepository';
export { STORAGE_KEY } from './walletRepository';

export function StoreProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [raw, setRaw] = useState<string | null>(null);
  const [state, setState] = useState<AppState | null>(null);
  const current = useRef(state);
  // A failed save and a failed background re-read need different advice, so they are tracked separately.
  const [error, setError] = useState<{ kind: 'save' | 'read'; message: string } | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const queue = useRef(Promise.resolve());
  const dispatch = useCallback((action: Action, expectedState?: AppState): Promise<boolean> => {
    if (!current.current) return Promise.resolve(false);
    const result = queue.current.then(async () => {
      try {
        // Without an explicit snapshot (forms pass one), compare against the latest state this
        // tab knows about, read when the action runs. A closure's render-time state would be
        // stale for actions fired later, such as Undo from a toast.
        const next = await transactWallet(action, expectedState ?? current.current!);
        current.current = next;
        setState(next);
        setError(null);
        channel.current?.postMessage('changed');
        return true;
      } catch (err) {
        setError({ kind: 'save', message: err instanceof Error ? err.message : 'Saving failed.' });
        return false;
      }
    });
    queue.current = result.then(() => undefined);
    return result;
  }, []);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const latest = await transactWallet();
        if (active) {
          current.current = latest;
          setState(latest);
          setError((e) => (e?.kind === 'read' ? null : e));
        }
      } catch (err) {
        if (active) {
          setError({ kind: 'read', message: err instanceof Error ? err.message : 'Saved data could not be read.' });
          setRaw(await recoveryBytes());
        }
      } finally { if (active) setLoading(false); }
    };
    void refresh();
    const broadcast = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('my-wallet-updates') : null;
    channel.current = broadcast;
    if (broadcast) broadcast.onmessage = () => { void refresh(); };
    const focus = () => { void refresh(); };
    window.addEventListener('focus', focus);
    return () => { active = false; broadcast?.close(); window.removeEventListener('focus', focus); };
  }, []);
  const value = useMemo(() => state ? { state, dispatch, getSnapshot: () => current.current!, saveOk: !error } : null, [state, dispatch, error]);
  if (loading) return <main className="card" role="status">Loading your wallet…</main>;
  if (!value) return (
    <main className="card" style={{ maxWidth: 640, margin: '48px auto', padding: 24 }}>
      <h1>Your saved wallet needs attention</h1>
      <p role="alert">{error?.message}</p>
      <p>Your saved data has not been changed. Download the original data for recovery, then retry after correcting the storage problem.</p>
      {raw !== null && <button className="btn" onClick={() => void downloadFile('wallet-recovery.json', raw!, 'application/json')}>Download original data</button>}
      <button className="btn" onClick={() => location.reload()}>Retry loading</button>
    </main>
  );
  return <StoreContext.Provider value={value}>
    {error && <div className="callout warn" role="alert" style={{ position: 'sticky', top: 0, zIndex: 2000 }}>
      {error.kind === 'save' ? (
        <span><strong>Change not saved.</strong> {error.message} Your last saved wallet is intact; try again.</span>
      ) : (
        <span><strong>Couldn't refresh your wallet.</strong> {error.message} You are seeing the last copy that loaded; nothing was changed.</span>
      )}
      <button className="btn" onClick={() => setError(null)}>Dismiss</button>
    </div>}
    {children}
  </StoreContext.Provider>;
}
