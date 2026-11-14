import { useMemo, useState } from 'react';
import { ChartColumn, X } from 'lucide-react';
import { CategoryBars } from '../components/CategoryBars';
import { ColumnChart, Legend, TrendChart, type Series } from '../components/charts';
import { TransactionRow } from '../components/TransactionList';
import { Empty, Field, Money, PageHeader, Segmented } from '../components/ui';
import { balanceSeries, byCategory, flowsByBucket, inRange, makeBuckets, savingsRate, sortTransactions, totals, type Granularity } from '../lib/calc';
import {
  addDays, addMonths, currentMonth, daysBetween, daysInMonth, formatDate, formatMonthShort, formatMonthShortYear,
  formatShortDate, todayISO,
} from '../lib/dates';
import { useLedger, useLookups, useRates, useStore } from '../lib/store';
import type { CategoryKind, ISODate } from '../lib/types';

type Preset = 'month' | 'last-month' | '30d' | '3m' | '6m' | '12m' | 'ytd' | 'all' | 'custom';

const PRESETS: { value: Preset; label: string }[] = [
  { value: 'month', label: 'This month' },
  { value: 'last-month', label: 'Last month' },
  { value: '30d', label: 'Last 30 days' },
  { value: '3m', label: 'Last 3 months' },
  { value: '6m', label: 'Last 6 months' },
  { value: '12m', label: 'Last 12 months' },
  { value: 'ytd', label: 'Year to date' },
  { value: 'all', label: 'All time' },
  { value: 'custom', label: 'Custom range' },
];

/** Readable bar counts: daily up to ~6 months, weekly up to ~3 years. */
const MAX_DAYS: Record<Granularity, number> = { day: 186, week: 1100, month: Infinity };
const autoGranularity = (days: number): Granularity => (days <= 45 ? 'day' : days <= 210 ? 'week' : 'month');
const GRAN_NOUN: Record<Granularity, string> = { day: 'day', week: 'week', month: 'month' };

const INCOME: Series = { key: 'income', label: 'Income', color: 'var(--c-0)' };
const SPENDING: Series = { key: 'expense', label: 'Spending', color: 'var(--c-1)' };

function rangeFor(preset: Preset, today: ISODate, earliest: ISODate, custom: { from: ISODate; to: ISODate }) {
  const month = currentMonth();
  switch (preset) {
    case 'month':
      return { from: `${month}-01`, to: today };
    case 'last-month': {
      const m = addMonths(month, -1);
      return { from: `${m}-01`, to: `${m}-${daysInMonth(m)}` };
    }
    case '30d':
      return { from: addDays(today, -29), to: today };
    case '3m':
    case '6m':
    case '12m':
      return { from: `${addMonths(month, -(Number(preset.slice(0, -1)) - 1))}-01`, to: today };
    case 'ytd':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case 'all':
      return { from: earliest < today ? earliest : today, to: today };
    case 'custom':
      return custom.from <= custom.to ? custom : { from: custom.to, to: custom.from };
  }
}

export default function Insights() {
  const { state } = useStore();
  const ledger = useLedger();
  const rates = useRates();
  const { category, children, rollup, account } = useLookups();
  const today = todayISO();

  const [preset, setPreset] = useState<Preset>('6m');
  const [custom, setCustom] = useState({ from: addDays(today, -89), to: today });
  const [granPref, setGranPref] = useState<Granularity | 'auto'>('auto');
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subId, setSubId] = useState('');
  const [breakdownKind, setBreakdownKind] = useState<CategoryKind>('expense');

  const earliest = useMemo(() => ledger.reduce((m, t) => (t.date < m ? t.date : m), today), [ledger, today]);
  const { from, to } = rangeFor(preset, today, earliest, custom);
  const days = daysBetween(from, to) + 1;
  const gran: Granularity = granPref !== 'auto' && days <= MAX_DAYS[granPref] ? granPref : autoGranularity(days);

  const selectedCat = categoryId ? category.get(categoryId) : undefined;
  const subs = categoryId ? (children.get(categoryId) ?? []) : [];
  // With a category picked, only its kind of money is relevant.
  const kindFilter: CategoryKind | null = selectedCat ? selectedCat.kind : null;

  const view = useMemo(() => {
    const matches = (t: (typeof ledger)[number]) => {
      if (accountId && t.accountId !== accountId && t.toAccountId !== accountId) return false;
      if (subId) return t.categoryId === subId;
      if (categoryId) return rollup(t.categoryId) === categoryId;
      return true;
    };
    const current = inRange(ledger, from, to).filter(matches);
    const buckets = makeBuckets(from, to, gran);
    const multiYear = from.slice(0, 4) !== to.slice(0, 4);
    const label = (key: string) =>
      gran === 'month' ? (multiYear ? formatMonthShortYear(key) : formatMonthShort(key)) : formatShortDate(key);
    const flows = flowsByBucket(current, buckets).map((f) => ({ ...f, label: label(f.key) }));

    // Balance at the end of each bucket (whole wallet, or one account).
    const ends = buckets.map((b) => b.end);
    const balance = balanceSeries(state, rates, ends, accountId || undefined).map((value, i) => ({ label: flows[i].label, value }));

    // Previous period of the same length, only when history covers all of it.
    const prevTo = addDays(from, -1);
    const prevFrom = addDays(from, -days);
    const prev = earliest <= prevFrom ? totals(inRange(ledger, prevFrom, prevTo).filter(matches)) : null;

    const kind = kindFilter ?? breakdownKind;
    const breakdown = categoryId
      ? byCategory(current, kind) // sub-category level within the selected category
      : byCategory(current, kind, rollup);

    const biggest = sortTransactions(current.filter((t) => t.type === (kind === 'income' ? 'income' : 'expense')))
      .sort((a, b) => b.base - a.base)
      .slice(0, 6);

    return { current, buckets, flows, balance, total: totals(current), prev, breakdown, biggest, kind };
  }, [ledger, state, rates, from, to, days, gran, accountId, categoryId, subId, rollup, kindFilter, breakdownKind, earliest]);

  if (ledger.length === 0) {
    return (
      <>
        <PageHeader title="Insights" />
        <div className="card">
          <Empty icon={ChartColumn} title="Nothing to analyse yet">
            Once you have recorded some transactions, trends and breakdowns will show up here.
          </Empty>
        </div>
      </>
    );
  }

  const series = kindFilter === 'expense' ? [SPENDING] : kindFilter === 'income' ? [INCOME] : [INCOME, SPENDING];
  const rate = savingsRate(view.total);
  const perBucket = (m: number) => Math.round(m / Math.max(view.buckets.length, 1));
  const change = (now: number, before: number | undefined) =>
    before === undefined || before === 0 ? null : (now - before) / before;
  const spendChange = change(view.total.expense, view.prev?.expense);
  const incomeChange = change(view.total.income, view.prev?.income);
  const hasFilters = !!(accountId || categoryId);
  // Four tiles normally; a category filter leaves two, which then share the row.
  const tile = `card ${kindFilter ? 'span-6' : 'span-3'} stat`;

  const pickCategory = (id: string) => {
    const c = category.get(id);
    if (!c) return;
    if (c.parentId) {
      setCategoryId(c.parentId);
      setSubId(c.id);
    } else {
      setCategoryId(c.id);
      setSubId('');
    }
  };

  const changeLine = (value: number | null, upIsGood: boolean) =>
    value === null ? (
      <span className="delta flat">No earlier period to compare</span>
    ) : Math.abs(value) < 0.01 ? (
      <span className="delta flat">Same as the previous {days} days</span>
    ) : (
      <span className={`delta ${(value > 0) === upIsGood ? 'good' : 'bad'}`}>
        {Math.round(Math.abs(value) * 100)}% {value > 0 ? 'more' : 'less'} than the previous {days} days
      </span>
    );

  return (
    <>
      <PageHeader title="Insights" subtitle={`${formatDate(from)} to ${formatDate(to)} · ${days} days`} />

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="filters">
          <Field label="Period">
            <select className="select" value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
              {PRESETS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>
          {preset === 'custom' && (
            <>
              <Field label="From">
                <input type="date" className="input" value={custom.from} max={today} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))} />
              </Field>
              <Field label="To">
                <input type="date" className="input" value={custom.to} max={today} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))} />
              </Field>
            </>
          )}
          <div className="field">
            <span className="field-label">Group by</span>
            <Segmented<Granularity>
              label="Group by"
              block
              value={gran}
              onChange={setGranPref}
              options={(['day', 'week', 'month'] as Granularity[]).map((g) => ({
                value: g,
                label: g === 'day' ? 'Day' : g === 'week' ? 'Week' : 'Month',
                disabled: days > MAX_DAYS[g],
                title: days > MAX_DAYS[g] ? 'Too many bars for this period; pick a shorter range' : undefined,
              }))}
            />
          </div>
          <Field label="Account">
            <select className="select" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">All accounts</option>
              {state.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.archived ? ' (archived)' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Category">
            <select
              className="select"
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setSubId('');
              }}
            >
              <option value="">All categories</option>
              <optgroup label="Spending">
                {state.categories
                  .filter((c) => c.kind === 'expense' && !c.parentId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="Income">
                {state.categories
                  .filter((c) => c.kind === 'income' && !c.parentId)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </optgroup>
            </select>
          </Field>
          <Field label="Sub-category">
            <select className="select" value={subId} onChange={(e) => setSubId(e.target.value)} disabled={!subs.length}>
              <option value="">{categoryId && subs.length ? 'All' : 'Any'}</option>
              {subs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {hasFilters && (
          <div className="filter-summary">
            Showing
            {accountId && (
              <span className="crumb">
                {account.get(accountId)?.name}
                <button type="button" aria-label="Remove account filter" onClick={() => setAccountId('')}>
                  <X size={13} />
                </button>
              </span>
            )}
            {categoryId && (
              <span className="crumb">
                {selectedCat?.name}
                {subId ? ` › ${category.get(subId)?.name}` : ''}
                <button
                  type="button"
                  aria-label="Remove category filter"
                  onClick={() => {
                    setCategoryId('');
                    setSubId('');
                  }}
                >
                  <X size={13} />
                </button>
              </span>
            )}
            <button
              type="button"
              className="btn ghost sm"
              onClick={() => {
                setAccountId('');
                setCategoryId('');
                setSubId('');
              }}
            >
              Clear all
            </button>
          </div>
        )}
      </section>

      <div className="grid">
        {kindFilter !== 'expense' && (
          <div className={tile}>
            <span className="stat-label">Income</span>
            <span className="stat-value">
              <Money value={view.total.income} />
            </span>
            {changeLine(incomeChange, true)}
          </div>
        )}
        {kindFilter !== 'income' && (
          <div className={tile}>
            <span className="stat-label">Spending</span>
            <span className="stat-value">
              <Money value={view.total.expense} />
            </span>
            {changeLine(spendChange, false)}
          </div>
        )}
        {!kindFilter && (
          <div className={tile}>
            <span className="stat-label">Net</span>
            <span className="stat-value">
              <Money value={view.total.net} sign="always" tone={view.total.net < 0 ? 'neg' : 'none'} />
            </span>
            <span className="delta flat">{rate === null ? 'No income in this period' : `${Math.round(rate * 100)}% of income kept`}</span>
          </div>
        )}
        <div className={tile}>
          <span className="stat-label">
            Average {kindFilter === 'income' ? 'income' : 'spending'} per {GRAN_NOUN[gran]}
          </span>
          <span className="stat-value">
            <Money value={perBucket(kindFilter === 'income' ? view.total.income : view.total.expense)} />
          </span>
          <span className="delta flat">
            Over {view.buckets.length} {GRAN_NOUN[gran]}
            {view.buckets.length === 1 ? '' : 's'}
          </span>
        </div>

        <section className={`card ${hasFilters && categoryId ? 'span-12' : 'span-7'}`}>
          <div className="card-header">
            <div>
              <h2 className="card-title">
                {kindFilter === 'expense' ? 'Spending' : kindFilter === 'income' ? 'Income' : 'Income vs spending'}
                {selectedCat ? `: ${subId ? category.get(subId)?.name : selectedCat.name}` : ''}
              </h2>
              <p className="card-subtitle">Per {GRAN_NOUN[gran]}</p>
            </div>
            <Legend series={series} />
          </div>
          <ColumnChart
            data={view.flows}
            series={series}
            caption={`Income and spending per ${GRAN_NOUN[gran]}`}
            footer={
              series.length > 1
                ? (row) => (
                    <>
                      <div className="sep" />
                      <div className="ln">
                        Net
                        <span className="val">
                          <Money value={(row.income ?? 0) - (row.expense ?? 0)} sign="always" />
                        </span>
                      </div>
                    </>
                  )
                : undefined
            }
          />
        </section>

        {!categoryId && (
          <section className="card span-5">
            <div className="card-header">
              <div>
                <h2 className="card-title">{accountId ? `${account.get(accountId)?.name} balance` : 'Net worth'}</h2>
                <p className="card-subtitle">
                  At the end of each {GRAN_NOUN[gran]}, in {state.settings.baseCurrency} at today's rates
                </p>
              </div>
            </div>
            <TrendChart
              data={view.balance}
              series={{ key: 'value', label: accountId ? 'Balance' : 'Net worth', color: 'var(--c-0)' }}
              caption="Balance over time"
            />
          </section>
        )}

        <section className="card span-5">
          <div className="card-header">
            <div>
              <h2 className="card-title">{categoryId ? `Inside ${selectedCat?.name}` : 'By category'}</h2>
              <p className="card-subtitle">
                {categoryId ? 'Sub-categories' : 'Tap a category to drill in'} · <Money value={view.kind === 'income' ? view.total.income : view.total.expense} /> total
              </p>
            </div>
            {!kindFilter && (
              <Segmented<CategoryKind>
                label="Breakdown type"
                value={breakdownKind}
                onChange={setBreakdownKind}
                options={[
                  { value: 'expense', label: 'Spending' },
                  { value: 'income', label: 'Income' },
                ]}
              />
            )}
          </div>
          {view.breakdown.length ? (
            <CategoryBars rows={view.breakdown} limit={8} onSelect={pickCategory} />
          ) : (
            <Empty icon={ChartColumn} title="Nothing in this view" />
          )}
        </section>

        <section className="card span-7">
          <div className="card-header">
            <div>
              <h2 className="card-title">Largest {view.kind === 'income' ? 'income' : 'expenses'}</h2>
              <p className="card-subtitle">Single transactions in this view</p>
            </div>
          </div>
          {view.biggest.length ? (
            <div className="list">
              {view.biggest.map((t) => (
                <TransactionRow key={t.id} tx={t} showDate />
              ))}
            </div>
          ) : (
            <Empty icon={ChartColumn} title="Nothing in this view" />
          )}
        </section>
      </div>
    </>
  );
}
