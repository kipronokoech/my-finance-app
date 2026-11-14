import { useMemo, useState } from 'react';
import { ChartColumn } from 'lucide-react';
import { CategoryBars } from '../components/CategoryBars';
import { ColumnChart, Legend, TrendChart } from '../components/charts';
import { TransactionRow } from '../components/TransactionList';
import { Empty, Money, PageHeader, Segmented } from '../components/ui';
import { byCategory, monthlyFlows, netWorthSeries, totals } from '../lib/calc';
import { addMonths, currentMonth, formatMonthShort, formatMonthShortYear, lastMonths } from '../lib/dates';
import { useLookups, useStore } from '../lib/store';

const INCOME = { key: 'income', label: 'Income', color: 'var(--c-0)' };
const SPENDING = { key: 'expense', label: 'Spending', color: 'var(--c-1)' };
const NET_WORTH = { key: 'value', label: 'Net worth', color: 'var(--c-0)' };

type Range = '3' | '6' | '12';

export default function Insights() {
  const { state } = useStore();
  const { category } = useLookups();
  const [range, setRange] = useState<Range>('6');
  const [trendCat, setTrendCat] = useState('');

  const n = Number(range);
  const month = currentMonth();
  const months = useMemo(() => lastMonths(month, n), [month, n]);
  const label = n > 6 ? formatMonthShortYear : formatMonthShort;

  const data = useMemo(() => {
    const inRange = state.transactions.filter((t) => t.date >= `${months[0]}-01` && t.date.slice(0, 7) <= month);
    const flows = monthlyFlows(state.transactions, months);
    // Averages use complete months only; the month in progress would drag them down.
    const complete = flows.filter((f) => f.month < month);
    const basis = complete.length ? complete : flows;
    const avgIncome = basis.reduce((s, f) => s + f.income, 0) / basis.length;
    const avgSpend = basis.reduce((s, f) => s + f.expense, 0) / basis.length;
    const cats = byCategory(inRange);
    // Compare with the n months before, but only when history covers that
    // whole period; otherwise a half-empty period inflates the change.
    const prevStart = addMonths(months[0], -n);
    const earliest = state.transactions.reduce((min, t) => (t.date < min ? t.date : min), '9999-12-31');
    const prevComplete = earliest.slice(0, 7) <= prevStart;
    const prevSpend = prevComplete
      ? state.transactions
          .filter((t) => t.type === 'expense' && t.date >= `${prevStart}-01` && t.date < `${months[0]}-01`)
          .reduce((s, t) => s + t.amount, 0) / n
      : 0;
    const biggest = inRange
      .filter((t) => t.type === 'expense')
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);
    return {
      flows: flows.map((f) => ({ ...f, label: label(f.month) })),
      nw: netWorthSeries(state, months).map((p) => ({ ...p, label: label(p.month) })),
      avgIncome,
      avgSpend,
      completeCount: complete.length,
      cats,
      total: totals(inRange),
      prevSpend,
      biggest,
    };
  }, [state, months, month, n, label]);

  const topCat = data.cats[0];
  const rate = data.avgIncome > 0 ? (data.avgIncome - data.avgSpend) / data.avgIncome : null;
  const selectedCat = trendCat || topCat?.categoryId || '';
  const catTrend = useMemo(
    () =>
      months.map((m) => ({
        label: label(m),
        amount: state.transactions
          .filter((t) => t.type === 'expense' && t.categoryId === selectedCat && t.date.startsWith(m))
          .reduce((s, t) => s + t.amount, 0),
      })),
    [months, state.transactions, selectedCat, label],
  );

  if (state.transactions.length === 0) {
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

  const spendChange = data.prevSpend > 0 ? (data.avgSpend - data.prevSpend) / data.prevSpend : null;

  return (
    <>
      <PageHeader
        title="Insights"
        subtitle="Patterns in your money over time."
        actions={
          <Segmented
            label="Range"
            value={range}
            onChange={setRange}
            options={[
              { value: '3', label: '3 months' },
              { value: '6', label: '6 months' },
              { value: '12', label: '12 months' },
            ]}
          />
        }
      />

      <div className="grid">
        <div className="card span-3 stat">
          <span className="stat-label">Average monthly income</span>
          <span className="stat-value">
            <Money value={Math.round(data.avgIncome)} />
          </span>
          <span className="delta flat">
            {data.completeCount ? `Over ${data.completeCount} complete months` : 'This month so far'}
          </span>
        </div>
        <div className="card span-3 stat">
          <span className="stat-label">Average monthly spending</span>
          <span className="stat-value">
            <Money value={Math.round(data.avgSpend)} />
          </span>
          {spendChange !== null && (
            <span className={`delta ${spendChange > 0.02 ? 'bad' : spendChange < -0.02 ? 'good' : 'flat'}`}>
              {Math.abs(spendChange) < 0.01
                ? `About the same as the ${n} months before`
                : `${Math.round(Math.abs(spendChange) * 100)}% ${spendChange > 0 ? 'more' : 'less'} than the ${n} months before`}
            </span>
          )}
        </div>
        <div className="card span-3 stat">
          <span className="stat-label">Savings rate</span>
          <span className="stat-value">
            <span className="money">{rate === null ? '–' : `${Math.round(rate * 100)}%`}</span>
          </span>
          <span className="delta flat">
            {rate === null ? 'No income recorded' : rate >= 0.2 ? 'Healthy: 20% or more' : rate >= 0 ? 'Aim for 20% if you can' : 'Spending more than you earn'}
          </span>
        </div>
        <div className="card span-3 stat">
          <span className="stat-label">Biggest category</span>
          <span className="stat-value truncate">{topCat ? (category.get(topCat.categoryId ?? '')?.name ?? 'Uncategorized') : '–'}</span>
          {topCat && data.total.expense > 0 && (
            <span className="delta flat">{Math.round((topCat.amount / data.total.expense) * 100)}% of all spending</span>
          )}
        </div>

        <section className="card span-7">
          <div className="card-header">
            <div>
              <h2 className="card-title">Income vs spending</h2>
              <p className="card-subtitle">Per month, including the month in progress</p>
            </div>
            <Legend series={[INCOME, SPENDING]} />
          </div>
          <ColumnChart
            data={data.flows}
            series={[INCOME, SPENDING]}
            caption="Income and spending per month"
            footer={(row) => (
              <>
                <div className="sep" />
                <div className="ln">
                  Net
                  <span className="val">
                    <Money value={(row.income ?? 0) - (row.expense ?? 0)} sign="always" />
                  </span>
                </div>
              </>
            )}
          />
        </section>

        <section className="card span-5">
          <div className="card-header">
            <div>
              <h2 className="card-title">Net worth</h2>
              <p className="card-subtitle">At the end of each month</p>
            </div>
          </div>
          <TrendChart data={data.nw} series={NET_WORTH} caption="Net worth at month end" />
        </section>

        <section className="card span-5">
          <div className="card-header">
            <div>
              <h2 className="card-title">Spending by category</h2>
              <p className="card-subtitle">
                Last {n} months · <Money value={data.total.expense} /> total
              </p>
            </div>
          </div>
          {data.cats.length ? <CategoryBars rows={data.cats} limit={8} /> : <Empty icon={ChartColumn} title="No spending in this period" />}
        </section>

        <div className="span-7 stack">
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Category over time</h2>
                <p className="card-subtitle">Monthly spending in one category</p>
              </div>
              <select className="select" style={{ width: 'auto', maxWidth: 200 }} value={selectedCat} onChange={(e) => setTrendCat(e.target.value)} aria-label="Category">
                {state.categories
                  .filter((c) => c.kind === 'expense')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </div>
            <ColumnChart
              data={catTrend}
              series={[{ key: 'amount', label: category.get(selectedCat)?.name ?? 'Spending', color: 'var(--c-0)' }]}
              caption="Monthly spending in the selected category"
              height={220}
            />
          </section>
          {data.biggest.length > 0 && (
            <section className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Largest expenses</h2>
                  <p className="card-subtitle">Single transactions, last {n} months</p>
                </div>
              </div>
              <div className="list">
                {data.biggest.map((t) => (
                  <TransactionRow key={t.id} tx={t} showDate />
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
