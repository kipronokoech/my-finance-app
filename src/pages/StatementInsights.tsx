import { useMemo, type CSSProperties } from 'react';
import { ColumnChart, Legend, TrendChart, type Series } from '../components/charts';
import { Money } from '../components/ui';
import { formatDate, formatMonthShort, formatMonthShortYear, formatShortDate } from '../lib/dates';
import {
  cashFlowRhythm, feeSummary, fulizaSummary, KIND_LABEL, monthlyFlows, recurringPayments, type MpesaTx, type RecurringPayment,
} from '../lib/mpesa';
import type { ISODate } from '../lib/types';

/** M-PESA statements are always in shillings, whatever the wallet's base currency. */
export function Kes({ value, tone = 'none', sign }: { value: number; tone?: 'none' | 'auto'; sign?: 'always' }) {
  return <Money value={value} currency="KES" tone={tone} sign={sign} />;
}

const IN: Series = { key: 'moneyIn', label: 'Money in', color: 'var(--c-0)' };
const OUT: Series = { key: 'moneyOut', label: 'Money out', color: 'var(--c-1)' };
const BALANCE: Series = { key: 'balance', label: 'Balance', color: 'var(--c-0)' };
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

type Period = { from: ISODate; to: ISODate } | undefined;

function Months({ txs, period }: { txs: MpesaTx[]; period: Period }) {
  const months = useMemo(() => monthlyFlows(txs, period), [txs, period]);
  const multiYear = new Set(months.map((m) => m.month.slice(0, 4))).size > 1;
  const label = (m: string) => (multiYear ? formatMonthShortYear(m) : formatMonthShort(m));
  const data = months.map((m) => ({ label: label(m.month), moneyIn: m.moneyIn, moneyOut: m.moneyOut }));
  return (
    <section className="card span-12" aria-label="Month by month">
      <div className="card-header">
        <div>
          <h2 className="card-title">Month by month</h2>
          <p className="card-subtitle">Money in and out leave out M-Shwari, unit trusts and Fuliza; those show as saved and borrowed. Money out includes fees.</p>
        </div>
        <Legend series={[IN, OUT]} />
      </div>
      <ColumnChart
        data={data}
        series={[IN, OUT]}
        caption="Money in and out per month"
        currency="KES"
        footer={(row) => (
          <>
            <div className="sep" />
            <div className="ln">
              Net
              <span className="val">
                <Kes value={(row.moneyIn ?? 0) - (row.moneyOut ?? 0)} sign="always" />
              </span>
            </div>
          </>
        )}
      />
      <div className="statement-scroll">
        <table className="statement-grid">
          <thead>
            <tr>
              <th>Month</th>
              <th>In</th>
              <th>Out</th>
              <th>Net</th>
              <th>Saved</th>
              <th>Fees</th>
              <th>Fuliza borrowed</th>
              <th>Balance at end</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month}>
                <td>
                  {label(m.month)}
                  {m.partial && <span className="muted"> · part</span>}
                </td>
                <td><Kes value={m.moneyIn} /></td>
                <td><Kes value={m.moneyOut} /></td>
                <td><Kes value={m.net} tone="auto" /></td>
                <td><Kes value={m.saved} /></td>
                <td><Kes value={m.fees} /></td>
                <td><Kes value={m.fulizaDrawn} /></td>
                <td><Kes value={m.endBalance} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Fees({ txs }: { txs: MpesaTx[] }) {
  const f = useMemo(() => feeSummary(txs), [txs]);
  return (
    <section className="card span-6" aria-label="Fees">
      <h2 className="card-title">Fees</h2>
      <p className="card-subtitle">
        <Kes value={f.total} /> over {plural(f.count, 'charge')}, {(f.shareOfSpending * 100).toFixed(1)}% of money out. Each charge is matched to what it was for by its receipt.
      </p>
      <div className="statement-table" role="table" aria-label="Fees by kind">
        {f.byKind.map((g) => (
          <div key={g.kind} role="row">
            <span role="cell">
              {g.kind === 'other' ? 'Not matched' : KIND_LABEL[g.kind]}
              <span className="muted"> · {g.kind === 'other' ? plural(g.count, 'charge') : `${g.count} of ${g.of}`}</span>
            </span>
            <span role="cell"><Kes value={g.fees} /></span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Fuliza({ txs, paidWithFuliza }: { txs: MpesaTx[]; paidWithFuliza: number }) {
  const f = useMemo(() => fulizaSummary(txs), [txs]);
  const repaidSpells = f.spells.filter((s) => s.end).length;
  return (
    <section className="card span-6" aria-label="Fuliza">
      <h2 className="card-title">Fuliza</h2>
      {f.draws === 0 && f.owedAtStart === 0 ? (
        <p className="card-subtitle">No Fuliza in this statement.</p>
      ) : (
        <>
          <p className="card-subtitle">
            A spell runs from the first draw until it is all repaid. Cost is what repaid spells cost over what was borrowed in them.
          </p>
          <div className="statement-pairs">
            <span>Borrowed</span>
            <span>
              <Kes value={f.drawn} /> <span className="muted">· {plural(f.draws, 'draw')}</span>
            </span>
            <span>Repaid</span>
            <Kes value={f.repaid} />
            <span>Spells</span>
            <span className="tnum">{f.spells.length} ({repaidSpells} repaid)</span>
            <span>Days owing</span>
            <span className="tnum">{f.daysOwing}</span>
            <span>Usual time to repay</span>
            <span className="tnum">{f.daysToRepay === 0 ? 'Same day' : plural(f.daysToRepay, 'day')}</span>
            <span>Cost</span>
            <span>
              <Kes value={f.cost} />
              {f.costPer100 !== null && <span className="muted"> · {f.costPer100.toFixed(2)} per 100 borrowed</span>}
            </span>
            {f.owedAtStart > 0 && (
              <>
                <span>Owed when the statement starts</span>
                <Kes value={f.owedAtStart} />
              </>
            )}
            <span>Owed when it ends</span>
            <Kes value={f.owedAtEnd} />
            <span>Payments made with Fuliza</span>
            <span className="tnum">{paidWithFuliza}</span>
          </div>
        </>
      )}
    </section>
  );
}

function Payee({ p }: { p: RecurringPayment }) {
  return (
    <div role="row">
      <span role="cell" className="statement-details">
        {p.name || p.number}
        <span className="muted">
          {' · '}
          {p.type === 'bill'
            ? `${KIND_LABEL[p.kind]}, usually the ${ordinal(p.usualDay!)}${p.next ? `, next ${formatShortDate(p.next)}` : ''}`
            : `${p.timesPerMonth} times a month, ${p.months} of ${p.outOf} months`}
        </span>
      </span>
      <span role="cell">
        <Kes value={p.perMonth} />
        <span className="muted"> /mo</span>
      </span>
    </div>
  );
}

function Recurring({ txs, period }: { txs: MpesaTx[]; period: Period }) {
  const all = useMemo(() => recurringPayments(txs, period), [txs, period]);
  const bills = all.filter((p) => p.type === 'bill');
  const habits = all.filter((p) => p.type === 'habit');
  return (
    <>
      <section className="card span-6" aria-label="Regular bills">
        <h2 className="card-title">Regular bills</h2>
        <p className="card-subtitle">Paid most months, once or twice a month, for about the same amount.</p>
        {bills.length ? (
          <div className="statement-table" role="table" aria-label="Bills">
            {bills.map((p) => <Payee key={p.key} p={p} />)}
          </div>
        ) : (
          <p className="muted statement-none">None found. A statement of three months or more finds them best.</p>
        )}
      </section>
      <section className="card span-6" aria-label="Habits">
        <h2 className="card-title">Habits</h2>
        <p className="card-subtitle">Paid most months, often or by varying amounts. Per month is the usual monthly total.</p>
        {habits.length ? (
          <div className="statement-table" role="table" aria-label="Habit payments">
            {habits.slice(0, 15).map((p) => <Payee key={p.key} p={p} />)}
          </div>
        ) : (
          <p className="muted statement-none">None found.</p>
        )}
      </section>
    </>
  );
}

function Rhythm({ txs }: { txs: MpesaTx[] }) {
  const r = useMemo(() => cashFlowRhythm(txs), [txs]);
  const data = useMemo(() => r.daily.map((d) => ({ label: formatShortDate(d.date), balance: d.balance })), [r]);
  if (!r.daily.length) return null;
  const busiestDay = Math.max(...r.byWeekday.map((d) => d.moneyOut)) || 1;
  const busiestBand = Math.max(...r.byTime.map((b) => b.moneyOut)) || 1;
  return (
    <>
      <section className="card span-12" aria-label="Balance and payday">
        <div className="card-header">
          <div>
            <h2 className="card-title">Balance and payday</h2>
            <p className="card-subtitle">M-PESA balance at the end of each day. Money in M-Shwari or unit trusts is not in it.</p>
          </div>
        </div>
        <TrendChart data={data} series={BALANCE} caption="M-PESA balance at the end of each day" currency="KES" />
        <div className="statement-facts">
          {r.lowest && (
            <div>
              <span className="mini-label">Lowest</span>
              <span>
                <Kes value={r.lowest.balance} /> <span className="muted">on {formatDate(r.lowest.date)}</span>
              </span>
            </div>
          )}
          <div>
            <span className="mini-label">Days below <Kes value={r.threshold} /></span>
            <span className="tnum">
              {r.daysBelow} of {r.daily.length}
            </span>
          </div>
          {r.income ? (
            <>
              <div>
                <span className="mini-label">Regular income</span>
                <span>
                  <span className="statement-details">{r.income.name}</span>
                  <span className="muted">, usually the {ordinal(r.income.usualDay)}</span>
                </span>
              </div>
              {r.cycles.length > 0 && (
                <div>
                  <span className="mini-label">Low after payday</span>
                  <span>{r.daysToLow === 0 ? 'The same day' : `After ${plural(r.daysToLow, 'day')}`} <span className="muted">(usual, {plural(r.cycles.length, 'pay cycle')})</span></span>
                </div>
              )}
              {r.fulizaBeforePayday.of > 0 && (
                <div>
                  <span className="mini-label">Fuliza in the week before payday</span>
                  <span className="tnum">
                    {r.fulizaBeforePayday.draws} of {plural(r.fulizaBeforePayday.of, 'draw')}
                  </span>
                </div>
              )}
            </>
          ) : (
            <div>
              <span className="mini-label">Regular income</span>
              <span className="muted">No payment in found most months</span>
            </div>
          )}
        </div>
      </section>

      <section className="card span-6" aria-label="Spending by weekday">
        <h2 className="card-title">By weekday</h2>
        <p className="card-subtitle">Money out, fees and savings left out.</p>
        <div className="statement-table" role="table" aria-label="Money out by weekday">
          {r.byWeekday.map((d, i) => (
            <div key={WEEKDAYS[i]} role="row" className="statement-bar" style={{ '--share': d.moneyOut / busiestDay } as CSSProperties}>
              <span role="cell">
                {WEEKDAYS[i]} <span className="muted">· {d.count}</span>
              </span>
              <span role="cell"><Kes value={d.moneyOut} /></span>
            </div>
          ))}
        </div>
      </section>

      <section className="card span-6" aria-label="Spending by time of day">
        <h2 className="card-title">By time of day</h2>
        <p className="card-subtitle">When payments were made.</p>
        <div className="statement-table" role="table" aria-label="Money out by time of day">
          {r.byTime.map((b) => (
            <div key={b.band} role="row" className="statement-bar" style={{ '--share': b.moneyOut / busiestBand } as CSSProperties}>
              <span role="cell">
                {b.band} <span className="muted">· {b.hours} · {b.count}</span>
              </span>
              <span role="cell"><Kes value={b.moneyOut} /></span>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

/** The insight sections of the statement preview, in reading order. */
export function StatementInsights({ txs, period, paidWithFuliza }: { txs: MpesaTx[]; period: Period; paidWithFuliza: number }) {
  return (
    <>
      <Months txs={txs} period={period} />
      <Fees txs={txs} />
      <Fuliza txs={txs} paidWithFuliza={paidWithFuliza} />
      <Recurring txs={txs} period={period} />
      <Rhythm txs={txs} />
    </>
  );
}
