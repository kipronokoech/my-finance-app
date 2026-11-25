import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRightLeft, Trash2, TriangleAlert } from 'lucide-react';
import { projectBalance, sortTransactions, type Projection } from '../lib/calc';
import { uid } from '../lib/defaults';
import { convert, formatRate } from '../lib/fx';
import { parseAmount, toInputValue } from '../lib/money';
import { navigate } from '../lib/router';
import { newTransaction, useLookups, useMoney, useRates, useStore, useFormStore } from '../lib/store';
import type { Template, Transaction, TxType } from '../lib/types';
import { CategoryPicker, useCategoryLabel } from './CategoryPicker';
import { useToast } from './feedback';
import { useOverdraftGuard } from './overdraft';
import { AmountInput, Field, Modal, Segmented } from './ui';

/* -------------------------------------------------------------------------- */
/* Context: open the transaction editor from anywhere (FAB, shortcut, lists)   */
/* -------------------------------------------------------------------------- */

type OpenTx = (tx?: Partial<Transaction>) => void;
const EditorContext = createContext<OpenTx>(() => {});
export const useTxEditor = () => useContext(EditorContext);

/** Fields a template pre-fills in a new transaction. */
export function draftFromTemplate(t: Template): Partial<Transaction> {
  return {
    type: t.type,
    amount: t.amount ?? 0,
    accountId: t.accountId,
    toAccountId: t.toAccountId,
    categoryId: t.categoryId,
    note: t.note,
  };
}

export function TxEditorProvider({ children }: { children: ReactNode }) {
  const { state } = useStore();
  const [draft, setDraft] = useState<Transaction | null>(null);
  const [formKey, setFormKey] = useState(0);

  const open = useCallback<OpenTx>(
    (tx) => {
      if (tx?.id) {
        const existing = state.transactions.find((t) => t.id === tx.id);
        if (existing) {
          setDraft(existing);
          setFormKey((k) => k + 1);
          return;
        }
      }
      // Default to the account used most recently, which is usually right.
      const last = sortTransactions(state.transactions).find((t) =>
        state.accounts.some((a) => a.id === t.accountId && !a.archived),
      );
      const fallback = state.accounts.find((a) => !a.archived);
      setDraft(newTransaction({ accountId: last?.accountId ?? fallback?.id ?? '', ...tx }));
      setFormKey((k) => k + 1);
    },
    [state.transactions, state.accounts],
  );

  return (
    <EditorContext.Provider value={open}>
      {children}
      {draft && (
        <TransactionForm
          key={formKey}
          initial={draft}
          onClose={() => setDraft(null)}
          onSaveAndNew={(prev) => {
            setDraft(newTransaction({ type: prev.type, accountId: prev.accountId, date: prev.date }));
            setFormKey((k) => k + 1);
          }}
        />
      )}
    </EditorContext.Provider>
  );
}

/* -------------------------------------------------------------------------- */
/* Form                                                                       */
/* -------------------------------------------------------------------------- */

const TYPE_OPTIONS: { value: TxType; label: string }[] = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfer' },
];

function TransactionForm({
  initial,
  onClose,
  onSaveAndNew,
}: {
  initial: Transaction;
  onClose: () => void;
  onSaveAndNew: (saved: Transaction) => void;
}) {
  const { state, dispatch } = useFormStore();
  const { account } = useLookups();
  const rates = useRates();
  const fmt = useMoney();
  const toast = useToast();
  const categoryLabel = useCategoryLabel();
  const guardOverdraft = useOverdraftGuard();
  const base = state.settings.baseCurrency;
  const isNew = !state.transactions.some((t) => t.id === initial.id);

  const [type, setType] = useState<TxType>(initial.type);
  const [amount, setAmount] = useState(toInputValue(initial.amount));
  const [categoryId, setCategoryId] = useState(initial.categoryId);
  const [accountId, setAccountId] = useState(initial.accountId);
  const [toAccountId, setToAccountId] = useState(initial.toAccountId ?? '');
  // Received amount for cross-currency transfers; follows today's rate until edited.
  const [received, setReceived] = useState(toInputValue(initial.toAmount ?? 0));
  const [receivedTouched, setReceivedTouched] = useState(initial.toAmount !== undefined);
  const [date, setDate] = useState(initial.date);
  const [note, setNote] = useState(initial.note);
  const saving = useRef(false);
  const [asTemplate, setAsTemplate] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const accounts = state.accounts.filter((a) => !a.archived || a.id === initial.accountId || a.id === initial.toAccountId);
  const fromCurrency = account.get(accountId)?.currency ?? base;
  const toCurrency = account.get(toAccountId)?.currency ?? base;
  const isExchange = type === 'transfer' && !!toAccountId && fromCurrency !== toCurrency;

  // Remember what each note was categorised as, so typing a familiar note
  // ("Supermarket") can pre-select its usual category.
  const noteMemory = useMemo(() => {
    const map = new Map<string, { note: string; categoryId?: string; type: TxType }>();
    for (const t of sortTransactions(state.transactions)) {
      const key = t.note.trim().toLowerCase();
      if (key && !map.has(key)) map.set(key, { note: t.note.trim(), categoryId: t.categoryId, type: t.type });
    }
    return map;
  }, [state.transactions]);

  const suggestions = useMemo(
    () => [...noteMemory.values()].filter((v) => v.type === type).slice(0, 60).map((v) => v.note),
    [noteMemory, type],
  );

  const parsed = parseAmount(amount);
  const autoReceived = parsed !== null && isExchange ? convert(parsed, fromCurrency, toCurrency, rates) : 0;
  const receivedValue = receivedTouched ? received : toInputValue(autoReceived);
  const parsedReceived = isExchange ? parseAmount(receivedValue) : null;

  // Keep the rate a transaction was first recorded at, unless it moves to an
  // account in another currency.
  const keepRate = !isNew && account.get(initial.accountId)?.currency === fromCurrency && initial.rate !== undefined;
  const rate = keepRate ? initial.rate : fromCurrency === base ? undefined : rates.get(fromCurrency);

  const errors = {
    amount: parsed === null ? 'Enter an amount greater than zero' : null,
    received: isExchange && parsedReceived === null ? 'Enter the amount that arrived' : null,
    account: !accountId ? 'Choose an account' : null,
    category: type !== 'transfer' && !categoryId ? 'Pick a category' : null,
    toAccount:
      type === 'transfer' && !toAccountId
        ? 'Choose where the money goes'
        : type === 'transfer' && toAccountId === accountId
          ? 'Pick a different account'
          : null,
    date: !date ? 'Choose a date' : null,
  };
  const valid = !Object.values(errors).some(Boolean);
  const show = (e: string | null) => (submitted ? e : null);

  const changeType = (t: TxType) => {
    setType(t);
    if (t === 'transfer') setCategoryId(undefined);
    else if (categoryId && state.categories.find((c) => c.id === categoryId)?.kind !== t) setCategoryId(undefined);
  };

  const onNoteChange = (value: string) => {
    setNote(value);
    const known = noteMemory.get(value.trim().toLowerCase());
    if (known && !categoryId && known.type === type && known.categoryId) setCategoryId(known.categoryId);
  };

  const applyTemplate = (t: Template) => {
    setType(t.type);
    if (t.amount) setAmount(toInputValue(t.amount));
    setAccountId(t.accountId);
    setToAccountId(t.toAccountId ?? '');
    setCategoryId(t.type === 'transfer' ? undefined : t.categoryId);
    setNote(t.note);
    setReceivedTouched(false);
  };

  const build = (): Transaction => ({
    ...initial,
    type,
    amount: parsed!,
    date,
    accountId,
    toAccountId: type === 'transfer' ? toAccountId : undefined,
    toAmount: isExchange ? parsedReceived! : undefined,
    rate,
    categoryId: type === 'transfer' ? undefined : categoryId,
    note: note.trim(),
  });

  // Balances before and after this transaction, for the hints and the overdraft warning.
  const excludeId = isNew ? undefined : initial.id;
  const fromDelta = parsed ? (type === 'income' ? parsed : -parsed) : 0;
  const fromProjection = accountId ? projectBalance(state, accountId, fromDelta, excludeId) : null;
  const toProjection =
    type === 'transfer' && toAccountId && toAccountId !== accountId
      ? projectBalance(state, toAccountId, isExchange ? (parsedReceived ?? 0) : (parsed ?? 0), excludeId)
      : null;

  const save = async (andNew = false) => {
    if (saving.current) return;
    saving.current = true;
    try {
      setSubmitted(true);
      if (!valid) return;
      if (!(await guardOverdraft(accountId, fromDelta, excludeId))) return;
      const tx = build();
      const template: Template = {
        id: uid(),
        name: tx.note || (tx.type === 'transfer' ? `Transfer to ${account.get(tx.toAccountId ?? '')?.name ?? ''}` : categoryLabel(tx.categoryId)),
        type: tx.type, amount: tx.amount, accountId: tx.accountId, toAccountId: tx.toAccountId,
        categoryId: tx.categoryId, note: tx.note,
      };
      if (!(await dispatch(asTemplate
        ? { type: 'batch', actions: [{ type: 'tx/upsert', tx }, { type: 'template/upsert', template }] }
        : { type: 'tx/upsert', tx }))) return;
      toast(isNew ? (asTemplate ? 'Transaction added and saved as a template' : 'Transaction added') : 'Transaction updated');
      if (andNew) onSaveAndNew(tx);
      else onClose();
    } finally { saving.current = false; }
  };

  const remove = async () => {
    if (!(await dispatch({ type: 'tx/delete', id: initial.id }))) return;
    onClose();
    toast('Transaction deleted', { label: 'Undo', run: () => dispatch({ type: 'tx/upsert', tx: initial }) });
  };

  if (state.accounts.length === 0) {
    return (
      <Modal title="Add a transaction" onClose={onClose} size="sm">
        <p className="secondary">You need at least one account (cash, bank, mobile money...) before recording transactions.</p>
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            onClose();
            navigate('/accounts', { new: '1' });
          }}
        >
          Add an account
        </button>
      </Modal>
    );
  }

  const accountSelect = (value: string, onChange: (v: string) => void) => (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="" disabled>
        Choose...
      </option>
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
          {a.currency !== base ? ` (${a.currency})` : ''}
        </option>
      ))}
    </select>
  );

  // The rate actually achieved by an exchange, shown the "big number" way round.
  const achieved =
    isExchange && parsed && parsedReceived
      ? parsedReceived / parsed >= 1
        ? formatRate(fromCurrency, toCurrency, parsedReceived / parsed)
        : formatRate(toCurrency, fromCurrency, parsed / parsedReceived)
      : null;

  return (
    <Modal
      title={isNew ? 'New transaction' : 'Edit transaction'}
      onClose={onClose}
      onSubmit={() => save(false)}
      footer={
        <>
          {!isNew && (
            <button type="button" className="btn ghost danger left" onClick={remove}>
              <Trash2 size={16} /> Delete
            </button>
          )}
          {isNew && (
            <button type="button" className="btn left" onClick={() => save(true)}>
              Save &amp; add another
            </button>
          )}
          <button type="submit" className="btn primary">
            {isNew ? 'Add' : 'Save'}
          </button>
        </>
      }
    >
      {isNew && state.templates.length > 0 && (
        <div className="template-strip" role="group" aria-label="Fill from a template">
          <span className="field-label">Templates</span>
          {state.templates.map((t) => (
            <button type="button" key={t.id} className="sub-chip" onClick={() => applyTemplate(t)}>
              {t.name}
            </button>
          ))}
        </div>
      )}

      <Segmented label="Transaction type" block value={type} options={TYPE_OPTIONS} onChange={changeType} />

      <div className="field">
        <AmountInput value={amount} onChange={setAmount} currency={fromCurrency} autoFocus invalid={!!show(errors.amount)} />
        {show(errors.amount) ? (
          <span className="field-error">{errors.amount}</span>
        ) : fromCurrency !== base && type !== 'transfer' && parsed && rate ? (
          <span className="field-hint">
            <span className="money">≈ {fmt(Math.round(parsed * rate))}</span> · {formatRate(fromCurrency, base, rate)}
            {keepRate ? ' (rate when first recorded)' : ''}
          </span>
        ) : null}
      </div>

      {type !== 'transfer' && (
        <div className="field">
          <span className="field-label">Category</span>
          <CategoryPicker kind={type} value={categoryId} onChange={setCategoryId} />
          {show(errors.category) && <span className="field-error">{errors.category}</span>}
        </div>
      )}

      <div className="fields">
        <Field
          label={type === 'transfer' ? 'From account' : 'Account'}
          error={show(errors.account)}
          hint={<BalanceLine projection={fromProjection} currency={fromCurrency} changed={!!parsed} />}
        >
          {accountSelect(accountId, (value) => { setAccountId(value); setReceivedTouched(false); })}
        </Field>
        {type === 'transfer' ? (
          <Field
            label="To account"
            error={show(errors.toAccount)}
            hint={<BalanceLine projection={toProjection} currency={toCurrency} changed={!!parsed} />}
          >
            {accountSelect(toAccountId, (v) => {
              setToAccountId(v);
              setReceivedTouched(false);
            })}
          </Field>
        ) : (
          <Field label="Date" error={show(errors.date)}>
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
        )}

        {isExchange && (
          <div className="field full exchange-box">
            <span className="field-label row" style={{ gap: 6 }}>
              <ArrowRightLeft size={14} /> Amount received in {account.get(toAccountId)?.name}
            </span>
            <AmountInput
              value={receivedValue}
              onChange={(v) => {
                setReceived(v);
                setReceivedTouched(true);
              }}
              currency={toCurrency}
              invalid={!!show(errors.received)}
            />
            {show(errors.received) ? (
              <span className="field-error">{errors.received}</span>
            ) : (
              <span className="field-hint">
                {receivedTouched ? 'Rate achieved: ' : "Filled in at today's rate; change it to what actually arrived. "}
                {receivedTouched && achieved}
                {receivedTouched && receivedValue !== toInputValue(autoReceived) && autoReceived > 0 && (
                  <button
                    type="button"
                    className="card-link"
                    style={{ border: 0, background: 'none', padding: 0, marginLeft: 6 }}
                    onClick={() => setReceivedTouched(false)}
                  >
                    Use today's rate
                  </button>
                )}
              </span>
            )}
          </div>
        )}

        {fromProjection?.overdraws && (
          <div className="callout warn full" role="alert">
            <TriangleAlert size={18} />
            <span>
              This takes <strong>{account.get(accountId)?.name}</strong> below zero, to{' '}
              <strong className="money">{fmt(fromProjection.after, { currency: fromCurrency })}</strong>. You will be asked to confirm.
            </span>
          </div>
        )}
        {type === 'transfer' && (
          <Field label="Date" error={show(errors.date)} full>
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
        )}
        <Field label="Note" full>
          <input
            className="input"
            value={note}
            onChange={(e) => onNoteChange(e.target.value)}
            placeholder={type === 'income' ? 'e.g. Salary' : type === 'transfer' ? 'e.g. Top up' : 'e.g. Supermarket'}
            list="note-suggestions"
            maxLength={120}
          />
          <datalist id="note-suggestions">
            {suggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        {isNew && (
          <label className="check full">
            <input type="checkbox" checked={asTemplate} onChange={(e) => setAsTemplate(e.target.checked)} />
            Also save as a template for next time
          </label>
        )}
      </div>
    </Modal>
  );
}

/** "Balance KES 769,860 → KES 768,000 after" under an account picker. */
function BalanceLine({ projection, currency, changed }: { projection: Projection | null; currency: string; changed: boolean }) {
  const fmt = useMoney();
  if (!projection) return null;
  const money = (m: number) => fmt(m, { currency });
  return (
    <span className="balance-line">
      Balance <strong className={`money ${projection.before < 0 ? 'neg' : ''}`}>{money(projection.before)}</strong>
      {changed && projection.after !== projection.before && (
        <>
          {' '}
          → <strong className={`money ${projection.after < 0 ? 'neg' : ''}`}>{money(projection.after)}</strong> after
        </>
      )}
    </span>
  );
}
