import { useState } from 'react';
import { CalendarClock, Pause, Play, Plus, SkipForward, Trash2 } from 'lucide-react';
import { useConfirm, useToast } from '../components/feedback';
import { AmountInput, ChipIcon, Empty, Field, Modal, Money, PageHeader, Segmented } from '../components/ui';
import { monthlyEquivalent } from '../lib/calc';
import { daysBetween, formatDate, formatDue, parseISODate, todayISO } from '../lib/dates';
import { uid } from '../lib/defaults';
import { parseAmount, toInputValue } from '../lib/money';
import { CategoryOptions } from '../components/CategoryPicker';
import { toBase } from '../lib/fx';
import { useLookups, useRates, useStore } from '../lib/store';
import type { Frequency, Recurring as RecurringItem } from '../lib/types';

const FREQ_LABEL: Record<Frequency, string> = { weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' };

function RecurringForm({ initial, onClose }: { initial: RecurringItem | null; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const toast = useToast();
  const confirm = useConfirm();
  const accounts = state.accounts.filter((a) => !a.archived || a.id === initial?.accountId);

  const [type, setType] = useState<'expense' | 'income'>(initial?.type ?? 'expense');
  const [name, setName] = useState(initial?.name ?? '');
  const [amount, setAmount] = useState(toInputValue(initial?.amount ?? 0));
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '');
  const [accountId, setAccountId] = useState(initial?.accountId ?? accounts[0]?.id ?? '');
  const [frequency, setFrequency] = useState<Frequency>(initial?.frequency ?? 'monthly');
  const [nextDate, setNextDate] = useState(initial?.nextDate ?? todayISO());
  const [submitted, setSubmitted] = useState(false);

  const parsed = parseAmount(amount);
  const errors = {
    name: !name.trim() ? 'Give it a name' : null,
    amount: parsed === null ? 'Enter an amount greater than zero' : null,
    account: !accountId ? 'Choose an account' : null,
    date: !nextDate ? 'Choose a date' : null,
  };

  const save = () => {
    setSubmitted(true);
    if (Object.values(errors).some(Boolean)) return;
    dispatch({
      type: 'recurring/upsert',
      item: {
        id: initial?.id ?? uid(),
        name: name.trim(),
        type,
        amount: parsed!,
        categoryId: categoryId || undefined,
        accountId,
        frequency,
        // Re-anchor only when the user moves the date.
        anchorDay: initial && initial.nextDate === nextDate ? initial.anchorDay : parseISODate(nextDate).getDate(),
        nextDate,
        active: initial?.active ?? true,
      },
    });
    toast(initial ? 'Saved' : 'Recurring item added');
    onClose();
  };

  const remove = async () => {
    if (!initial) return;
    const ok = await confirm({
      title: `Delete "${initial.name}"?`,
      message: 'Transactions already recorded from it are kept.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    dispatch({ type: 'recurring/delete', id: initial.id });
    toast('Deleted');
    onClose();
  };

  return (
    <Modal
      title={initial ? 'Edit recurring item' : 'New bill or recurring income'}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          {initial && (
            <button type="button" className="btn ghost danger left" onClick={remove}>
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
      <Segmented
        label="Type"
        block
        value={type}
        onChange={(t) => {
          setType(t);
          setCategoryId('');
        }}
        options={[
          { value: 'expense', label: 'Bill / expense' },
          { value: 'income', label: 'Income' },
        ]}
      />
      <div className="field">
        <AmountInput
          value={amount}
          onChange={setAmount}
          currency={state.accounts.find((a) => a.id === accountId)?.currency ?? state.settings.baseCurrency}
          invalid={submitted && !!errors.amount} />
        {submitted && errors.amount && <span className="field-error">{errors.amount}</span>}
      </div>
      <div className="fields">
        <Field label="Name" error={submitted ? errors.name : null} full>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={type === 'income' ? 'e.g. Salary' : 'e.g. Rent, Internet, School fees'} maxLength={60} autoFocus />
        </Field>
        <Field label="Category">
          <select className="select" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Uncategorized</option>
            <CategoryOptions kind={type} />
          </select>
        </Field>
        <Field label="Account" error={submitted ? errors.account : null}>
          <select className="select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="" disabled>
              Choose...
            </option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.currency !== state.settings.baseCurrency ? ` (${a.currency})` : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Repeats">
          <select className="select" value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
            {Object.entries(FREQ_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Next due" error={submitted ? errors.date : null}>
          <input type="date" className="input" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

export default function Recurring() {
  const { state, dispatch } = useStore();
  const { category, account } = useLookups();
  const rates = useRates();
  // Monthly figures are in the base currency, each item converted at today's rate.
  const monthlyBase = (r: RecurringItem) => toBase(monthlyEquivalent(r), account.get(r.accountId)?.currency ?? state.settings.baseCurrency, rates);
  const toast = useToast();
  const [editing, setEditing] = useState<RecurringItem | 'new' | null>(null);
  const today = todayISO();

  const items = [...state.recurring].sort((a, b) => Number(b.active) - Number(a.active) || a.nextDate.localeCompare(b.nextDate));
  const active = items.filter((r) => r.active);
  const monthlyOut = active.filter((r) => r.type === 'expense').reduce((s, r) => s + monthlyBase(r), 0);
  const monthlyIn = active.filter((r) => r.type === 'income').reduce((s, r) => s + monthlyBase(r), 0);
  const overdue = active.filter((r) => r.nextDate < today).length;

  const post = (r: RecurringItem) => {
    const date = r.nextDate <= today ? r.nextDate : today;
    dispatch({ type: 'recurring/post', id: r.id, date });
    toast(`${r.name} recorded for ${formatDate(date)}`);
  };

  return (
    <>
      <PageHeader
        title="Bills & recurring"
        subtitle="Rent, subscriptions, school fees, salary. Mark them paid in one tap and they are recorded for you."
        actions={
          <button type="button" className="btn primary" onClick={() => setEditing('new')}>
            <Plus size={16} /> Add
          </button>
        }
      />

      {items.length === 0 ? (
        <div className="card">
          <Empty
            icon={CalendarClock}
            title="Nothing recurring yet"
            action={
              <button type="button" className="btn primary sm" onClick={() => setEditing('new')}>
                <Plus size={15} /> Add a bill
              </button>
            }
          >
            Add the payments that repeat every week, month or year, so you always know what is coming.
          </Empty>
        </div>
      ) : (
        <>
          <div className="card summary-bar" style={{ gap: 36 }}>
            <div className="stat">
              <span className="mini-label">Fixed costs per month</span>
              <span className="stat-value">
                <Money value={monthlyOut} />
              </span>
            </div>
            <div className="stat">
              <span className="mini-label">Recurring income per month</span>
              <span className="stat-value" style={{ fontSize: 18, marginTop: 6 }}>
                <Money value={monthlyIn} />
              </span>
            </div>
            {monthlyIn > 0 && (
              <div className="stat">
                <span className="mini-label">Share of income committed</span>
                <span className="stat-value" style={{ fontSize: 18, marginTop: 6 }}>
                  <span className="money">{Math.round((monthlyOut / monthlyIn) * 100)}%</span>
                </span>
              </div>
            )}
            {overdue > 0 && (
              <div className="stat">
                <span className="mini-label">Overdue</span>
                <span className="stat-value neg" style={{ fontSize: 18, marginTop: 6 }}>
                  {overdue}
                </span>
              </div>
            )}
          </div>

          <section className="card">
            <div className="list">
              {items.map((r) => {
                const cat = r.categoryId ? category.get(r.categoryId) : undefined;
                const days = daysBetween(today, r.nextDate);
                return (
                  <div key={r.id} className="list-item" style={{ opacity: r.active ? 1 : 0.55, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="row"
                      style={{ flex: '1 1 240px', minWidth: 0, border: 0, background: 'none', padding: 0, textAlign: 'left' }}
                      onClick={() => setEditing(r)}
                    >
                      <ChipIcon icon={cat?.icon ?? 'repeat'} color={cat?.color} neutral={!cat} />
                      <span className="list-main">
                        <span className="list-title">{r.name}</span>
                        <span className="list-meta">
                          {FREQ_LABEL[r.frequency]} · {account.get(r.accountId)?.name ?? 'No account'}
                        </span>
                      </span>
                      <span className="list-end">
                        <span className="amount">
                          <Money
                            value={r.type === 'income' ? r.amount : -r.amount}
                            currency={account.get(r.accountId)?.currency}
                            sign={r.type === 'income' ? 'always' : 'auto'}
                            tone={r.type === 'income' ? 'pos' : 'none'}
                          />
                        </span>
                        <span className="list-meta">
                          {r.active ? (
                            <span className={`badge ${days < 0 ? 'over' : days <= 3 ? 'warning' : ''}`}>{formatDue(r.nextDate, today)}</span>
                          ) : (
                            'Paused'
                          )}
                        </span>
                      </span>
                    </button>
                    <div className="row" style={{ gap: 4 }}>
                      {r.active && (
                        <>
                          <button type="button" className="btn sm" onClick={() => post(r)}>
                            {r.type === 'income' ? 'Received' : 'Paid'}
                          </button>
                          <button
                            type="button"
                            className="btn ghost icon sm"
                            title="Skip this one"
                            aria-label={`Skip ${r.name} this time`}
                            onClick={() => {
                              dispatch({ type: 'recurring/skip', id: r.id });
                              toast(`${r.name} skipped`);
                            }}
                          >
                            <SkipForward size={16} />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="btn ghost icon sm"
                        title={r.active ? 'Pause' : 'Resume'}
                        aria-label={r.active ? `Pause ${r.name}` : `Resume ${r.name}`}
                        onClick={() => dispatch({ type: 'recurring/upsert', item: { ...r, active: !r.active } })}
                      >
                        {r.active ? <Pause size={16} /> : <Play size={16} />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}

      {editing && <RecurringForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}
