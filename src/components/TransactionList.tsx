import { ArrowLeftRight } from 'lucide-react';
import { formatRelativeDay } from '../lib/dates';
import { useLookups } from '../lib/store';
import type { Transaction } from '../lib/types';
import { useTxEditor } from './TxEditor';
import { ChipIcon, Money } from './ui';

export function TransactionRow({ tx, showDate }: { tx: Transaction; showDate?: boolean }) {
  const open = useTxEditor();
  const { category, account } = useLookups();
  const cat = tx.categoryId ? category.get(tx.categoryId) : undefined;
  const from = account.get(tx.accountId);
  const to = tx.toAccountId ? account.get(tx.toAccountId) : undefined;

  const title =
    tx.note || (tx.type === 'transfer' ? `Transfer to ${to?.name ?? 'account'}` : (cat?.name ?? 'Uncategorized'));
  const meta =
    tx.type === 'transfer'
      ? `${from?.name ?? 'Deleted account'} → ${to?.name ?? 'Deleted account'}`
      : [tx.note ? (cat?.name ?? 'Uncategorized') : null, from?.name].filter(Boolean).join(' · ');

  return (
    <button type="button" className="list-item" onClick={() => open({ id: tx.id })}>
      {tx.type === 'transfer' ? (
        <ChipIcon icon={ArrowLeftRight} neutral />
      ) : (
        <ChipIcon icon={cat?.icon ?? 'other'} color={cat?.color} neutral={!cat} />
      )}
      <span className="list-main">
        <span className="list-title">{title}</span>
        <span className="list-meta">{meta}</span>
      </span>
      <span className="list-end">
        <span className="amount">
          {tx.type === 'income' ? (
            <Money value={tx.amount} sign="always" tone="pos" />
          ) : tx.type === 'expense' ? (
            <Money value={-tx.amount} />
          ) : (
            <Money value={tx.amount} className="secondary" />
          )}
        </span>
        {showDate && <span className="list-meta">{formatRelativeDay(tx.date)}</span>}
      </span>
    </button>
  );
}

/** Transactions grouped under day headers with each day's net total. */
export function GroupedTransactions({ txs }: { txs: Transaction[] }) {
  const groups: { date: string; items: Transaction[] }[] = [];
  for (const t of txs) {
    const last = groups[groups.length - 1];
    if (last && last.date === t.date) last.items.push(t);
    else groups.push({ date: t.date, items: [t] });
  }

  return (
    <div>
      {groups.map((g) => {
        const net = g.items.reduce((s, t) => s + (t.type === 'income' ? t.amount : t.type === 'expense' ? -t.amount : 0), 0);
        return (
          <section className="day-group" key={g.date}>
            <div className="day-header">
              <span>{formatRelativeDay(g.date)}</span>
              {net !== 0 && <Money value={net} sign="always" />}
            </div>
            <div className="list">
              {g.items.map((t) => (
                <TransactionRow key={t.id} tx={t} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
