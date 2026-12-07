import type { CSSProperties, ReactNode } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatAxis } from '../lib/money';
import { useMoney } from '../lib/store';

// Chart conventions (kept consistent across the app):
//   - colours come from the fixed categorical order: series 1 = --c-0, series 2 = --c-1
//   - columns are capped at 24px, 4px rounded tops, 2px gap between neighbours
//   - lines are 2px; areas are a 10% wash of the line colour
//   - hairline horizontal grid only, no axis lines on the value axis
//   - every chart has a hover tooltip and a screen-reader table; the SVG
//     itself is hidden from assistive tech (accessibilityLayer off) so
//     keyboard users are not dropped into an unlabelled graphic

const axisTick = { fill: 'var(--text-3)', fontSize: 12 };

export interface Series {
  key: string;
  label: string;
  color: string;
}

interface TooltipRow {
  dataKey?: string | number;
  value?: number;
}

function ChartTooltip({
  active,
  payload,
  label,
  series,
  footer,
  currency,
}: {
  active?: boolean;
  payload?: readonly TooltipRow[];
  label?: ReactNode;
  series: Series[];
  footer?: (row: Record<string, number>) => ReactNode;
  currency?: string;
}) {
  const fmt = useMoney();
  if (!active || !payload?.length) return null;
  const row = (payload[0] as { payload?: Record<string, number> }).payload ?? {};
  return (
    <div className="chart-tooltip">
      <div className="ttl">{label}</div>
      {series.map((s) => (
        <div className="ln" key={s.key}>
          {series.length > 1 && <i style={{ '--sw': s.color } as CSSProperties} />}
          {s.label}
          <span className="val">{fmt(row[s.key] ?? 0, { currency })}</span>
        </div>
      ))}
      {footer?.(row)}
    </div>
  );
}

export function Legend({ series }: { series: Series[] }) {
  if (series.length < 2) return null;
  return (
    <div className="legend">
      {series.map((s) => (
        <span key={s.key}>
          <i style={{ '--sw': s.color } as CSSProperties} />
          {s.label}
        </span>
      ))}
    </div>
  );
}

function SrTable({ caption, rows, series, currency }: { caption: string; rows: Record<string, string | number>[]; series: Series[]; currency?: string }) {
  const fmt = useMoney();
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th>Period</th>
          {series.map((s) => (
            <th key={s.key}>{s.label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            <td>{r.label}</td>
            {series.map((s) => (
              <td key={s.key}>{fmt(Number(r[s.key]) || 0, { currency })}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Grouped monthly columns: one group per period, one column per series. */
export function ColumnChart({
  data,
  series,
  caption,
  height = 260,
  footer,
  currency,
}: {
  data: Record<string, string | number>[];
  series: Series[];
  caption: string;
  height?: number;
  footer?: (row: Record<string, number>) => ReactNode;
  /** Currency of the amounts; defaults to the base currency. */
  currency?: string;
}) {
  return (
    <>
      <div className="chart" style={{ height }} aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barGap={2} barCategoryGap="22%" accessibilityLayer={false}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: 'var(--axis)' }} interval="preserveStartEnd" />
            <YAxis tick={axisTick} tickLine={false} axisLine={false} tickFormatter={formatAxis} width={48} />
            <Tooltip
              cursor={{ fill: 'var(--surface-2)' }}
              content={(p) => <ChartTooltip {...(p as object)} series={series} footer={footer} currency={currency} />}
              isAnimationActive={false}
            />
            {series.map((s) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={24} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <SrTable caption={caption} rows={data} series={series} currency={currency} />
    </>
  );
}

/** Single-series trend with a soft area wash, e.g. net worth over time. */
export function TrendChart({
  data,
  series,
  caption,
  height = 260,
  currency,
}: {
  data: Record<string, string | number>[];
  series: Series;
  caption: string;
  /** Pixels, or '100%' to fill a flex parent. */
  height?: number | string;
  /** Currency of the amounts; defaults to the base currency. */
  currency?: string;
}) {
  return (
    <>
      <div className="chart" style={{ height }} aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }} accessibilityLayer={false}>
            <CartesianGrid vertical={false} stroke="var(--grid)" />
            <XAxis dataKey="label" tick={axisTick} tickLine={false} axisLine={{ stroke: 'var(--axis)' }} interval="preserveStartEnd" />
            <YAxis
              tick={axisTick}
              tickLine={false}
              axisLine={false}
              tickFormatter={formatAxis}
              width={48}
              domain={['auto', 'auto']}
            />
            <Tooltip
              cursor={{ stroke: 'var(--axis)', strokeWidth: 1 }}
              content={(p) => <ChartTooltip {...(p as object)} series={[series]} currency={currency} />}
              isAnimationActive={false}
            />
            <Area
              type="monotone"
              dataKey={series.key}
              name={series.label}
              stroke={series.color}
              strokeWidth={2}
              fill={series.color}
              fillOpacity={0.1}
              dot={false}
              activeDot={{ r: 5, fill: series.color, stroke: 'var(--surface)', strokeWidth: 2 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <SrTable caption={caption} rows={data} series={[series]} currency={currency} />
    </>
  );
}
