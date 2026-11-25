import { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, Plus, Trash2, Wallet } from 'lucide-react';
import { useConfirm, useToast } from '../components/feedback';
import { ChipIcon, ColorPicker, Empty, Field, Modal, Money, NumberInput, PageHeader } from '../components/ui';
import { accountBalances, inMonth, netWorth } from '../lib/calc';
import { currentMonth } from '../lib/dates';
import { ACCOUNT_TYPES, uid } from '../lib/defaults';
import { toInputValue } from '../lib/money';
import { href, navigate, useRoute } from '../lib/router';
import { toBase } from '../lib/fx';
import { useRates, useStore, useFormStore } from '../lib/store';
import { currencyName } from '../lib/money';
import type { Account, AccountType } from '../lib/types';

/** Accepts a leading minus, unlike parseAmount (balances can be negative). */
function parseSigned(input: string): number | null {
  const s = input.trim().replace(/[\s,]/g, '');
  if (s === '' || s === '-') return 0;
  if (!/^-?\d*\.?\d*$/.test(s)) return null;
  const v = Number(s);
  const minor = Math.round(v * 100);
  return Number.isSafeInteger(minor) ? minor : null;
}

function AccountForm({ initial, balance, onClose }: { initial: Account | null; balance: number; onClose: () => void }) {
  const { state, dispatch } = useFormStore();
  const toast = useToast();
  const confirm = useConfirm();
  const isNew = !initial;

  const [name, setName] = useState(initial?.name ?? '');
  const [type, setType] = useState<AccountType>(initial?.type ?? 'bank');
  const [color, setColor] = useState(initial?.color ?? state.accounts.length % 8);
  const base = state.settings.baseCurrency;
  const [currency, setCurrency] = useState(initial?.currency ?? base);
  const held = [base, ...state.currencies.map((c) => c.code)];
  // Changing currency would silently reinterpret every recorded amount.
  const hasHistory = !!initial && state.transactions.some((t) => t.accountId === initial.id || t.toAccountId === initial.id);
  const currencyFixed = hasHistory || (!!initial && (state.recurring.some((r) => r.accountId === initial.id) || state.templates.some((t) => t.accountId === initial.id || t.toAccountId === initial.id)));
  const liability = ACCOUNT_TYPES[type].liability;
  // Debts are entered as a positive "amount owed" and stored as negative balances.
  const shownBalance = isNew ? 0 : balance;
  const [amount, setAmount] = useState(() => {
    const v = ACCOUNT_TYPES[initial?.type ?? 'bank'].liability ? -shownBalance : shownBalance;
    return v === 0 ? '' : (v < 0 ? '-' : '') + toInputValue(Math.abs(v));
  });
  const [submitted, setSubmitted] = useState(false);

  const parsed = parseSigned(amount);
  const nameError = !name.trim() ? 'Give the account a name' : null;
  const amountError = parsed === null ? 'Enter a valid number' : null;

  const save = async () => {
    setSubmitted(true);
    if (nameError || amountError) return;
    const target = liability ? -parsed! : parsed!;
    // Editing "current balance" shifts the opening balance, leaving history untouched.
    const openingBalance = isNew ? target : initial.openingBalance + (target - balance);
    if (!(await dispatch({
      type: 'account/upsert',
      account: {
        id: initial?.id ?? uid(),
        name: name.trim(),
        type,
        currency,
        color,
        openingBalance,
        archived: initial?.archived ?? false,
        createdAt: initial?.createdAt ?? Date.now(),
      },
    }))) return;
    toast(isNew ? 'Account added' : 'Account saved');
    onClose();
  };

  const remove = async () => {
    if (!initial) return;
    const count = state.transactions.filter((t) => t.accountId === initial.id || t.toAccountId === initial.id).length;
    const ok = await confirm({
      title: `Delete ${initial.name}?`,
      message:
        count > 0
          ? `This also deletes its ${count} transactions and any recurring items that use it. This cannot be undone. Archiving keeps the history instead.`
          : 'This cannot be undone.',
      confirmLabel: 'Delete account',
      danger: true,
    });
    if (!ok) return;
    if (!(await dispatch({ type: 'account/delete', id: initial.id }))) return;
    toast('Account deleted');
    onClose();
  };

  return (
    <Modal
      title={isNew ? 'New account' : 'Edit account'}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          {!isNew && (
            <button type="button" className="btn ghost danger left" onClick={remove} disabled={hasHistory} title={hasHistory ? "Archive this account to preserve its history and transfers." : undefined}>
              <Trash2 size={16} /> Delete
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            {isNew ? 'Add account' : 'Save'}
          </button>
        </>
      }
    >
      <div className="fields">
        <Field label="Name" error={submitted ? nameError : null} full>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Main bank, Mobile money, Wallet" maxLength={40} autoFocus />
        </Field>
        <Field label="Type">
          <select className="select" value={type} onChange={(e) => {
            const next = e.target.value as AccountType;
            if (ACCOUNT_TYPES[next].liability !== liability && parsed !== null) setAmount(toInputValue(-parsed));
            setType(next);
          }}>
            {Object.entries(ACCOUNT_TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Currency"
          hint={
            currencyFixed ? (
              'Fixed while the account has transactions, bills or templates.'
            ) : (
              <>
                Missing one?{' '}
                <a className="card-link" href="#/currencies">
                  Add a currency
                </a>
              </>
            )
          }
        >
          <select className="select" value={currency} onChange={(e) => setCurrency(e.target.value)} disabled={currencyFixed}>
            {held.map((c) => (
              <option key={c} value={c}>
                {c} · {currencyName(c)}
                {c === base ? ' (base)' : ''}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label={`${liability ? (isNew ? 'Amount owed now' : 'Amount owed') : isNew ? 'Starting balance' : 'Current balance'} (${currency})`}
          error={submitted ? amountError : null}
          hint={isNew ? undefined : 'Changing this corrects the balance without touching transactions.'}
        >
          <NumberInput className="input tnum" value={amount} onChange={setAmount} placeholder="0" allowNegative />
        </Field>
        <Field label="Colour" full>
          <ColorPicker value={color} onChange={setColor} />
        </Field>
      </div>
    </Modal>
  );
}

export default function Accounts() {
  const { state, dispatch } = useStore();
  const { params } = useRoute();
  const toast = useToast();
  const [editing, setEditing] = useState<Account | 'new' | null>(params.get('new') ? 'new' : null);

  const rates = useRates();
  const base = state.settings.baseCurrency;
  const balances = useMemo(() => accountBalances(state), [state]);
  const nw = netWorth(state.accounts, balances, rates);
  const month = currentMonth();
  const monthTx = useMemo(() => inMonth(state.transactions, month), [state.transactions, month]);

  const active = state.accounts.filter((a) => !a.archived);
  const archived = state.accounts.filter((a) => a.archived);

  const toggleArchive = async (a: Account) => {
    if (!(await dispatch({ type: 'account/upsert', account: { ...a, archived: !a.archived } }))) return;
    toast(a.archived ? `${a.name} restored` : `${a.name} archived`);
  };

  const tile = (a: Account) => {
    const bal = balances.get(a.id) ?? 0;
    const meta = ACCOUNT_TYPES[a.type];
    const count = monthTx.filter((t) => t.accountId === a.id || t.toAccountId === a.id).length;
    return (
      <article key={a.id} className="card tile" onClick={() => setEditing(a)} role="button" tabIndex={0} onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && setEditing(a)}>
        <div className="tile-top">
          <ChipIcon icon={meta.icon} color={a.color} />
          <div className="list-main">
            <span className="list-title">{a.name}</span>
            <span className="list-meta">
              {meta.label}
              {a.currency !== base ? ` · ${a.currency}` : ''}
            </span>
          </div>
          <button
            type="button"
            className="btn ghost icon sm"
            onClick={(e) => {
              e.stopPropagation();
              toggleArchive(a);
            }}
            aria-label={a.archived ? 'Restore account' : 'Archive account'}
            title={a.archived ? 'Restore' : 'Archive'}
          >
            {a.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
          </button>
        </div>
        <div>
          <div className="mini-label">{bal < 0 ? (meta.liability ? 'Owed' : 'Overdrawn') : 'Balance'}</div>
          <div className="tile-value">
            <Money value={bal} currency={a.currency} tone={bal < 0 ? 'neg' : 'none'} />
          </div>
          {a.currency !== base && (
            <div className="muted" style={{ fontSize: 12.5 }}>
              ≈ <Money value={toBase(bal, a.currency, rates)} /> at today's rate
            </div>
          )}
        </div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="muted" style={{ fontSize: 12.5 }}>
            {count} {count === 1 ? 'transaction' : 'transactions'} this month
          </span>
          <a
            className="card-link"
            href={href('/transactions', { account: a.id })}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              navigate('/transactions', { account: a.id });
            }}
          >
            View activity
          </a>
        </div>
      </article>
    );
  };

  return (
    <>
      <PageHeader
        title="Accounts"
        subtitle="Everywhere your money lives: bank, mobile money, cash, cards and loans."
        actions={
          <button type="button" className="btn primary" onClick={() => setEditing('new')}>
            <Plus size={16} /> Add account
          </button>
        }
      />

      <div className="card summary-bar" style={{ gap: 36 }}>
        <div className="stat">
          <span className="mini-label">Net worth</span>
          <span className="stat-value">
            <Money value={nw.total} />
          </span>
        </div>
        <div className="stat">
          <span className="mini-label">Assets</span>
          <span className="stat-value" style={{ fontSize: 18, marginTop: 6 }}>
            <Money value={nw.assets} />
          </span>
        </div>
        <div className="stat">
          <span className="mini-label">Debts</span>
          <span className="stat-value" style={{ fontSize: 18, marginTop: 6 }}>
            <Money value={nw.liabilities} />
          </span>
        </div>
      </div>

      {active.length === 0 ? (
        <div className="card">
          <Empty
            icon={Wallet}
            title="No accounts yet"
            action={
              <button type="button" className="btn primary sm" onClick={() => setEditing('new')}>
                <Plus size={15} /> Add account
              </button>
            }
          >
            Add your bank account, mobile money wallet or cash to start tracking balances.
          </Empty>
        </div>
      ) : (
        <div className="tile-grid">{active.map(tile)}</div>
      )}

      {archived.length > 0 && (
        <>
          <h2 className="section-title">Archived</h2>
          <div className="tile-grid" style={{ opacity: 0.75 }}>
            {archived.map(tile)}
          </div>
        </>
      )}

      {editing && (
        <AccountForm
          initial={editing === 'new' ? null : editing}
          balance={editing === 'new' ? 0 : (balances.get(editing.id) ?? 0)}
          onClose={() => {
            setEditing(null);
            if (params.get('new')) navigate('/accounts');
          }}
        />
      )}
    </>
  );
}
