import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Modal } from './ui';

/* -------------------------------------------------------------------------- */
/* Toasts                                                                     */
/* -------------------------------------------------------------------------- */

interface Toast {
  id: number;
  message: string;
  action?: { label: string; run: () => void };
}

type ShowToast = (message: string, action?: Toast['action']) => void;

const ToastContext = createContext<ShowToast>(() => {});

/** Undo toasts stay long enough to notice a slip; hovering or focusing one pauses it. */
const TOAST_MS = { plain: 3500, undo: 10_000 };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((ts) => ts.filter((t) => t.id !== id));
  }, []);

  const schedule = useCallback(
    (id: number, ms: number) => {
      clearTimeout(timers.current.get(id));
      timers.current.set(id, setTimeout(() => dismiss(id), ms));
    },
    [dismiss],
  );

  const show = useCallback<ShowToast>(
    (message, action) => {
      const id = nextId.current++;
      setToasts((ts) => [...ts.slice(-2), { id, message, action }]);
      schedule(id, action ? TOAST_MS.undo : TOAST_MS.plain);
    },
    [schedule],
  );

  const pause = (id: number) => clearTimeout(timers.current.get(id));
  const resume = (t: Toast) => schedule(t.id, t.action ? 4000 : 2000);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="toast"
            onMouseEnter={() => pause(t.id)}
            onMouseLeave={() => resume(t)}
            onFocus={() => pause(t.id)}
            onBlur={() => resume(t)}
          >
            <span>{t.message}</span>
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action!.run();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

/* -------------------------------------------------------------------------- */
/* Confirm dialog (promise based, replaces window.confirm)                    */
/* -------------------------------------------------------------------------- */

interface ConfirmOptions {
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
}

type Confirm = (opts: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Confirm>(async () => false);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);

  const confirm = useCallback<Confirm>(
    (opts) => new Promise<boolean>((resolve) => setPending({ ...opts, resolve })),
    [],
  );

  const close = (result: boolean) => {
    pending?.resolve(result);
    setPending(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {pending && (
        <Modal
          size="sm"
          title={pending.title}
          onClose={() => close(false)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => close(false)}>
                Cancel
              </button>
              <button type="button" className={`btn ${pending.danger ? 'danger solid' : 'primary'}`} onClick={() => close(true)}>
                {pending.confirmLabel ?? 'Confirm'}
              </button>
            </>
          }
        >
          <div className="secondary">{pending.message}</div>
        </Modal>
      )}
    </ConfirmContext.Provider>
  );
}

export const useConfirm = () => useContext(ConfirmContext);
