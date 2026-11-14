import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { sortTransactions } from '../lib/calc';
import { parseAmount, toInputValue } from '../lib/money';
import { navigate } from '../lib/router';
import { newTransaction, useStore } from '../lib/store';
import type { Transaction, TxType } from '../lib/types';
import { useToast } from './feedback';
import { AmountInput, ChipIcon, Field, Modal, Segmented } from './ui';

/* -------------------------------------------------------------------------- */
/* Context: open the transaction editor from anywhere (FAB, shortcut, lists)   */
/* -------------------------------------------------------------------------- */

type OpenTx = (tx?: Partial<Transaction>) => void;
const EditorContext = createContext<OpenTx>(() => {});
export const useTxEditor = () => useContext(EditorContext);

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
  const { state, dispatch } = useStore();
  const toast = useToast();
  const isNew = !state.transactions.some((t) => t.id === initial.id);

  const [type, setType] = useState<TxType>(initial.type);
  const [amount, setAmount] = useState(toInputValue(initial.amount));
  const [categoryId, setCategoryId] = useState(initial.categoryId);
  const [accountId, setAccountId] = useState(initial.accountId);
  const [toAccountId, setToAccountId] = useState(initial.toAccountId ?? '');
  const [date, setDate] = useState(initial.date);
  const [note, setNote] = useState(initial.note);
  const [submitted, setSubmitted] = useState(false);

  const accounts = state.accounts.filter((a) => !a.archived || a.id === initial.accountId || a.id === initial.toAccountId);
  const categories = state.categories.filter((c) => c.kind === type);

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
  const errors = {
    amount: parsed === null ? 'Enter an amount greater than zero' : null,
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

  const build = (): Transaction => ({
    ...initial,
    type,
    amount: parsed!,
    date,
    accountId,
    toAccountId: type === 'transfer' ? toAccountId : undefined,
    categoryId: type === 'transfer' ? undefined : categoryId,
    note: note.trim(),
  });

  const save = (andNew = false) => {
    setSubmitted(true);
    if (!valid) return;
    const tx = build();
    dispatch({ type: 'tx/upsert', tx });
    toast(isNew ? 'Transaction added' : 'Transaction updated');
    if (andNew) onSaveAndNew(tx);
    else onClose();
  };

  const remove = () => {
    dispatch({ type: 'tx/delete', id: initial.id });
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
      <Segmented label="Transaction type" block value={type} options={TYPE_OPTIONS} onChange={changeType} />

      <div className="field">
        <AmountInput value={amount} onChange={setAmount} currency={state.settings.currency} autoFocus invalid={!!show(errors.amount)} />
        {show(errors.amount) && <span className="field-error">{errors.amount}</span>}
      </div>

      {type !== 'transfer' && (
        <div className="field">
          <span className="field-label">Category</span>
          <div className="picker" role="group" aria-label="Category">
            {categories.map((c) => (
              <button
                type="button"
                key={c.id}
                className="picker-item"
                aria-pressed={categoryId === c.id}
                onClick={() => setCategoryId(c.id)}
              >
                <ChipIcon icon={c.icon} color={c.color} size="sm" />
                <span className="truncate" style={{ maxWidth: '100%' }}>
                  {c.name}
                </span>
              </button>
            ))}
          </div>
          {show(errors.category) && <span className="field-error">{errors.category}</span>}
        </div>
      )}

      <div className="fields">
        <Field label={type === 'transfer' ? 'From account' : 'Account'} error={show(errors.account)}>
          <select className="select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="" disabled>
              Choose...
            </option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        {type === 'transfer' ? (
          <Field label="To account" error={show(errors.toAccount)}>
            <select className="select" value={toAccountId} onChange={(e) => setToAccountId(e.target.value)}>
              <option value="" disabled>
                Choose...
              </option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <Field label="Date" error={show(errors.date)}>
            <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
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
      </div>
    </Modal>
  );
}
