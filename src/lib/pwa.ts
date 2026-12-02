import { useSyncExternalStore } from 'react';
import { isNativeApp } from './native';

// Installable-app plumbing: service worker registration, "new version" detection
// and the browser's install prompt, exposed to React as a tiny external store.

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaState {
  /** A new version has downloaded and is waiting for the user to accept it. */
  updateReady: boolean;
  /** Chrome/Edge/Android offered to install; call install() to show their dialog. */
  canInstall: boolean;
  /** Running as an installed app (home-screen icon). */
  installed: boolean;
}

let state: PwaState = {
  updateReady: false,
  canInstall: false,
  installed: isNativeApp() || (typeof window !== 'undefined' && window.matchMedia('(display-mode: standalone)').matches),
};
let waiting: ServiceWorker | null = null;
let installEvent: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<PwaState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function usePwa(): PwaState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** Switch to the downloaded version; the page reloads once the new worker takes over. */
export function applyUpdate() {
  if (!waiting) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
  waiting.postMessage('skip-waiting');
}

export async function install(): Promise<boolean> {
  if (!installEvent) return false;
  await installEvent.prompt();
  const { outcome } = await installEvent.userChoice;
  installEvent = null;
  set({ canInstall: false, installed: outcome === 'accepted' });
  return outcome === 'accepted';
}

/** True on iPhone/iPad, where installing is a manual Share → Add to Home Screen step. */
export const isIos = () =>
  !/android/i.test(navigator.userAgent) &&
  // iPadOS reports itself as a Mac, so a touch-capable "Mac" is an iPad.
  (/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

export function registerPwa() {
  if (isNativeApp()) {
    // The APK ships every file and updates by installing a new APK. A service worker would
    // keep serving the previous version's cached files after an update, so never register
    // one, and remove any an earlier build may have left behind.
    navigator.serviceWorker?.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
    globalThis.caches?.keys().then((keys) => keys.filter((k) => k.startsWith('my-wallet-')).forEach((k) => caches.delete(k))).catch(() => {});
    return;
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // keep it for our own Install button instead of the browser's mini-bar
    installEvent = e as InstallPromptEvent;
    set({ canInstall: true });
  });
  window.addEventListener('appinstalled', () => set({ canInstall: false, installed: true }));

  // Development builds are served by Vite and change constantly; only production is cached.
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      const track = (worker: ServiceWorker | null) => {
        if (!worker) return;
        const ready = () => {
          // Only an update counts: on the very first install there is no controller yet.
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            waiting = worker;
            set({ updateReady: true });
          }
        };
        ready();
        worker.addEventListener('statechange', ready);
      };
      track(reg.waiting);
      reg.addEventListener('updatefound', () => track(reg.installing));
      // Installed apps can stay open for days; look for a new version every hour and on return.
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && reg.update().catch(() => {}));
    } catch (err) {
      console.warn('Offline support unavailable', err);
    }
  });
}
