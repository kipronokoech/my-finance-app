import { useState } from 'react';
import { Check, Minus, PartyPopper, Plus, Target, Trash2 } from 'lucide-react';
import { useConfirm, useToast } from '../components/feedback';
import { AmountInput, ChipIcon, ColorPicker, Empty, Field, Meter, Modal, Money, PageHeader, Segmented } from '../components/ui';
import { goalStatus } from '../lib/calc';
import { formatDate, formatMonth, monthOf, todayISO } from '../lib/dates';
import { uid } from '../lib/defaults';
import { ICON_NAMES, iconFor, type IconName } from '../lib/icons';
import { parseAmount, toInputValue } from '../lib/money';
import { useMoney, useStore, useFormStore } from '../lib/store';
import type { Goal } from '../lib/types';

const GOAL_ICONS: IconName[] = ['piggy', 'target', 'plane', 'home', 'car', 'laptop', 'school', 'health', 'gift', 'baby', 'family', 'phone', 'bike', 'sprout', 'briefcase', 'invest', 'idea', 'coins'];

function GoalForm({ initial, onClose }: { initial: Goal | null; onClose: () => void }) {
  const { state, dispatch } = useFormStore();
  const toast = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState(initial?.name ?? '');
  const [target, setTarget] = useState(toInputValue(initial?.target ?? 0));
  const [deadline, setDeadline] = useState(initial?.deadline ?? '');
  const [icon, setIcon] = useState<IconName>(initial?.icon ?? 'piggy');
  const [color, setColor] = useState(initial?.color ?? state.goals.length % 8);
  const [submitted, setSubmitted] = useState(false);

  const parsed = parseAmount(target);
  const save = async () => {
    setSubmitted(true);
    if (!name.trim() || parsed === null) return;
    if (!(await dispatch({
      type: 'goal/upsert',
      goal: {
        id: initial?.id ?? uid(),
        name: name.trim(),
        target: parsed,
        deadline: deadline || undefined,
        icon,
        color,
        entries: initial?.entries ?? [],
        createdAt: initial?.createdAt ?? Date.now(),
      },
    }))) return;
    toast(initial ? 'Goal saved' : 'Goal created');
    onClose();
  };

  const remove = async () => {
    if (!initial) return;
    const ok = await confirm({
      title: `Delete "${initial.name}"?`,
      message: 'The goal and its saving history will be removed. Your accounts and transactions are not affected.',
      confirmLabel: 'Delete goal',
      danger: true,
    });
    if (!ok) return;
    if (!(await dispatch({ type: 'goal/delete', id: initial.id }))) return;
    toast('Goal deleted');
    onClose();
  };

  return (
    <Modal
      title={initial ? 'Edit goal' : 'New savings goal'}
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
            {initial ? 'Save' : 'Create goal'}
          </button>
        </>
      }
    >
      <Field label="What are you saving for?" error={submitted && !name.trim() ? 'Give the goal a name' : null}>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Emergency fund" maxLength={50} autoFocus />
      </Field>
      <div className="field">
        <span className="field-label">Target amount</span>
        <AmountInput value={target} onChange={setTarget} currency={state.settings.baseCurrency} invalid={submitted && parsed === null} />
        {submitted && parsed === null && <span className="field-error">Enter an amount greater than zero</span>}
      </div>
      <Field label="Target date (optional)" hint="We will work out how much to save each month.">
        <input type="date" className="input" value={deadline} min={todayISO()} onChange={(e) => setDeadline(e.target.value)} />
      </Field>
      <div className="field">
        <span className="field-label">Icon</span>
        <div className="icon-grid" role="group" aria-label="Icon">
          {[...new Set([...GOAL_ICONS, icon])].filter((n) => ICON_NAMES.includes(n)).map((n) => {
            const I = iconFor(n);
            return (
              <button type="button" key={n} aria-pressed={icon === n} onClick={() => setIcon(n)} aria-label={n}>
                <I size={18} />
              </button>
            );
          })}
        </div>
      </div>
      <div className="field">
        <span className="field-label">Colour</span>
        <ColorPicker value={color} onChange={setColor} />
      </div>
    </Modal>
  );
}

function ContributionForm({ goal, onClose }: { goal: Goal; onClose: () => void }) {
  const { state, dispatch } = useFormStore();
  const toast = useToast();
  const fmt = useMoney();
  const status = goalStatus(goal);
  const [mode, setMode] = useState<'add' | 'withdraw'>(status.done ? 'withdraw' : 'add');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayISO());
  const [submitted, setSubmitted] = useState(false);

  const parsed = parseAmount(amount);
  const tooMuch = mode === 'withdraw' && parsed !== null && parsed > status.saved;
  const save = async () => {
    setSubmitted(true);
    if (parsed === null || tooMuch) return;
    const entry = { id: uid(), date, amount: mode === 'add' ? parsed : -parsed };
    if (!(await dispatch({ type: 'goal/entry', goalId: goal.id, entry }))) return;
    const reached = mode === 'add' && !status.done && status.saved + parsed >= goal.target;
    toast(reached ? `Goal reached: ${goal.name}!` : mode === 'add' ? `${fmt(parsed)} added to ${goal.name}` : `${fmt(parsed)} withdrawn`);
    onClose();
  };

  const history = [...goal.entries].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5);

  return (
    <Modal
      title={goal.name}
      size="sm"
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            {mode === 'add' ? 'Add money' : 'Withdraw'}
          </button>
        </>
      }
    >
      <Segmented
        label="Add or withdraw"
        block
        value={mode}
        onChange={setMode}
        options={[
          { value: 'add', label: 'Add money' },
          { value: 'withdraw', label: 'Withdraw' },
        ]}
      />
      <div className="field">
        <AmountInput value={amount} onChange={setAmount} currency={state.settings.baseCurrency} autoFocus invalid={submitted && (parsed === null || tooMuch)} />
        {submitted && parsed === null && <span className="field-error">Enter an amount greater than zero</span>}
        {tooMuch && <span className="field-error">Only {fmt(status.saved)} is saved in this goal</span>}
        {mode === 'add' && !status.done && status.remaining > 0 && (
          <span className="field-hint">
            <span className="money">{fmt(status.remaining)}</span> to go.{' '}
            <button type="button" className="card-link" style={{ border: 0, background: 'none', padding: 0 }} onClick={() => setAmount(toInputValue(status.remaining))}>
              Fill it up
            </button>
          </span>
        )}
      </div>
      <Field label="Date">
        <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      {history.length > 0 && (
        <div className="field">
          <span className="field-label">Recent activity</span>
          <div className="list">
            {history.map((e) => (
              <div key={e.id} className="row" style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
                <span className="secondary" style={{ flex: 1 }}>
                  {formatDate(e.date)}
                </span>
                <Money value={e.amount} sign="always" tone={e.amount > 0 ? 'pos' : 'none'} className="amount" />
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}

export default function Goals() {
  const { state } = useStore();
  const [editing, setEditing] = useState<Goal | 'new' | null>(null);
  const [funding, setFunding] = useState<Goal | null>(null);
  const today = todayISO();

  const goals = state.goals
    .map((g) => ({ goal: g, status: goalStatus(g, today) }))
    .sort((a, b) => Number(a.status.done) - Number(b.status.done) || (a.goal.deadline ?? '9999').localeCompare(b.goal.deadline ?? '9999'));
  const saved = goals.reduce((s, g) => s + g.status.saved, 0);
  const target = goals.reduce((s, g) => s + g.goal.target, 0);
  const monthly = goals.reduce((s, g) => s + (g.status.perMonth ?? 0), 0);

  return (
    <>
      <PageHeader
        title="Savings goals"
        subtitle="Set money aside for the things that matter. Goals track what you have put away; they do not move money between accounts."
        actions={
          <button type="button" className="btn primary" onClick={() => setEditing('new')}>
            <Plus size={16} /> New goal
          </button>
        }
      />

      {goals.length === 0 ? (
        <div className="card">
          <Empty
            icon={Target}
            title="No goals yet"
            action={
              <button type="button" className="btn primary sm" onClick={() => setEditing('new')}>
                <Plus size={15} /> Create your first goal
              </button>
            }
          >
            An emergency fund, a trip, school fees, a new phone. Give it a target and a date, and we will tell you how much to put away each month.
          </Empty>
        </div>
      ) : (
        <>
          <div className="card summary-bar" style={{ gap: 36 }}>
            <div className="stat">
              <span className="mini-label">Saved towards goals</span>
              <span className="stat-value">
                <Money value={saved} />
              </span>
            </div>
            <div className="stat">
              <span className="mini-label">Total targets</span>
              <span className="stat-value" style={{ fontSize: 18, marginTop: 6 }}>
                <Money value={target} />
              </span>
            </div>
            {monthly > 0 && (
              <div className="stat">
                <span className="mini-label">Needed per month to stay on track</span>
                <span className="stat-value" style={{ fontSize: 18, marginTop: 6 }}>
                  <Money value={monthly} />
                </span>
              </div>
            )}
          </div>

          <div className="tile-grid">
            {goals.map(({ goal, status }) => (
              <article
                key={goal.id}
                className="card tile"
                role="button"
                tabIndex={0}
                onClick={() => setEditing(goal)}
                onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && setEditing(goal)}
              >
                <div className="tile-top">
                  <ChipIcon icon={goal.icon} color={goal.color} size="lg" />
                  <div className="list-main">
                    <span className="list-title">{goal.name}</span>
                    <span className="list-meta">{goal.deadline ? `By ${formatMonth(monthOf(goal.deadline))}` : 'No deadline'}</span>
                  </div>
                  {status.done && (
                    <span className="badge good">
                      <Check size={12} /> Reached
                    </span>
                  )}
                </div>
                <div>
                  <div className="tile-value">
                    <Money value={status.saved} />
                  </div>
                  <div className="muted" style={{ fontSize: 13 }}>
                    of <Money value={goal.target} /> · {Math.round(status.pct * 100)}%
                  </div>
                </div>
                <Meter pct={status.pct} tone={status.done ? 'done' : 'ok'} label={`${goal.name} progress`} thick />
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <span className="status">
                    {status.done ? (
                      <>
                        <PartyPopper size={14} /> Well done!
                      </>
                    ) : status.perMonth !== null ? (
                      <span>
                        Save <Money value={status.perMonth} /> / month
                      </span>
                    ) : (
                      <span>
                        <Money value={status.remaining} /> to go
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    className="btn sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFunding(goal);
                    }}
                  >
                    {status.done ? <Minus size={15} /> : <Plus size={15} />}
                    {status.done ? 'Withdraw' : 'Add money'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {editing && <GoalForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {funding && <ContributionForm goal={state.goals.find((g) => g.id === funding.id) ?? funding} onClose={() => setFunding(null)} />}
    </>
  );
}
