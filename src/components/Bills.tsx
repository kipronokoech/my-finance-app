import { useState } from 'react';
import { projectBalance } from '../lib/calc';
import { advanceDate, formatDate, formatDue, todayISO } from '../lib/dates';
import { uid } from '../lib/defaults';
import { parseAmount, toInputValue } from '../lib/money';
import { useLookups, useMoney, useStore, useFormStore } from '../lib/store';
import type { Recurring } from '../lib/types';
import { useToast } from './feedback';
import { useOverdraftGuard } from './overdraft';
import { AmountInput, Field, Modal } from './ui';

/**
 * Skip and pause act immediately but can be undone from the toast, which
 * restores the item exactly as it was (due date included).
 */
export function useBillActions() {
  const { dispatch } = useStore();
  const toast = useToast();
  const undo = (item: Recurring, expectedItem: Recurring | null) => ({ label: 'Undo', run: () => dispatch({ type: 'recurring/restore', item, expectedItem }) });
  return {
    async skip(item: Recurring) {
      if (!(await dispatch({ type: 'recurring/skip', id: item.id }))) return;
      const next = advanceDate(item.nextDate, item.frequency, item.anchorDay);
      toast(`${item.name} skipped; next due ${formatDate(next)}`, undo(item, { ...item, nextDate: next }));
    },
    async togglePause(item: Recurring) {
      if (!(await dispatch({ type: 'recurring/upsert', item: { ...item, active: !item.active } }))) return;
      toast(item.active ? `${item.name} paused` : `${item.name} resumed`, undo(item, { ...item, active: !item.active }));
    },
    async remove(item: Recurring) {
      if (!(await dispatch({ type: 'recurring/delete', id: item.id }))) return;
      toast(`${item.name} deleted`, undo(item, null));
      return true;
    },
  };
}

/**
 * Review step before recording a bill or income. Amount, account and date
 * are pre-filled from the item and can be adjusted (electricity is rarely
 * the same twice). Recording can be undone from the toast.
 */
export function PayBillDialog({ item, onClose }: { item: Recurring; onClose: () => void }) {
  const { state, dispatch } = useFormStore();
  const { account } = useLookups();
  const fmt = useMoney();
  const toast = useToast();
  const guardOverdraft = useOverdraftGuard();
  const today = todayISO();
  const isIncome = item.type === 'income';

  const [amount, setAmount] = useState(toInputValue(item.amount));
  const [accountId, setAccountId] = useState(item.accountId);
  // Catching up on a past due date records it on that date; paying early records today.
  const [date, setDate] = useState(item.nextDate <= today ? item.nextDate : today);
  const [submitted, setSubmitted] = useState(false);

  const parsed = parseAmount(amount);
  const acc = account.get(accountId);
  const currency = acc?.currency ?? state.settings.baseCurrency;
  const projection = parsed && accountId ? projectBalance(state, accountId, isIncome ? parsed : -parsed) : null;
  const nextDue = advanceDate(item.nextDate, item.frequency, item.anchorDay);
  const accounts = state.accounts.filter((a) => !a.archived || a.id === item.accountId);

  const record = async () => {
    setSubmitted(true);
    if (!parsed || !accountId || !date) return;
    if (!isIncome && !(await guardOverdraft(accountId, -parsed))) return;
    const txId = uid();
    if (!(await dispatch({ type: 'recurring/post', id: item.id, date, txId, amount: parsed, accountId }))) return;
    toast(`${item.name} recorded for ${formatDate(date)}`, {
      label: 'Undo',
      run: () => dispatch({ type: 'recurring/restore', item, removeTxId: txId, expectedItem: { ...item, nextDate: nextDue } }),
    });
    onClose();
  };

  return (
    <Modal
      title={isIncome ? `Record ${item.name}` : `Pay ${item.name}`}
      size="sm"
      onClose={onClose}
      onSubmit={record}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            {isIncome ? 'Record income' : 'Record payment'}
          </button>
        </>
      }
    >
      <p className="secondary" style={{ fontSize: 13 }}>
        {formatDue(item.nextDate, today)} ({formatDate(item.nextDate)}). After this, the next one is due {formatDate(nextDue)}.
      </p>
      <div className="field">
        <AmountInput value={amount} onChange={setAmount} currency={currency} autoFocus invalid={submitted && !parsed} label={isIncome ? 'Amount received' : 'Amount paid'} />
        {submitted && !parsed ? (
          <span className="field-error">Enter an amount greater than zero</span>
        ) : parsed && parsed !== item.amount ? (
          <span className="field-hint">
            Usually <span className="money">{fmt(item.amount, { currency })}</span>; this payment only, the schedule keeps its amount.
          </span>
        ) : null}
      </div>
      <div className="fields">
        <Field
          label={isIncome ? 'Into account' : 'From account'}
          hint={
            projection ? (
              <span className="balance-line">
                Balance <strong className={`money ${projection.before < 0 ? 'neg' : ''}`}>{fmt(projection.before, { currency })}</strong> →{' '}
                <strong className={`money ${projection.after < 0 ? 'neg' : ''}`}>{fmt(projection.after, { currency })}</strong> after
              </span>
            ) : undefined
          }
        >
          <select className="select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id} disabled={a.currency !== account.get(item.accountId)?.currency}>
                {a.name}
                {a.currency !== state.settings.baseCurrency ? ` (${a.currency})` : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Date">
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
      </div>
    </Modal>
  );
}
