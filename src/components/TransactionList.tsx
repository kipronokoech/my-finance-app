import { ArrowLeftRight } from 'lucide-react';
import { formatRelativeDay } from '../lib/dates';
import type { LedgerTx } from '../lib/fx';
import { useLookups, useStore } from '../lib/store';
import { useTxEditor } from './TxEditor';
import { ChipIcon, Money } from './ui';

/** One transaction. Amounts show in the account's currency, with the base value under foreign ones. */
export function TransactionRow({ tx, showDate }: { tx: LedgerTx; showDate?: boolean }) {
  const open = useTxEditor();
  const { category, account } = useLookups();
  const base = useStore().state.settings.baseCurrency;
  const cat = tx.categoryId ? category.get(tx.categoryId) : undefined;
  const parent = cat?.parentId ? category.get(cat.parentId) : undefined;
  const catName = cat ? (parent ? `${parent.name} › ${cat.name}` : cat.name) : 'Uncategorized';
  const from = account.get(tx.accountId);
  const to = tx.toAccountId ? account.get(tx.toAccountId) : undefined;
  const foreign = tx.currency !== base;

  const title = tx.note || (tx.type === 'transfer' ? `Transfer to ${to?.name ?? 'account'}` : catName);
  const meta =
    tx.type === 'transfer'
      ? `${from?.name ?? 'Deleted account'} → ${to?.name ?? 'Deleted account'}`
      : [tx.note ? catName : null, from?.name].filter(Boolean).join(' · ');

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
            <Money value={tx.amount} currency={tx.currency} sign="always" tone="pos" />
          ) : tx.type === 'expense' ? (
            <Money value={-tx.amount} currency={tx.currency} />
          ) : (
            <Money value={tx.amount} currency={tx.currency} className="secondary" />
          )}
        </span>
        {tx.type === 'transfer' && tx.toAmount !== undefined && to ? (
          <span className="list-meta">
            → <Money value={tx.toAmount} currency={to.currency} />
          </span>
        ) : foreign && tx.type !== 'transfer' ? (
          <span className="list-meta">
            ≈ <Money value={tx.type === 'expense' ? -tx.base : tx.base} />
          </span>
        ) : null}
        {showDate && <span className="list-meta">{formatRelativeDay(tx.date)}</span>}
      </span>
    </button>
  );
}

/** Transactions grouped under day headers with each day's net total (base currency). */
export function GroupedTransactions({ txs }: { txs: LedgerTx[] }) {
  const groups: { date: string; items: LedgerTx[] }[] = [];
  for (const t of txs) {
    const last = groups[groups.length - 1];
    if (last && last.date === t.date) last.items.push(t);
    else groups.push({ date: t.date, items: [t] });
  }

  return (
    <div>
      {groups.map((g) => {
        const net = g.items.reduce((s, t) => s + (t.type === 'income' ? t.base : t.type === 'expense' ? -t.base : 0), 0);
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
