import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type InputHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, Ellipsis, X, type LucideIcon } from 'lucide-react';
import { addMonths, formatMonth } from '../lib/dates';
import { iconFor } from '../lib/icons';
import { useMoney } from '../lib/store';
import { cleanTyped, groupTyped, type MoneyFormatOptions } from '../lib/money';
import type { MonthKey } from '../lib/types';

/* -------------------------------------------------------------------------- */
/* Money                                                                      */
/* -------------------------------------------------------------------------- */

interface MoneyProps extends MoneyFormatOptions {
  value: number;
  /** Colour by meaning: 'auto' tints positives green and negatives red. */
  tone?: 'none' | 'auto' | 'pos' | 'neg';
  className?: string;
}

/** Every amount on screen goes through this, so privacy mode can blur it. */
export function Money({ value, tone = 'none', className = '', ...opts }: MoneyProps) {
  const fmt = useMoney();
  const toneClass =
    tone === 'pos' ? 'pos' : tone === 'neg' ? 'neg' : tone === 'auto' ? (value > 0 ? 'pos' : value < 0 ? 'neg' : '') : '';
  return <span className={`money tnum ${toneClass} ${className}`}>{fmt(value, opts)}</span>;
}

/* -------------------------------------------------------------------------- */
/* Icon chip                                                                  */
/* -------------------------------------------------------------------------- */

export function ChipIcon({
  icon,
  color,
  size = 'md',
  neutral,
}: {
  icon: string | LucideIcon;
  color?: number;
  size?: 'sm' | 'md' | 'lg';
  neutral?: boolean;
}) {
  const Icon = typeof icon === 'string' ? iconFor(icon) : icon;
  const px = size === 'sm' ? 15 : size === 'lg' ? 22 : 18;
  return (
    <span
      className={`chip-icon ${size === 'md' ? '' : size} ${neutral ? 'neutral' : ''}`}
      style={color !== undefined ? ({ '--tint': `var(--c-${color % 8})` } as CSSProperties) : undefined}
      aria-hidden
    >
      <Icon size={px} strokeWidth={2} />
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Modal                                                                      */
/* -------------------------------------------------------------------------- */

interface ModalProps {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md';
  /** Submit handler: the body becomes a form so Enter submits. */
  onSubmit?: () => void | Promise<unknown>;
}

/** Open modals, innermost last. Only the top one reacts to Escape. */
const modalStack: string[] = [];

export function Modal({ title, onClose, children, footer, size = 'md', onSubmit }: ModalProps) {
  const titleId = useId();
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    modalStack.push(titleId);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && modalStack[modalStack.length - 1] === titleId) {
        const focusable = [...(panelRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]') ?? [])].filter((el) => el.getClientRects().length > 0);
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
      // A confirm dialog opened over a form must not close the form too.
      if (e.key === 'Escape' && modalStack[modalStack.length - 1] === titleId) {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';

    // Focus the first field, unless something inside already took focus (autoFocus).
    requestAnimationFrame(() => {
      if (!panelRef.current?.contains(document.activeElement)) {
        panelRef.current?.querySelector<HTMLElement>('input, select, textarea, button:not(.btn-close)')?.focus();
      }
    });

    return () => {
      modalStack.splice(modalStack.indexOf(titleId), 1);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previouslyFocused?.focus?.();
    };
  }, [titleId]);

  const content = (
    <>
      <div className="modal-header">
        <h2 className="modal-title" id={titleId}>
          {title}
        </h2>
        <button type="button" className="btn ghost icon sm btn-close" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>
      <div className="modal-body">{children}</div>
      {footer && <div className="modal-footer">{footer}</div>}
    </>
  );

  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panelRef} className={`modal ${size}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        {onSubmit ? (
          <form
            style={{ display: 'contents' }}
            onSubmit={async (e) => {
              e.preventDefault();
              if (submitting.current) return;
              submitting.current = true;
              setBusy(true);
              try { await onSubmit(); } finally { submitting.current = false; setBusy(false); }
            }}
            aria-busy={busy}
          >
            <fieldset disabled={busy} style={{ display: 'contents' }}>{content}</fieldset>
          </form>
        ) : (
          content
        )}
      </div>
    </div>,
    document.body,
  );
}

/* -------------------------------------------------------------------------- */
/* Form controls                                                              */
/* -------------------------------------------------------------------------- */

export function Field({
  label,
  hint,
  error,
  children,
  full,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  full?: boolean;
}) {
  return (
    <label className={`field ${full ? 'full' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  block,
  label,
}: {
  value: T;
  options: { value: T; label: string; disabled?: boolean; title?: string }[];
  onChange: (v: T) => void;
  block?: boolean;
  label: string;
}) {
  return (
    <div className={`segmented ${block ? 'block' : ''}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          disabled={o.disabled}
          title={o.title}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      className="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
    />
  );
}

/**
 * Amount field that shows thousands separators as you type ("1,250,000").
 * `value` and `onChange` use the raw string without separators ("1250000"),
 * so callers parse it exactly as before. The caret is kept on the same digit
 * when separators are inserted or removed.
 */
export function NumberInput({
  value,
  onChange,
  allowNegative,
  ...rest
}: { value: string; onChange: (raw: string) => void; allowNegative?: boolean } & Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'type'
>) {
  const ref = useRef<HTMLInputElement>(null);
  // How many significant characters (not separators) sit before the caret.
  const caret = useRef<number | null>(null);
  const display = groupTyped(value);

  useLayoutEffect(() => {
    const el = ref.current;
    if (caret.current === null || !el || document.activeElement !== el) return;
    let pos = 0;
    for (let seen = 0; pos < display.length && seen < caret.current; pos++) if (display[pos] !== ',') seen++;
    el.setSelectionRange(pos, pos);
    caret.current = null;
  });

  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={display}
      onChange={(e) => {
        const el = e.target;
        const upto = el.value.slice(0, el.selectionStart ?? el.value.length);
        const raw = cleanTyped(el.value, allowNegative);
        caret.current = Math.min(upto.replace(/[^\d.-]/g, '').length, raw.length);
        onChange(raw);
      }}
    />
  );
}

export function AmountInput({
  value,
  onChange,
  currency,
  autoFocus,
  invalid,
  label = 'Amount',
}: {
  value: string;
  onChange: (v: string) => void;
  currency: string;
  autoFocus?: boolean;
  invalid?: boolean;
  label?: string;
}) {
  return (
    <div className="amount-input" aria-invalid={invalid}>
      <span className="code">{currency}</span>
      <NumberInput placeholder="0" aria-label={label} value={value} autoFocus={autoFocus} onChange={onChange} />
    </div>
  );
}

/** Small "more actions" menu behind a ⋯ button. */
export function Menu({
  label,
  items,
}: {
  label: string;
  items: { label: string; icon?: LucideIcon; onSelect: () => void; danger?: boolean }[];
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div className="menu" ref={ref}>
      <button
        type="button"
        className="btn ghost icon sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        <Ellipsis size={17} />
      </button>
      {open && (
        <div className="menu-pop" role="menu">
          {items.map(({ label: l, icon: Icon, onSelect, danger }) => (
            <button
              key={l}
              type="button"
              role="menuitem"
              className={danger ? 'danger' : ''}
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                onSelect();
              }}
            >
              {Icon && <Icon size={15} />}
              {l}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ColorPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="swatches" role="group" aria-label="Colour">
      {Array.from({ length: 8 }, (_, i) => (
        <button
          key={i}
          type="button"
          className="swatch"
          aria-label={`Colour ${i + 1}`}
          aria-pressed={value === i}
          style={{ '--sw': `var(--c-${i})` } as CSSProperties}
          onClick={() => onChange(i)}
        />
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Month switcher                                                             */
/* -------------------------------------------------------------------------- */

export function MonthSwitcher({ month, onChange, max }: { month: MonthKey; onChange: (m: MonthKey) => void; max?: MonthKey }) {
  return (
    <div className="month-switcher">
      <button type="button" onClick={() => onChange(addMonths(month, -1))} aria-label="Previous month">
        <ChevronLeft size={18} />
      </button>
      <span className="label" aria-live="polite">
        {formatMonth(month)}
      </span>
      <button
        type="button"
        onClick={() => onChange(addMonths(month, 1))}
        disabled={max !== undefined && month >= max}
        aria-label="Next month"
      >
        <ChevronRight size={18} />
      </button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Meter                                                                      */
/* -------------------------------------------------------------------------- */

export function Meter({
  pct,
  tone = 'ok',
  marker,
  thick,
  label,
}: {
  pct: number;
  tone?: 'ok' | 'warning' | 'over' | 'done';
  /** 0-1 position of a "today" tick. */
  marker?: number | null;
  thick?: boolean;
  label: string;
}) {
  const width = `${Math.max(0, Math.min(pct, 1)) * 100}%`;
  return (
    <div className="meter-wrap">
      <div
        className={`meter ${tone === 'ok' ? '' : tone} ${thick ? 'thick' : ''}`}
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct * 100)}
      >
        <span style={{ width }} />
      </div>
      {marker != null && marker > 0 && marker < 1 && (
        <span className="meter-today" style={{ left: `calc(${marker * 100}% - 1px)` }} title="Today" />
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Delta vs previous period                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Signed change against a named period. `upIsGood` decides the colour, and
 * the arrow + words carry the meaning so colour is never the only signal.
 */
export function Delta({ current, previous, upIsGood, period }: { current: number; previous: number; upIsGood: boolean; period: string }) {
  if (previous === 0) {
    return <span className="delta flat">{current === 0 ? `Same as ${period}` : `Nothing at ${period}`}</span>;
  }
  const change = (current - previous) / Math.abs(previous);
  const pct = Math.round(Math.abs(change) * 100);
  if (pct === 0) return <span className="delta flat">Same as {period}</span>;
  const up = change > 0;
  const good = up === upIsGood;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`delta ${good ? 'good' : 'bad'}`}>
      <Icon size={14} strokeWidth={2.4} aria-hidden />
      {pct}% {up ? 'more' : 'less'} than {period}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Empty state                                                                */
/* -------------------------------------------------------------------------- */

export function Empty({
  icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <ChipIcon icon={icon} size="lg" neutral />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}
