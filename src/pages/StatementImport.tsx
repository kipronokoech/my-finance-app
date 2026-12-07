import { useMemo, useState } from 'react';
import { CircleAlert, Download, Search } from 'lucide-react';
import { useToast } from '../components/feedback';
import { Field } from '../components/ui';
import { accountBalances } from '../lib/calc';
import { ACCOUNT_TYPES, uid } from '../lib/defaults';
import {
  balanceBefore, buildTransactions, cashFlowRhythm, fulizaSummary, planImport, PLACE_LABEL,
  type ImportLine, type Place, type Statement as Parsed,
} from '../lib/mpesa';
import { href } from '../lib/router';
import { useStore } from '../lib/store';
import type { Account, AccountType, Category, TxType } from '../lib/types';
import { Kes } from './StatementInsights';

type Role = 'mpesa' | Place;

const ROLES: { role: Role; label: string; type: AccountType; name: string; match: RegExp }[] = [
  { role: 'mpesa', label: 'M-PESA account', type: 'mobile', name: 'M-PESA', match: /m-?pesa/i },
  { role: 'cash', label: PLACE_LABEL.cash, type: 'cash', name: 'Cash', match: /cash/i },
  { role: 'mshwari', label: PLACE_LABEL.mshwari, type: 'savings', name: 'M-Shwari', match: /m-?shwari/i },
  { role: 'investment', label: PLACE_LABEL.investment, type: 'investment', name: 'Unit trust', match: /unit|trust|money market|mmf/i },
  { role: 'fuliza', label: PLACE_LABEL.fuliza, type: 'loan', name: 'Fuliza', match: /fuliza/i },
];
const NEW = 'new';
const PAYEES_PAGE = 30;

/** Categories of one kind as options: each top-level category followed by its sub-categories. */
function CategoryOptions({ categories, kind }: { categories: Category[]; kind: TxType }) {
  const parents = categories.filter((c) => c.kind === kind && !c.parentId);
  return (
    <>
      <option value="">Uncategorised</option>
      {parents.map((p) => [
        <option key={p.id} value={p.id}>
          {p.name}
        </option>,
        ...categories
          .filter((c) => c.parentId === p.id)
          .map((c) => (
            <option key={c.id} value={c.id}>
              {`${p.name} › ${c.name}`}
            </option>
          )),
      ])}
    </>
  );
}

interface Group {
  key: string;
  name: string;
  type: TxType;
  count: number;
  total: number;
  guess?: string;
}

export function StatementImport({
  statement,
  excluded,
  onImported,
}: {
  statement: Parsed;
  /** Line keys left out in the list below. */
  excluded: ReadonlySet<string>;
  onImported?: () => void;
}) {
  const { state, dispatch } = useStore();
  const toast = useToast();
  const txs = statement.transactions;
  const [choice, setChoice] = useState<Partial<Record<Role, string>>>({});
  const [groupCategory, setGroupCategory] = useState<Record<string, string>>({});
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAYEES_PAGE);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ count: number; accountId: string } | null>(null);

  const base = state.settings.baseCurrency;
  const kesRate = base === 'KES' ? undefined : state.currencies.find((c) => c.code === 'KES')?.rate;
  const holdsKes = base === 'KES' || kesRate !== undefined;
  const candidates = (type: AccountType) => state.accounts.filter((a) => !a.archived && a.currency === 'KES' && a.type === type);
  const chosen = (role: Role): string => {
    const r = ROLES.find((x) => x.role === role)!;
    const pick = choice[role];
    if (pick && (pick === NEW || state.accounts.some((a) => a.id === pick))) return pick;
    const list = candidates(r.type);
    return (list.find((a) => r.match.test(a.name)) ?? (role === 'cash' ? list[0] : undefined))?.id ?? NEW;
  };

  const fz = useMemo(() => fulizaSummary(txs), [txs]);
  const incomeKey = useMemo(() => cashFlowRhythm(txs).income?.key, [txs]);
  const existingKeys = useMemo(() => new Set(state.transactions.flatMap((t) => (t.importKey ? [t.importKey] : []))), [state.transactions]);
  const fulizaAccount = chosen('fuliza');
  const firstDate = txs.length ? txs[txs.length - 1].date : '';
  const fulizaOwed = useMemo(() => {
    if (fulizaAccount === NEW) return fz.owedAtStart;
    const earlier = state.transactions.filter((t) => t.date < firstDate);
    if (!earlier.some((t) => t.accountId === fulizaAccount || t.toAccountId === fulizaAccount)) return fz.owedAtStart;
    return -(accountBalances({ accounts: state.accounts, transactions: earlier }).get(fulizaAccount) ?? 0);
  }, [fulizaAccount, fz, state.accounts, state.transactions, firstDate]);

  const categoryIds = useMemo(() => new Set(state.categories.map((c) => c.id)), [state.categories]);
  const plan = useMemo(
    () => planImport(txs, { existingKeys, categories: categoryIds, fulizaOwed, incomeKey }),
    [txs, existingKeys, categoryIds, fulizaOwed, incomeKey],
  );
  const fresh = plan.filter((l) => !l.duplicate);
  const included = fresh.filter((l) => !excluded.has(l.key));
  const duplicates = plan.length - fresh.length;
  const places = ROLES.filter((r) => r.role === 'mpesa' || included.some((l) => l.place === r.role));
  const newOnes = places.filter((r) => chosen(r.role) === NEW);

  const groups = useMemo(() => {
    const m = new Map<string, Group>();
    for (const l of fresh) {
      if (!l.group) continue;
      const g = m.get(l.group) ?? { key: l.group, name: l.groupName ?? '', type: l.type, count: 0, total: 0, guess: l.category };
      g.count++;
      g.total += l.amount;
      m.set(l.group, g);
    }
    return [...m.values()].sort((a, b) => b.count - a.count || b.total - a.total);
  }, [fresh]);
  const categoryOf = (l: ImportLine) => (l.group && l.group in groupCategory ? groupCategory[l.group] || undefined : l.category);
  const q = query.trim().toLowerCase();
  const shownGroups = q ? groups.filter((g) => g.name.toLowerCase().includes(q)) : groups;
  const uncategorised = included.filter((l) => l.group && !categoryOf(l)).length;

  // What the M-PESA account will hold afterwards, against the statement's last balance.
  const mpesa = chosen('mpesa');
  const startBalance = mpesa === NEW ? balanceBefore(txs) : (accountBalances(state).get(mpesa) ?? 0);
  const after = startBalance + included.reduce((s, l) => s + l.tx.paidIn - l.tx.withdrawn, 0);
  const statementEnd = txs[0]?.balance ?? 0;
  const checksOk = !statement.problems.length && !statement.reconciliation.breaks.length;

  const run = async () => {
    setBusy(true);
    try {
      const now = Date.now();
      const used = new Set(state.accounts.map((a) => a.color));
      const created: Account[] = [];
      const ids: Partial<Record<Role, string>> = {};
      for (const r of places) {
        const pick = chosen(r.role);
        if (pick !== NEW) {
          ids[r.role] = pick;
          continue;
        }
        const color = [0, 1, 2, 3, 4, 5, 6, 7].find((c) => !used.has(c)) ?? created.length % 8;
        used.add(color);
        const openingBalance = r.role === 'mpesa' ? balanceBefore(txs) : r.role === 'fuliza' ? -fz.owedAtStart : 0;
        const account: Account = { id: uid(), name: r.name, type: r.type, currency: 'KES', openingBalance, color, archived: false, createdAt: now };
        created.push(account);
        ids[r.role] = account.id;
      }
      const transactions = buildTransactions(included, {
        accounts: { ...ids, mpesa: ids.mpesa! },
        category: categoryOf,
        costCategory: categoryIds.has('fees') ? 'fees' : undefined,
        rate: kesRate,
        now,
        newId: uid,
      });
      const ok = await dispatch({ type: 'import/add', accounts: created, transactions });
      if (!ok) return;
      setDone({ count: included.length, accountId: ids.mpesa! });
      onImported?.();
      toast(`Imported ${included.length} lines`, {
        label: 'Undo',
        run: () => {
          void dispatch({ type: 'import/remove', transactionIds: transactions.map((t) => t.id), accountIds: created.map((a) => a.id) }).then((undone) => {
            if (undone) setDone(null);
          });
        },
      });
    } finally {
      setBusy(false);
    }
  };

  if (!holdsKes) {
    return (
      <section className="card span-6" aria-label="Import">
        <h2 className="card-title">Import</h2>
        <div className="callout warn" style={{ marginTop: 12 }}>
          <CircleAlert size={18} />
          <span>
            M-PESA is in Kenyan shillings. Add KES on the <a href={href('/currencies')}>Currencies</a> page first, then come back to import.
          </span>
        </div>
      </section>
    );
  }

  return (
    <>
      <section className="card span-6" aria-label="Import">
        <h2 className="card-title">Import</h2>
        <p className="card-subtitle">
          {fresh.length === 0
            ? 'Everything in this statement is already in your wallet.'
            : `${included.length} lines to add${duplicates ? `, ${duplicates} already in your wallet` : ''}${fresh.length > included.length ? `, ${fresh.length - included.length} left out` : ''}.`}
        </p>
        {done && (
          <div className="callout" role="status" style={{ marginTop: 12 }}>
            <span>
              Imported {done.count} lines. <a href={href('/transactions', { account: done.accountId })}>See them in Activity</a>
            </span>
          </div>
        )}
        {included.length > 0 && (
          <>
            <div className="statement-accounts">
              {places.map((r) => (
                <Field key={r.role} label={r.label}>
                  <select className="select" value={chosen(r.role)} onChange={(e) => setChoice({ ...choice, [r.role]: e.target.value })}>
                    <option value={NEW}>New account: {r.name}</option>
                    {candidates(r.type).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
            </div>
            <p className="card-subtitle" style={{ marginTop: 4 }}>
              {fresh.length > 0 && newOnes.length > 0 && `Creates ${newOnes.map((r) => `${r.name} (${ACCOUNT_TYPES[r.type].label.toLowerCase()})`).join(', ')}. `}
              Moves between these accounts are transfers, not spending.
              {fz.draws > 0 && ' Fuliza repayments above what was borrowed are recorded as Fuliza charges.'}
            </p>
            <div className="stack" style={{ gap: 8, marginTop: 12 }}>
              <div className={`statement-check ${after === statementEnd ? 'ok' : 'bad'}`}>
                <span>
                  {after === statementEnd ? (
                    <>
                      M-PESA will end on <Kes value={after} />, as the statement does.
                    </>
                  ) : (
                    <>
                      M-PESA will end on <Kes value={after} />; the statement ends on <Kes value={statementEnd} />.
                      {mpesa !== NEW && ' The account already had other transactions, or lines are left out.'}
                    </>
                  )}
                </span>
              </div>
              {!checksOk && (
                <div className="statement-check bad">
                  <CircleAlert size={18} />
                  <span>Some checks failed, so imported balances may not match the statement.</span>
                </div>
              )}
              {uncategorised > 0 && <p className="muted" style={{ margin: 0, fontSize: 14 }}>{uncategorised} lines have no category yet. Set them by payee below, or later in Activity.</p>}
            </div>
            <button type="button" className="btn primary block" style={{ marginTop: 14 }} disabled={busy} onClick={() => void run()}>
              <Download size={16} /> {busy ? 'Importing…' : `Import ${included.length} lines`}
            </button>
          </>
        )}
      </section>

      {groups.length > 0 && (
        <section className="card span-12" aria-label="Categories by payee">
          <div className="card-header">
            <div>
              <h2 className="card-title">Categories by payee</h2>
              <p className="card-subtitle">A category set here goes on every line from that payee. Transfers need none.</p>
            </div>
            <span className="muted">{groups.length} payees</span>
          </div>
          <div className="input-group" style={{ marginBottom: 8 }}>
            <Search size={16} />
            <input className="input" placeholder="Search payees" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search payees" />
          </div>
          <div className="statement-table statement-payees" role="table" aria-label="Payees">
            {shownGroups.slice(0, limit).map((g) => {
              const kind = g.key.split('|')[1];
              const label = kind.startsWith('kind:') ? '' : ` · ${g.type === 'income' ? 'in' : 'out'}`;
              return (
                <div key={g.key} role="row">
                  <span role="cell" className="statement-details">
                    {g.name}
                    <span className="muted">
                      {label} · {g.count} · <Kes value={g.total} />
                    </span>
                  </span>
                  <span role="cell">
                    <select
                      className="select"
                      aria-label={`Category for ${g.name}`}
                      value={g.key in groupCategory ? groupCategory[g.key] : (g.guess ?? '')}
                      onChange={(e) => setGroupCategory({ ...groupCategory, [g.key]: e.target.value })}
                    >
                      <CategoryOptions categories={state.categories} kind={g.type} />
                    </select>
                  </span>
                </div>
              );
            })}
          </div>
          {shownGroups.length > limit && (
            <button type="button" className="btn block" style={{ marginTop: 12 }} onClick={() => setLimit(limit + PAYEES_PAGE)}>
              Show more ({shownGroups.length - limit} left)
            </button>
          )}
        </section>
      )}
    </>
  );
}

