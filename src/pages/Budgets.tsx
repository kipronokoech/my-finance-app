import { useMemo, useState } from 'react';
import { Check, CircleAlert, Copy, Gauge, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useToast } from '../components/feedback';
import { AmountInput, ChipIcon, Empty, Field, Meter, Modal, Money, MonthSwitcher, PageHeader } from '../components/ui';
import { budgetRows, byCategory, inMonth, monthProgress, type BudgetRow } from '../lib/calc';
import { addMonths, currentMonth, daysInMonth, todayISO } from '../lib/dates';
import { parseAmount, toInputValue } from '../lib/money';
import { href } from '../lib/router';
import { useLedger, useLookups, useMoney, useStore, useFormStore } from '../lib/store';

function BudgetForm({ categoryId, onClose }: { categoryId: string | null; onClose: () => void }) {
  const { state, dispatch } = useFormStore();
  const toast = useToast();
  const fmt = useMoney();
  const ledger = useLedger();
  const { rollup } = useLookups();
  const existing = categoryId ? state.budgets.find((b) => b.categoryId === categoryId) : undefined;
  const [cat, setCat] = useState(categoryId ?? '');
  const [amount, setAmount] = useState(toInputValue(existing?.amount ?? 0));
  const [submitted, setSubmitted] = useState(false);

  const taken = new Set(state.budgets.map((b) => b.categoryId));
  // Budgets are set on top-level categories; they include all sub-categories.
  const options = state.categories.filter((c) => c.kind === 'expense' && !c.parentId && (c.id === categoryId || !taken.has(c.id)));

  // Typical monthly spend over the last 3 full months, as a sensible starting point.
  const typical = useMemo(() => {
    if (!cat) return 0;
    const months = [1, 2, 3].map((i) => addMonths(currentMonth(), -i));
    const total = ledger
      .filter((t) => t.type === 'expense' && rollup(t.categoryId) === cat && months.some((m) => t.date.startsWith(m)))
      .reduce((s, t) => s + t.base, 0);
    return Math.round(total / 3);
  }, [cat, ledger, rollup]);

  const parsed = parseAmount(amount);
  const save = async () => {
    setSubmitted(true);
    if (!cat || parsed === null) return;
    if (!(await dispatch({ type: 'budget/set', budget: { categoryId: cat, amount: parsed } }))) return;
    toast(existing ? 'Budget updated' : 'Budget created');
    onClose();
  };

  return (
    <Modal
      title={existing ? 'Edit budget' : 'New budget'}
      size="sm"
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          {existing && (
            <button
              type="button"
              className="btn ghost danger left"
              onClick={async () => {
                if (!(await dispatch({ type: 'budget/delete', categoryId: existing.categoryId }))) return;
                toast('Budget removed', { label: 'Undo', run: () => dispatch({ type: 'budget/set', budget: existing }) });
                onClose();
              }}
            >
              <Trash2 size={16} /> Remove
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
      <Field label="Category" error={submitted && !cat ? 'Choose a category' : null}>
        <select className="select" value={cat} onChange={(e) => setCat(e.target.value)} disabled={!!existing}>
          <option value="" disabled>
            Choose a category...
          </option>
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="field">
        <span className="field-label">Monthly limit</span>
        <AmountInput value={amount} onChange={setAmount} currency={state.settings.baseCurrency} invalid={submitted && parsed === null} />
        {submitted && parsed === null ? (
          <span className="field-error">Enter an amount greater than zero</span>
        ) : typical > 0 ? (
          <span className="field-hint">
            You usually spend about {fmt(typical)} a month here.{' '}
            <button type="button" className="card-link" style={{ border: 0, background: 'none', padding: 0 }} onClick={() => setAmount(toInputValue(typical))}>
              Use this
            </button>
          </span>
        ) : null}
      </div>
    </Modal>
  );
}

function BudgetCard({ row, month, progress, onEdit }: { row: BudgetRow; month: string; progress: number; onEdit: () => void }) {
  const { category } = useLookups();
  const fmt = useMoney();
  const cat = category.get(row.budget.categoryId);
  const tone = row.health === 'over' ? 'over' : row.health === 'warning' ? 'warning' : 'ok';
  const isCurrent = progress > 0 && progress < 1;

  let status: { icon: typeof Check; text: string; cls: string };
  if (row.health === 'over') status = { icon: CircleAlert, text: `Over by ${fmt(-row.remaining)}`, cls: 'over' };
  else if (isCurrent && row.projected !== null && row.projected > row.budget.amount)
    status = { icon: TriangleAlert, text: `On pace for ${fmt(row.projected)}`, cls: 'warning' };
  else if (row.health === 'warning') status = { icon: TriangleAlert, text: `${fmt(row.remaining)} left`, cls: 'warning' };
  else status = { icon: Check, text: `${fmt(row.remaining)} left`, cls: 'good' };
  const StatusIcon = status.icon;

  return (
    <article className="card tile" onClick={onEdit} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onEdit()}>
      <div className="tile-top">
        <ChipIcon icon={cat?.icon ?? 'other'} color={cat?.color} />
        <div className="list-main">
          <a
            className="list-title"
            href={href('/transactions', { category: row.budget.categoryId, month })}
            onClick={(e) => e.stopPropagation()}
          >
            {cat?.name ?? 'Unknown category'}
          </a>
          <span className="list-meta">
            <Money value={row.spent} /> of <Money value={row.budget.amount} />
          </span>
        </div>
        <span className="tnum secondary" style={{ fontWeight: 600 }}>
          {Math.round(row.pct * 100)}%
        </span>
      </div>
      <Meter pct={row.pct} tone={tone} marker={isCurrent ? progress : null} label={`${cat?.name} budget used`} />
      <span className={`status ${status.cls}`}>
        <StatusIcon size={14} />
        <span className="money">{status.text}</span>
      </span>
    </article>
  );
}

export default function Budgets() {
  const { state, dispatch } = useStore();
  const { category, rollup } = useLookups();
  const ledger = useLedger();
  const toast = useToast();
  const [month, setMonth] = useState(currentMonth());
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const today = todayISO();

  const rows = useMemo(() => budgetRows(state.budgets, ledger, rollup, month, today), [state.budgets, ledger, rollup, month, today]);
  const progress = monthProgress(month, today);
  const total = rows.reduce((s, r) => s + r.budget.amount, 0);
  const spent = rows.reduce((s, r) => s + r.spent, 0);

  const budgeted = useMemo(() => new Set(state.budgets.map((b) => b.categoryId)), [state.budgets]);
  const unbudgeted = useMemo(
    () => byCategory(inMonth(ledger, month), 'expense', rollup).filter((r) => r.categoryId && !budgeted.has(r.categoryId)),
    [ledger, rollup, budgeted, month],
  );

  const daysLeft = month === currentMonth() ? daysInMonth(month) - Number(today.slice(8, 10)) + 1 : 0;

  const suggestBudgets = async () => {
    // One click setup: budget each regularly-used category at its 3-month average, rounded up.
    const months = [1, 2, 3].map((i) => addMonths(currentMonth(), -i));
    const sums = new Map<string, number>();
    for (const t of ledger) {
      const parent = rollup(t.categoryId);
      if (t.type !== 'expense' || !parent || !months.some((m) => t.date.startsWith(m))) continue;
      sums.set(parent, (sums.get(parent) ?? 0) + t.base);
    }
    let added = 0;
    for (const [categoryId, sum] of sums) {
      if (budgeted.has(categoryId)) continue;
      const avg = sum / 3;
      const step = avg >= 1_000_000 ? 100_000 : avg >= 100_000 ? 10_000 : 1_000;
      if (!(await dispatch({ type: 'budget/set', budget: { categoryId, amount: Math.ceil(avg / step) * step } }))) return;
      added++;
    }
    toast(added ? `Added ${added} budgets from your recent spending` : 'Not enough history to suggest budgets yet');
  };

  return (
    <>
      <PageHeader
        title="Budgets"
        subtitle="Monthly limits per category. The tick on each bar marks today."
        actions={
          <>
            <MonthSwitcher month={month} onChange={setMonth} />
            <button type="button" className="btn primary" onClick={() => setEditing('new')}>
              <Plus size={16} /> New budget
            </button>
          </>
        }
      />

      {rows.length === 0 ? (
        <div className="card">
          <Empty
            icon={Gauge}
            title="No budgets yet"
            action={
              <div className="row" style={{ marginTop: 8 }}>
                <button type="button" className="btn primary sm" onClick={() => setEditing('new')}>
                  <Plus size={15} /> Create a budget
                </button>
                <button type="button" className="btn sm" onClick={suggestBudgets}>
                  <Copy size={15} /> Suggest from my spending
                </button>
              </div>
            }
          >
            A budget is a monthly limit for one category. We will warn you when you are on pace to go over.
          </Empty>
        </div>
      ) : (
        <>
          <section className="card" style={{ marginBottom: 16 }}>
            <div className="split" style={{ justifyContent: 'space-between', marginBottom: 14, rowGap: 12 }}>
              <div>
                <span className="mini-label">Spent</span>
                <span className="stat-value">
                  <Money value={spent} />
                </span>
              </div>
              <div>
                <span className="mini-label">Budgeted</span>
                <span className="stat-value">
                  <Money value={total} />
                </span>
              </div>
              <div>
                <span className="mini-label">{total - spent >= 0 ? 'Left to spend' : 'Over budget'}</span>
                <span className="stat-value">
                  <Money value={Math.abs(total - spent)} tone={total - spent < 0 ? 'neg' : 'none'} />
                </span>
              </div>
              {daysLeft > 0 && total - spent > 0 && (
                <div>
                  <span className="mini-label">Per day, {daysLeft} days left</span>
                  <span className="stat-value">
                    <Money value={Math.floor((total - spent) / daysLeft)} />
                  </span>
                </div>
              )}
            </div>
            <Meter
              pct={total ? spent / total : 0}
              tone={spent > total ? 'over' : total && spent / total > progress + 0.1 && progress < 1 ? 'warning' : 'ok'}
              marker={progress > 0 && progress < 1 ? progress : null}
              label="Total budget used"
              thick
            />
          </section>

          <div className="tile-grid">
            {rows.map((r) => (
              <BudgetCard key={r.budget.categoryId} row={r} month={month} progress={progress} onEdit={() => setEditing(r.budget.categoryId)} />
            ))}
          </div>
        </>
      )}

      {unbudgeted.length > 0 && (
        <>
          <h2 className="section-title">Spending without a budget</h2>
          <section className="card">
            <div className="list">
              {unbudgeted.map((r) => {
                const cat = category.get(r.categoryId!);
                return (
                  <div key={r.categoryId} className="list-item">
                    <ChipIcon icon={cat?.icon ?? 'other'} color={cat?.color} size="sm" />
                    <span className="list-main">
                      <span className="list-title">{cat?.name}</span>
                    </span>
                    <span className="amount">
                      <Money value={r.amount} />
                    </span>
                    <button type="button" className="btn sm" onClick={() => setEditing(r.categoryId!)}>
                      Set budget
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      )}

      {editing && (
        <BudgetForm
          categoryId={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
