import { createContext } from 'react';
import type { Action } from './store';
import type { AppState } from './types';

export interface StoreValue {
  state: AppState;
  getSnapshot: () => AppState;
  dispatch: (action: Action, expected?: AppState) => Promise<boolean>;
  /** False when the last validated IndexedDB commit failed (e.g. storage full or blocked). */
  saveOk: boolean;
}

/**
 * Kept in its own module so editing store.tsx during development does not
 * recreate the context (which would orphan every consumer on hot reload).
 */
export const StoreContext = createContext<StoreValue | null>(null);
