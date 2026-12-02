import { useMemo, useState } from 'react';
import { Download, Plus, Receipt, Search, X } from 'lucide-react';
import { CategoryOptions } from '../components/CategoryPicker';
import { useToast } from '../components/feedback';
import { GroupedTransactions } from '../components/TransactionList';
import { useTxEditor } from '../components/TxEditor';
import { Empty, Money, MonthSwitcher, PageHeader, Segmented } from '../components/ui';
import { sortTransactions, totals } from '../lib/calc';
import { currentMonth } from '../lib/dates';
import { exportCsv } from '../lib/io';
import { useRoute } from '../lib/router';
import { useLedger, useLookups, useStore } from '../lib/store';
import type { TxType } from '../lib/types';

const PAGE_SIZE = 150;

export default function Transactions() {
  const { state } = useStore();
  const { category, account, rollup } = useLookups();
  const ledger = useLedger();
  const { params } = useRoute();
  const openTx = useTxEditor();
  const toast = useToast();

  // Deep links (from the dashboard, accounts, budgets) pre-set the filters.
  // A month in the link pins that month; an account or category alone means "all of its history".
  const [scope, setScope] = useState<'month' | 'all'>(
    params.get('month') || !(params.get('account') || params.get('category')) ? 'month' : 'all',
  );
  const [month, setMonth] = useState(params.get('month') ?? currentMonth());
  const [query, setQuery] = useState('');
  const [type, setType] = useState<TxType | ''>((params.get('type') as TxType) ?? '');
  const [accountId, setAccountId] = useState(params.get('account') ?? '');
  const [categoryId, setCategoryId] = useState(params.get('category') ?? '');
  const [limit, setLimit] = useState(PAGE_SIZE);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortTransactions(
      ledger.filter((t) => {
        if (scope === 'month' && !t.date.startsWith(month)) return false;
        if (type && t.type !== type) return false;
        if (accountId && t.accountId !== accountId && t.toAccountId !== accountId) return false;
        // A top-level category also matches its sub-categories.
        if (categoryId && t.categoryId !== categoryId && rollup(t.categoryId) !== categoryId) return false;
        if (q) {
          const hay = [t.note, t.categoryId && category.get(t.categoryId)?.name, account.get(t.accountId)?.name, (t.amount / 100).toFixed(2)]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      }),
    );
  }, [ledger, scope, month, type, accountId, categoryId, query, category, account, rollup]);

  const sum = totals(filtered);
  const hasFilters = !!(query || type || accountId || categoryId);
  const clearFilters = () => {
    setQuery('');
    setType('');
    setAccountId('');
    setCategoryId('');
  };


  return (
    <>
      <PageHeader
        title="Transactions"
        subtitle={`${filtered.length} ${filtered.length === 1 ? 'transaction' : 'transactions'}`}
        actions={
          <>
            <button type="button" className="btn" onClick={() => void exportCsv(state, filtered).catch((e) => toast(`Export failed: ${e instanceof Error ? e.message : e}`))} disabled={!filtered.length}>
              <Download size={16} /> Export CSV
            </button>
            <button type="button" className="btn primary" onClick={() => openTx()}>
              <Plus size={16} /> Add
            </button>
          </>
        }
      />

      <div className="toolbar">
        <Segmented
          label="Period"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'month', label: 'Month' },
            { value: 'all', label: 'All time' },
          ]}
        />
        {scope === 'month' && <MonthSwitcher month={month} onChange={setMonth} />}
      </div>

      <div className="toolbar">
        <div className="input-group">
          <Search size={16} />
          <input
            className="input"
            type="search"
            placeholder="Search notes, categories, amounts"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search transactions"
          />
        </div>
        <select className="select" value={type} onChange={(e) => setType(e.target.value as TxType | '')} aria-label="Type">
          <option value="">All types</option>
          <option value="expense">Expenses</option>
          <option value="income">Income</option>
          <option value="transfer">Transfers</option>
        </select>
        <select className="select" value={accountId} onChange={(e) => setAccountId(e.target.value)} aria-label="Account">
          <option value="">All accounts</option>
          {state.accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
              {a.archived ? ' (archived)' : ''}
            </option>
          ))}
        </select>
        <select className="select" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          <CategoryOptions kind={type === 'expense' || type === 'income' ? type : undefined} />
        </select>
        {hasFilters && (
          <button type="button" className="btn ghost" onClick={clearFilters}>
            <X size={16} /> Clear
          </button>
        )}
      </div>

      <div className="card summary-bar">
        <div className="stat">
          <span className="mini-label">Income</span>
          <span className="mini-value">
            <Money value={sum.income} />
          </span>
        </div>
        <div className="stat">
          <span className="mini-label">Spending</span>
          <span className="mini-value">
            <Money value={sum.expense} />
          </span>
        </div>
        <div className="stat">
          <span className="mini-label">Net</span>
          <span className="mini-value">
            <Money value={sum.net} sign="always" tone="auto" />
          </span>
        </div>
      </div>

      <section className="card">
        {filtered.length === 0 ? (
          <Empty
            icon={Receipt}
            title={hasFilters ? 'No matching transactions' : 'Nothing recorded here yet'}
            action={
              hasFilters ? (
                <button type="button" className="btn sm" onClick={clearFilters}>
                  Clear filters
                </button>
              ) : (
                <button type="button" className="btn primary sm" onClick={() => openTx()}>
                  <Plus size={15} /> Add transaction
                </button>
              )
            }
          >
            {hasFilters ? 'Try a different search or filter.' : 'Transactions you add will appear here, grouped by day.'}
          </Empty>
        ) : (
          <>
            <GroupedTransactions txs={filtered.slice(0, limit)} />
            {filtered.length > limit && (
              <div style={{ textAlign: 'center', marginTop: 16 }}>
                <button type="button" className="btn" onClick={() => setLimit((l) => l + PAGE_SIZE)}>
                  Show more ({filtered.length - limit} left)
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}
