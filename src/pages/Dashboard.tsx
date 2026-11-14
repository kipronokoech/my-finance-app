import { useMemo } from 'react';
import { ArrowRight, Check, CircleAlert, Gauge, Plus, Receipt, Target, TriangleAlert, Wallet, Zap } from 'lucide-react';
import { ColumnChart, Legend, TrendChart } from '../components/charts';
import { CategoryBars } from '../components/CategoryBars';
import { useToast } from '../components/feedback';
import { HealthGauges } from '../components/HealthGauges';
import { TemplateButton } from '../components/QuickAdd';
import { TransactionRow } from '../components/TransactionList';
import { useTxEditor } from '../components/TxEditor';
import { ChipIcon, Delta, Empty, Meter, Money } from '../components/ui';
import {
  accountBalances, budgetRows, byCategory, goalStatus, inMonth, monthlyFlows, monthProgress, netWorth,
  netWorthSeries, safeToSpend, savingsRate, sortTransactions, totals, upcoming,
} from '../lib/calc';
import { addMonths, currentMonth, formatDue, formatMonth, formatMonthShort, lastMonths, todayISO } from '../lib/dates';
import { ACCOUNT_TYPES } from '../lib/defaults';
import { href } from '../lib/router';
import { useLedger, useLookups, useRates, useStore } from '../lib/store';

function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

const INCOME = { key: 'income', label: 'Income', color: 'var(--c-0)' };
const SPENDING = { key: 'expense', label: 'Spending', color: 'var(--c-1)' };
const NET_WORTH = { key: 'value', label: 'Net worth', color: 'var(--c-0)' };

export default function Dashboard() {
  const { state, dispatch } = useStore();
  const { category, account, rollup } = useLookups();
  const ledger = useLedger();
  const rates = useRates();
  const openTx = useTxEditor();
  const toast = useToast();
  const today = todayISO();
  const month = currentMonth();
  const dayOfMonth = Number(today.slice(8, 10));

  const data = useMemo(() => {
    const balances = accountBalances(state);
    const nw = netWorth(state.accounts, balances, rates);
    const nwSeries = netWorthSeries(state, rates, lastMonths(month, 12));
    const thisMonth = totals(inMonth(ledger, month));
    // Compare like with like: this month so far vs the same days of last month.
    const prevMonth = addMonths(month, -1);
    const prevSameDay = `${prevMonth}-${String(dayOfMonth).padStart(2, '0')}`;
    const lastMonthToDate = totals(inMonth(ledger, prevMonth).filter((t) => t.date <= prevSameDay));
    const flows = monthlyFlows(ledger, lastMonths(month, 6)).map((f) => ({
      ...f,
      label: formatMonthShort(f.month),
    }));
    const budgets = budgetRows(state.budgets, ledger, rollup, month, today);
    const safe = safeToSpend(budgets, month, today);
    const spending = byCategory(inMonth(ledger, month), 'expense', rollup);
    const recent = sortTransactions(ledger).slice(0, 7);
    const bills = upcoming(state.recurring, 14, today);
    return { balances, nw, nwSeries, thisMonth, lastMonthToDate, flows, budgets, safe, spending, recent, bills };
  }, [state, ledger, rates, rollup, month, today, dayOfMonth]);

  const { nw, thisMonth, lastMonthToDate } = data;
  const rate = savingsRate(thisMonth);
  const budgetTotal = data.budgets.reduce((s, r) => s + r.budget.amount, 0);
  const budgetSpent = data.budgets.reduce((s, r) => s + r.spent, 0);
  const atRisk = data.budgets.filter((r) => r.health !== 'ok').slice(0, 3);
  const activeAccounts = state.accounts.filter((a) => !a.archived);
  const goals = state.goals.map((g) => ({ goal: g, status: goalStatus(g, today) })).filter((g) => !g.status.done);

  const payBill = (id: string, nextDate: string, name: string) => {
    // Catching up on a past due date records it on that date; paying early records today.
    dispatch({ type: 'recurring/post', id, date: nextDate <= today ? nextDate : today });
    toast(`${name} recorded`);
  };

  return (
    <>
      <header className="page-header">
        <div>
          <h1 className="page-title">
            {greeting()}
            {state.settings.name ? `, ${state.settings.name}` : ''}
          </h1>
          <p className="page-subtitle">Here is where you stand for {formatMonth(month)}.</p>
        </div>
      </header>

      <section className="card" style={{ marginBottom: 16 }} aria-label="Financial health">
        <HealthGauges />
      </section>

      <div className="grid">
        {/* Net worth: the one hero figure on this page */}
        <section className="card span-5" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="hero-label">Net worth</div>
              <div className="hero-value">
                <Money value={nw.total} />
              </div>
              <Delta
                current={nw.total}
                previous={data.nwSeries[data.nwSeries.length - 2]?.value ?? 0}
                upIsGood
                period="the end of last month"
              />
            </div>
            <a href="#/accounts" className="card-link">
              Accounts <ArrowRight size={14} />
            </a>
          </div>
          <div style={{ flex: 1, minHeight: 180, margin: '0 -8px', display: 'flex', flexDirection: 'column' }}>
            <TrendChart
              data={data.nwSeries.map((p) => ({ label: formatMonthShort(p.month), value: p.value }))}
              series={NET_WORTH}
              caption="Net worth at the end of each month"
              height="100%"
            />
          </div>
          <div className="split">
            <div>
              <span className="mini-label">Assets</span>
              <span className="mini-value">
                <Money value={nw.assets} />
              </span>
            </div>
            <div>
              <span className="mini-label">Debts</span>
              <span className="mini-value">
                <Money value={nw.liabilities} />
              </span>
            </div>
          </div>
        </section>

        {/* This month */}
        <section className="span-7 grid" style={{ gap: 16 }}>
          <div className="card span-4 keep-half stat">
            <span className="stat-label">Income this month</span>
            <span className="stat-value">
              <Money value={thisMonth.income} />
            </span>
            <Delta current={thisMonth.income} previous={lastMonthToDate.income} upIsGood period="this point last month" />
          </div>
          <div className="card span-4 keep-half stat">
            <span className="stat-label">Spent this month</span>
            <span className="stat-value">
              <Money value={thisMonth.expense} />
            </span>
            <Delta current={thisMonth.expense} previous={lastMonthToDate.expense} upIsGood={false} period="this point last month" />
          </div>
          <div className="card span-4 stat">
            <span className="stat-label">Left over</span>
            <span className="stat-value">
              <Money value={thisMonth.net} tone={thisMonth.net < 0 ? 'neg' : 'none'} />
            </span>
            <span className="delta flat">{rate === null ? 'No income yet this month' : `${Math.round(rate * 100)}% of income saved`}</span>
          </div>
          <div className="card span-12">
            <div className="card-header" style={{ marginBottom: 8 }}>
              <div>
                <h2 className="card-title">Cash flow</h2>
                <p className="card-subtitle">Income and spending, last 6 months</p>
              </div>
              <Legend series={[INCOME, SPENDING]} />
            </div>
            <ColumnChart
              data={data.flows}
              series={[INCOME, SPENDING]}
              caption="Income and spending per month"
              height={190}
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
          </div>
        </section>

        {/* Safe to spend */}
        <section className="card span-4">
          <div className="card-header">
            <h2 className="card-title">Safe to spend</h2>
            <a href="#/budgets" className="card-link">
              Budgets <ArrowRight size={14} />
            </a>
          </div>
          {data.budgets.length === 0 ? (
            <Empty icon={Gauge} title="No budgets yet" action={<a className="btn sm" href="#/budgets">Set a budget</a>}>
              Set monthly limits and we will tell you how much you can spend each day.
            </Empty>
          ) : (
            <div className="stack" style={{ gap: 14 }}>
              <div>
                <div className="stat-value">
                  <Money value={data.safe.perDay} />
                  <span className="muted" style={{ fontSize: 14, fontWeight: 500 }}>
                    {' '}
                    / day
                  </span>
                </div>
                <p className="muted" style={{ fontSize: 13 }}>
                  <Money value={data.safe.left} /> left across your budgets for the next {data.safe.daysLeft}{' '}
                  {data.safe.daysLeft === 1 ? 'day' : 'days'}
                </p>
              </div>
              <div className="stack" style={{ gap: 6 }}>
                <Meter
                  pct={budgetTotal ? budgetSpent / budgetTotal : 0}
                  tone={budgetSpent > budgetTotal ? 'over' : budgetSpent / budgetTotal > monthProgress(month, today) + 0.1 ? 'warning' : 'ok'}
                  marker={monthProgress(month, today)}
                  label="Total budget used"
                  thick
                />
                <div className="row muted" style={{ fontSize: 12.5, justifyContent: 'space-between' }}>
                  <span>
                    <Money value={budgetSpent} /> of <Money value={budgetTotal} />
                  </span>
                  <span>{Math.round(monthProgress(month, today) * 100)}% of month gone</span>
                </div>
              </div>
              {atRisk.length > 0 ? (
                <div className="list">
                  {atRisk.map((r) => {
                    const cat = category.get(r.budget.categoryId);
                    return (
                      <a key={r.budget.categoryId} className="list-item" href="#/budgets" style={{ padding: '6px 12px' }}>
                        <ChipIcon icon={cat?.icon ?? 'other'} color={cat?.color} size="sm" />
                        <span className="list-main">
                          <span className="list-title">{cat?.name ?? 'Uncategorized'}</span>
                        </span>
                        <span className={`status ${r.health}`}>
                          {r.health === 'over' ? <CircleAlert size={14} /> : <TriangleAlert size={14} />}
                          {r.health === 'over' ? 'Over budget' : 'Running hot'}
                        </span>
                      </a>
                    );
                  })}
                </div>
              ) : (
                <p className="status good">
                  <Check size={14} /> Every budget is on track
                </p>
              )}
            </div>
          )}
        </section>

        {/* Spending by category */}
        <section className="card span-4">
          <div className="card-header">
            <div>
              <h2 className="card-title">Where your money went</h2>
              <p className="card-subtitle">{formatMonth(month)}</p>
            </div>
            <a href="#/insights" className="card-link">
              Insights <ArrowRight size={14} />
            </a>
          </div>
          {data.spending.length === 0 ? (
            <Empty icon={Receipt} title="No spending yet this month" />
          ) : (
            <CategoryBars rows={data.spending} limit={5} month={month} />
          )}
        </section>

        {/* Upcoming bills */}
        <section className="card span-4">
          <div className="card-header">
            <div>
              <h2 className="card-title">Coming up</h2>
              <p className="card-subtitle">Bills and income due in the next 14 days</p>
            </div>
            <a href="#/recurring" className="card-link">
              All <ArrowRight size={14} />
            </a>
          </div>
          {data.bills.length === 0 ? (
            <Empty icon={Check} title="Nothing due soon">
              Add rent, subscriptions and salary under Bills &amp; recurring to see them here.
            </Empty>
          ) : (
            <div className="list">
              {data.bills.slice(0, 5).map(({ item, daysAway }) => {
                const cat = item.categoryId ? category.get(item.categoryId) : undefined;
                return (
                  <div key={item.id} className="list-item">
                    <ChipIcon icon={cat?.icon ?? 'repeat'} color={cat?.color} size="sm" />
                    <span className="list-main">
                      <span className="list-title">{item.name}</span>
                      <span className={`list-meta ${daysAway < 0 ? 'neg' : ''}`}>{formatDue(item.nextDate, today)}</span>
                    </span>
                    <span className="list-end">
                      <span className="amount">
                        <Money
                          value={item.type === 'income' ? item.amount : -item.amount}
                          currency={account.get(item.accountId)?.currency}
                          tone={item.type === 'income' ? 'pos' : 'none'}
                          sign={item.type === 'income' ? 'always' : 'auto'}
                        />
                      </span>
                    </span>
                    {daysAway <= 3 && (
                      <button type="button" className="btn sm" onClick={() => payBill(item.id, item.nextDate, item.name)}>
                        {item.type === 'income' ? 'Received' : 'Paid'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent activity */}
        <section className="card span-8">
          <div className="card-header">
            <h2 className="card-title">Recent transactions</h2>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn sm" onClick={() => openTx()}>
                <Plus size={15} /> Add
              </button>
              <a href="#/transactions" className="card-link">
                See all <ArrowRight size={14} />
              </a>
            </div>
          </div>
          {data.recent.length === 0 ? (
            <Empty
              icon={Receipt}
              title="No transactions yet"
              action={
                <button type="button" className="btn primary sm" onClick={() => openTx()}>
                  <Plus size={15} /> Add your first one
                </button>
              }
            >
              Record what you spend and earn. Press N anywhere to add one quickly.
            </Empty>
          ) : (
            <div className="list">
              {data.recent.map((t) => (
                <TransactionRow key={t.id} tx={t} showDate />
              ))}
            </div>
          )}
        </section>

        {/* Quick add, goals, accounts */}
        <section className="span-4 stack">
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Quick add</h2>
              <a href="#/templates" className="card-link">
                Templates <ArrowRight size={14} />
              </a>
            </div>
            {state.templates.length === 0 ? (
              <Empty icon={Zap} title="No templates yet" action={<a className="btn sm" href="#/templates">Create a template</a>}>
                Save things you record often, like coffee or bus fare, and add them in one tap.
              </Empty>
            ) : (
              <div className="quick-grid">
                {state.templates.slice(0, 6).map((t) => (
                  <TemplateButton key={t.id} template={t} />
                ))}
              </div>
            )}
          </div>
          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Savings goals</h2>
              <a href="#/goals" className="card-link">
                All <ArrowRight size={14} />
              </a>
            </div>
            {goals.length === 0 ? (
              <Empty icon={Target} title="No active goals" action={<a className="btn sm" href="#/goals">Create a goal</a>} />
            ) : (
              <div className="stack" style={{ gap: 14 }}>
                {goals.slice(0, 3).map(({ goal, status }) => (
                  <a key={goal.id} href="#/goals" className="stack" style={{ gap: 6 }}>
                    <div className="row" style={{ gap: 10 }}>
                      <ChipIcon icon={goal.icon} color={goal.color} size="sm" />
                      <span className="list-title" style={{ flex: 1 }}>
                        {goal.name}
                      </span>
                      <span className="muted tnum" style={{ fontSize: 12.5 }}>
                        {Math.round(status.pct * 100)}%
                      </span>
                    </div>
                    <Meter pct={status.pct} label={`${goal.name} progress`} />
                  </a>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Accounts</h2>
              <a href="#/accounts" className="card-link">
                Manage <ArrowRight size={14} />
              </a>
            </div>
            {activeAccounts.length === 0 ? (
              <Empty icon={Wallet} title="No accounts" />
            ) : (
              <div className="list">
                {activeAccounts.map((a) => (
                  <a key={a.id} className="list-item" href={href('/transactions', { account: a.id })} style={{ padding: '7px 12px' }}>
                    <ChipIcon icon={ACCOUNT_TYPES[a.type].icon} color={a.color} size="sm" />
                    <span className="list-main">
                      <span className="list-title">{account.get(a.id)?.name}</span>
                    </span>
                    <span className="amount">
                      <Money value={data.balances.get(a.id) ?? 0} currency={a.currency} tone={(data.balances.get(a.id) ?? 0) < 0 ? 'neg' : 'none'} />
                    </span>
                  </a>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
