import type { AppState } from './types';
import type { Action } from './reducer';
import { reducer } from './reducer';
import { normaliseState } from './validation';
import { assertFresh, readWallet } from './walletRepository';

export const DATABASE_NAME = 'my-wallet';
const STORE = 'wallet';
const KEY = 'current';
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Close older wallet tabs and retry.'));
  });
}
/** Browser-native read/write transactions serialize across tabs, including WebKit. */
export async function transactWallet(action?: Action, expected?: AppState): Promise<AppState> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, action ? 'readwrite' : 'readonly');
    const store = transaction.objectStore(STORE);
    let result: AppState;
    let failure: unknown;
    const request = store.get(KEY);
    request.onsuccess = () => {
      try {
        // Migration reads but never deletes/overwrites the original browser snapshot.
        const current = request.result === undefined ? readWallet(localStorage) : normaliseState(request.result);
        if (action) {
          assertFresh(expected!, current, action);
          result = normaliseState(reducer(current, action));
          store.put(result, KEY);
        } else result = current;
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
    transaction.oncomplete = () => {
      db.close();
      if (action?.type === 'state/replace' && !result.settings.onboarded && !result.accounts.length && !result.transactions.length) {
        try { localStorage.removeItem('my-wallet:v1'); } catch { /* authoritative empty wallet is already committed */ }
      }
      resolve(result);
    };
    transaction.onabort = transaction.onerror = () => {
      db.close(); reject(failure ?? transaction.error ?? new Error('Wallet storage failed.'));
    };
  });
}

/** Export even malformed canonical records without attempting to migrate or repair them. */
export async function recoveryBytes(): Promise<string | null> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE).objectStore(STORE).get(KEY);
      request.onsuccess = () => { db.close(); resolve(request.result === undefined ? localStorage.getItem('my-wallet:v1') : JSON.stringify(request.result, null, 2)); };
      request.onerror = () => { db.close(); reject(request.error); };
    });
  } catch { try { return localStorage.getItem('my-wallet:v1'); } catch { return null; } }
}
