import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, CircleMinus, TriangleAlert } from 'lucide-react';
import { balanceHealth, cashflowHealth, levelOf, spendingHealth, type HealthLevel } from '../lib/health';
import { todayISO } from '../lib/dates';
import { useLedger, useMoney, useRates, useStore } from '../lib/store';

// Semicircle gauge: needle points left for bad (-1), up for okay (0), right
// for good (+1). The track is a diverging scale (red <-> grey <-> blue) in five
// equal bands that match the five labels, so colour, position and the word
// all say the same thing.

const CX = 100;
const CY = 100;
const R = 78;
const BANDS: { from: number; to: number; cls: string }[] = [
  { from: -1, to: -0.6, cls: 'band-risk' },
  { from: -0.6, to: -0.2, cls: 'band-attention' },
  { from: -0.2, to: 0.2, cls: 'band-okay' },
  { from: 0.2, to: 0.6, cls: 'band-good' },
  { from: 0.6, to: 1, cls: 'band-excellent' },
];

/** Point on the arc for a score in [-1, 1] (-1 = far left, 1 = far right). */
function point(score: number, r = R): [number, number] {
  const theta = Math.PI * (1 - (score + 1) / 2); // pi .. 0
  return [CX + r * Math.cos(theta), CY - r * Math.sin(theta)];
}

function arc(from: number, to: number): string {
  const [x1, y1] = point(from);
  const [x2, y2] = point(to);
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

const LEVEL_ICON: Record<HealthLevel, typeof CircleCheck> = {
  'at-risk': CircleAlert,
  attention: TriangleAlert,
  okay: CircleMinus,
  good: CircleCheck,
  excellent: CircleCheck,
};

function Gauge({
  title,
  score,
  headline,
  detail,
  explain,
}: {
  title: string;
  score: number | null;
  headline: ReactNode;
  detail: ReactNode;
  explain: string;
}) {
  // Start upright and swing to the value after mount, so the needle visibly moves.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(score ?? 0));
    return () => cancelAnimationFrame(id);
  }, [score]);

  const level = score === null ? null : levelOf(score);
  const Icon = level ? LEVEL_ICON[level.level] : CircleMinus;
  const gap = 0.025; // surface gap between bands, in score units

  return (
    <div className={`gauge ${score === null ? 'empty' : ''}`}>
      <div className="gauge-title">{title}</div>
      <svg
        viewBox="0 0 200 116"
        className="gauge-svg"
        role="meter"
        aria-label={`${title} health`}
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuenow={score === null ? undefined : Math.round(score * 100)}
        aria-valuetext={level ? level.label : 'Not enough data'}
      >
        {BANDS.map((b, i) => (
          <path
            key={b.cls}
            d={arc(b.from + (i === 0 ? 0 : gap / 2), b.to - (i === BANDS.length - 1 ? 0 : gap / 2))}
            className={`gauge-band ${b.cls} ${level && score! >= b.from && score! <= b.to ? 'active' : ''}`}
          />
        ))}
        <text x={point(-1, R + 0)[0]} y={CY + 16} className="gauge-end" textAnchor="middle">
          Bad
        </text>
        <text x={point(1, R + 0)[0]} y={CY + 16} className="gauge-end" textAnchor="middle">
          Good
        </text>
        {score !== null && (
          <g className="gauge-needle" style={{ transform: `rotate(${shown * 90}deg)` }}>
            <path d={`M ${CX - 3.5} ${CY} L ${CX} ${CY - R + 12} L ${CX + 3.5} ${CY} Z`} />
          </g>
        )}
        <circle cx={CX} cy={CY} r={7} className="gauge-hub" />
      </svg>
      <div className={`gauge-status ${level?.level ?? ''}`}>
        <Icon size={16} aria-hidden />
        {level ? level.label : 'Not enough data yet'}
      </div>
      <div className="gauge-headline">{headline}</div>
      <div className="gauge-detail">{detail}</div>
      <details className="gauge-explain">
        <summary>How is this measured?</summary>
        <p>{explain}</p>
      </details>
    </div>
  );
}

export function HealthGauges() {
  const { state } = useStore();
  const ledger = useLedger();
  const rates = useRates();
  const fmt = useMoney();
  const today = todayISO();

  const { balance, cashflow, spending } = useMemo(
    () => ({
      balance: balanceHealth(state, ledger, rates, today),
      cashflow: cashflowHealth(ledger, today),
      spending: spendingHealth(ledger, today),
    }),
    [state, ledger, rates, today],
  );

  const pct = (x: number) => `${Math.round(Math.abs(x) * 100)}%`;
  const compact = (m: number) => <span className="money">{fmt(m, { compact: Math.abs(m) >= 10_000_000 })}</span>;

  // Balance reports whichever check is weaker as the headline, the other as detail.
  const runwayLine =
    balance.months === null ? null : balance.available <= 0 ? (
      <>Short-term debts are larger than your cash</>
    ) : (
      <>
        <span className="money">{balance.months.toFixed(1)}</span> months of spending covered
      </>
    );
  const debtLine =
    balance.debtRatio === null || balance.owed === 0 ? (
      <>You owe nothing</>
    ) : balance.debtRatio === Infinity || balance.debtRatio > 1 ? (
      <>You owe more than you own</>
    ) : (
      <>
        You owe <span className="money">{pct(balance.debtRatio)}</span> of what you own
      </>
    );
  const balanceHeadline =
    balance.limitedBy === 'debt' ? debtLine : (runwayLine ?? 'Add accounts and a month of spending to see this');
  const balanceDetail =
    balance.limitedBy === 'debt' ? (
      <>
        {compact(balance.owed)} owed · {compact(balance.owned)} owned{runwayLine && balance.months !== null ? <> · {balance.months.toFixed(1)} months covered</> : null}
      </>
    ) : balance.limitedBy === 'runway' ? (
      <>
        {compact(balance.available)} available · {compact(balance.avgMonthlySpend)} a month · {debtLine}
      </>
    ) : null;

  return (
    <div className="gauges">
      <Gauge
        title="Balance"
        score={balance.score}
        headline={balanceHeadline}
        detail={balanceDetail}
        explain="Two checks; the gauge shows the weaker. Runway: cash, bank, mobile money and savings (overdrafts count as debt) minus credit card debt, divided by your average monthly spending over the last 3 months. Under 1 month is at risk, about 3 is okay, 6 or more is excellent. Debt load: everything you owe, loans included, against everything you own. Owing nothing is excellent, about a third is okay, owing as much as you own is at risk."
      />
      <Gauge
        title="Cash flow"
        score={cashflow.score}
        headline={
          cashflow.rate === null ? (
            cashflow.score === null ? 'No income or spending in the last 90 days' : 'No income in the last 90 days'
          ) : cashflow.rate >= 0 ? (
            <>
              <span className="money">{pct(cashflow.rate)}</span> of income kept
            </>
          ) : (
            <>
              Spending <span className="money">{pct(cashflow.rate)}</span> more than you earn
            </>
          )
        }
        detail={
          cashflow.score === null ? null : (
            <>
              {compact(cashflow.income)} in · {compact(cashflow.expense)} out · last 90 days
            </>
          )
        }
        explain="Income minus spending over the last 90 days, as a share of income. Looking at 90 days smooths out when paydays fall. Spending more than you earn is at risk, keeping about 10% is okay, 35% or more is excellent."
      />
      <Gauge
        title="Spending"
        score={spending.score}
        headline={
          spending.ratio === null ? (
            'Needs a previous month to compare with'
          ) : Math.abs(spending.ratio - 1) < 0.03 ? (
            'About the same as usual by this day'
          ) : (
            <>
              <span className="money">{pct(spending.ratio - 1)}</span> {spending.ratio > 1 ? 'more' : 'less'} than usual by this day
            </>
          )
        }
        detail={
          spending.ratio === null ? null : (
            <>
              {compact(spending.spent)} so far · {compact(spending.usual)} usual
            </>
          )
        }
        explain="What you have spent this month so far, against what you had usually spent by the same day of the month over the last 3 months. Comparing the same days means rent on the 1st does not look like overspending. 40% above usual is at risk, on par is okay, 30% below is excellent."
      />
    </div>
  );
}
