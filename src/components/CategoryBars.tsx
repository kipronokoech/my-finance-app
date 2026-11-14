import { href } from '../lib/router';
import { useLookups } from '../lib/store';
import type { MonthKey } from '../lib/types';
import { ChipIcon, Money } from './ui';

/**
 * Ranked horizontal bars: one hue for all bars (it encodes magnitude, not
 * identity); the icon and name carry identity. Each row links to the
 * matching transactions.
 */
export function CategoryBars({
  rows,
  limit = 6,
  month,
}: {
  rows: { categoryId: string | undefined; amount: number }[];
  limit?: number;
  month?: MonthKey;
}) {
  const { category } = useLookups();
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const top = rows.slice(0, limit);
  const rest = rows.slice(limit).reduce((s, r) => s + r.amount, 0);
  const max = Math.max(top[0]?.amount ?? 0, rest, 1);

  const shown = [...top.map((r) => ({ ...r, other: false })), ...(rest > 0 ? [{ categoryId: undefined, amount: rest, other: true }] : [])];

  return (
    <div className="bars">
      {shown.map((r) => {
        const cat = r.categoryId ? category.get(r.categoryId) : undefined;
        const label = r.other ? `Other categories (${rows.length - limit})` : (cat?.name ?? 'Uncategorized');
        const share = total > 0 ? Math.round((r.amount / total) * 100) : 0;
        const inner = (
          <>
            <ChipIcon icon={r.other ? 'other' : (cat?.icon ?? 'other')} color={r.other ? undefined : cat?.color} neutral={r.other || !cat} size="sm" />
            <span className="bar-label">
              {label} <span className="muted tnum" style={{ fontWeight: 500 }}>· {share}%</span>
            </span>
            <span className="bar-value">
              <Money value={r.amount} />
            </span>
            <span className="bar-track">
              <span style={{ width: `${(r.amount / max) * 100}%` }} />
            </span>
          </>
        );
        return r.other || !r.categoryId ? (
          <div className="bar-row" key={label}>
            {inner}
          </div>
        ) : (
          <a className="bar-row" key={r.categoryId} href={href('/transactions', { category: r.categoryId, month })}>
            {inner}
          </a>
        );
      })}
    </div>
  );
}
