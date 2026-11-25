import { useState } from 'react';
import { ArrowLeftRight, Pencil, Plus, Trash2, Zap } from 'lucide-react';
import { CategoryPicker, useCategoryLabel } from '../components/CategoryPicker';
import { useToast } from '../components/feedback';
import { useUseTemplate } from '../components/QuickAdd';
import { AmountInput, ChipIcon, Empty, Field, Modal, Money, PageHeader, Segmented } from '../components/ui';
import { uid } from '../lib/defaults';
import { parseAmount, toInputValue } from '../lib/money';
import { useLookups, useStore, useFormStore } from '../lib/store';
import type { Template, TxType } from '../lib/types';

function TemplateForm({ initial, onClose }: { initial: Template | null; onClose: () => void }) {
  const { state, dispatch } = useFormStore();
  const { account } = useLookups();
  const toast = useToast();
  const base = state.settings.baseCurrency;
  const accounts = state.accounts.filter((a) => !a.archived || a.id === initial?.accountId || a.id === initial?.toAccountId);

  const [name, setName] = useState(initial?.name ?? '');
  const [type, setType] = useState<TxType>(initial?.type ?? 'expense');
  const [amount, setAmount] = useState(toInputValue(initial?.amount ?? 0));
  const [categoryId, setCategoryId] = useState(initial?.categoryId);
  const [accountId, setAccountId] = useState(initial?.accountId ?? accounts[0]?.id ?? '');
  const [toAccountId, setToAccountId] = useState(initial?.toAccountId ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  const [submitted, setSubmitted] = useState(false);

  const parsed = amount.trim() ? parseAmount(amount) : undefined;
  const errors = {
    name: !name.trim() ? 'Give the template a name' : null,
    amount: parsed === null ? 'Enter a valid amount, or leave it empty' : null,
    account: !accountId ? 'Choose an account' : null,
    category: type !== 'transfer' && !categoryId ? 'Pick a category' : null,
    toAccount: type === 'transfer' && (!toAccountId || toAccountId === accountId) ? 'Choose a different destination account' : null,
  };
  const show = (e: string | null) => (submitted ? e : null);

  const save = async () => {
    setSubmitted(true);
    if (Object.values(errors).some(Boolean)) return;
    if (!(await dispatch({
      type: 'template/upsert',
      template: {
        id: initial?.id ?? uid(),
        name: name.trim(),
        type,
        amount: parsed ?? undefined,
        accountId,
        toAccountId: type === 'transfer' ? toAccountId : undefined,
        categoryId: type === 'transfer' ? undefined : categoryId,
        note: note.trim() || name.trim(),
      },
    }))) return;
    toast(initial ? 'Template saved' : 'Template created');
    onClose();
  };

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

  return (
    <Modal
      title={initial ? 'Edit template' : 'New template'}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          {initial && (
            <button
              type="button"
              className="btn ghost danger left"
              onClick={async () => {
                if (!(await dispatch({ type: 'template/delete', id: initial.id }))) return;
                toast('Template deleted', { label: 'Undo', run: () => dispatch({ type: 'template/upsert', template: initial }) });
                onClose();
              }}
            >
              <Trash2 size={16} /> Delete
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            Save
          </button>
        </>
      }
    >
      <Field label="Name" error={show(errors.name)}>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Morning coffee" maxLength={40} autoFocus />
      </Field>
      <Segmented
        label="Type"
        block
        value={type}
        onChange={(t) => {
          setType(t);
          if (t === 'transfer' || state.categories.find((c) => c.id === categoryId)?.kind !== t) setCategoryId(undefined);
        }}
        options={[
          { value: 'expense', label: 'Expense' },
          { value: 'income', label: 'Income' },
          { value: 'transfer', label: 'Transfer' },
        ]}
      />
      <div className="field">
        <span className="field-label">Amount</span>
        <AmountInput value={amount} onChange={setAmount} currency={account.get(accountId)?.currency ?? base} invalid={!!show(errors.amount)} />
        {show(errors.amount) ? (
          <span className="field-error">{errors.amount}</span>
        ) : (
          <span className="field-hint">With an amount, the template is added in one tap. Leave it empty for things that vary, like groceries.</span>
        )}
      </div>
      {type !== 'transfer' && (
        <div className="field">
          <span className="field-label">Category</span>
          <CategoryPicker kind={type} value={categoryId} onChange={setCategoryId} />
          {show(errors.category) && <span className="field-error">{errors.category}</span>}
        </div>
      )}
      <div className="fields">
        <Field label={type === 'transfer' ? 'From account' : 'Account'} error={show(errors.account)}>
          {accountSelect(accountId, setAccountId)}
        </Field>
        {type === 'transfer' && (
          <Field label="To account" error={show(errors.toAccount)}>
            {accountSelect(toAccountId, setToAccountId)}
          </Field>
        )}
        <Field label="Note on the transaction" hint="Defaults to the template name." full>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} />
        </Field>
      </div>
    </Modal>
  );
}

export default function Templates() {
  const { state } = useStore();
  const { category, account } = useLookups();
  const categoryLabel = useCategoryLabel();
  const use = useUseTemplate();
  const [editing, setEditing] = useState<Template | 'new' | null>(null);

  return (
    <>
      <PageHeader
        title="Templates"
        subtitle="Transactions you record often. Tap one to add it; ones without an amount open the form pre-filled."
        actions={
          <button type="button" className="btn primary" onClick={() => setEditing('new')}>
            <Plus size={16} /> New template
          </button>
        }
      />

      {state.templates.length === 0 ? (
        <div className="card">
          <Empty
            icon={Zap}
            title="No templates yet"
            action={
              <button type="button" className="btn primary sm" onClick={() => setEditing('new')}>
                <Plus size={15} /> Create a template
              </button>
            }
          >
            Coffee, bus fare, airtime, the weekly top-up. Save them once and add them in one tap from the overview. You can also tick
            "Save as a template" when adding a transaction.
          </Empty>
        </div>
      ) : (
        <section className="card">
          <div className="list">
            {state.templates.map((t) => {
              const cat = t.categoryId ? category.get(t.categoryId) : undefined;
              const acc = account.get(t.accountId);
              const to = t.toAccountId ? account.get(t.toAccountId) : undefined;
              return (
                <div key={t.id} className="list-item" style={{ flexWrap: 'wrap' }}>
                  {t.type === 'transfer' ? <ChipIcon icon={ArrowLeftRight} neutral /> : <ChipIcon icon={cat?.icon ?? 'other'} color={cat?.color} />}
                  <span className="list-main" style={{ flex: '1 1 180px' }}>
                    <span className="list-title">{t.name}</span>
                    <span className="list-meta">
                      {t.type === 'transfer' ? `${acc?.name ?? '?'} → ${to?.name ?? '?'}` : `${categoryLabel(t.categoryId)} · ${acc?.name ?? 'No account'}`}
                    </span>
                  </span>
                  <span className="amount">
                    {t.amount ? (
                      <Money value={t.type === 'expense' ? -t.amount : t.amount} currency={acc?.currency} sign={t.type === 'income' ? 'always' : 'auto'} tone={t.type === 'income' ? 'pos' : 'none'} />
                    ) : (
                      <span className="muted" style={{ fontWeight: 500 }}>
                        Amount each time
                      </span>
                    )}
                  </span>
                  <div className="row" style={{ gap: 4 }}>
                    <button type="button" className="btn sm primary" onClick={() => use(t)}>
                      <Plus size={14} /> {t.amount ? 'Add now' : 'Use'}
                    </button>
                    <button type="button" className="btn ghost icon sm" onClick={() => setEditing(t)} aria-label={`Edit ${t.name}`} title="Edit">
                      <Pencil size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {editing && <TemplateForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
