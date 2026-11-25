import { useMemo, useState } from 'react';
import { ArrowLeftRight, Coins, Globe, Pencil, Plus, RefreshCw, Star, Trash2 } from 'lucide-react';
import { useConfirm, useToast } from '../components/feedback';
import { Empty, Field, Modal, Money, PageHeader } from '../components/ui';
import { accountBalances } from '../lib/calc';
import { formatDate, toISODate } from '../lib/dates';
import { fetchOnlineRates, formatRate, toBase } from '../lib/fx';
import { allCurrencies, currencyName } from '../lib/money';
import { useRates, useStore, useFormStore } from '../lib/store';
import type { CurrencyRate } from '../lib/types';

/** Parse a positive decimal rate; returns null when invalid. */
function parseRate(s: string): number | null {
  const v = Number(s.trim().replace(',', '.'));
  return Number.isFinite(v) && v > 0 ? v : null;
}

const show = (n: number) => String(Number(n.toPrecision(7)));

function CurrencyForm({ initial, onClose }: { initial: CurrencyRate | null; onClose: () => void }) {
  const { state, dispatch } = useFormStore();
  const toast = useToast();
  const base = state.settings.baseCurrency;
  const held = new Set([base, ...state.currencies.map((c) => c.code)]);
  const options = allCurrencies().filter((c) => !held.has(c) || c === initial?.code);

  const [code, setCode] = useState(initial?.code ?? options[0] ?? '');
  // Two linked inputs: "1 USD = x KES" and "1 KES = y USD". Either can be typed.
  const [forward, setForward] = useState(initial ? show(initial.rate) : '');
  const [backward, setBackward] = useState(initial ? show(1 / initial.rate) : '');
  const [source, setSource] = useState<CurrencyRate['source']>(initial?.source ?? 'manual');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const rate = parseRate(forward);

  const onForward = (v: string) => {
    setForward(v);
    setSource('manual');
    const r = parseRate(v);
    setBackward(r ? show(1 / r) : '');
  };
  const onBackward = (v: string) => {
    setBackward(v);
    setSource('manual');
    const r = parseRate(v);
    setForward(r ? show(1 / r) : '');
  };

  const fetchRate = async () => {
    setLoading(true);
    try {
      const got = (await fetchOnlineRates(base, [code])).get(code);
      if (!got) throw new Error(`No rate available for ${code}`);
      setForward(show(got));
      setBackward(show(1 / got));
      setSource('online');
    } catch (err) {
      toast(err instanceof Error ? err.message : "Couldn't get today's rate");
    } finally {
      setLoading(false);
    }
  };

  const save = async () => {
    setSubmitted(true);
    if (!code || !rate) return;
    if (!(await dispatch({ type: 'currency/upsert', currency: { code, rate, updatedAt: Date.now(), source } }))) return;
    toast(initial ? `${code} rate updated` : `${code} added`);
    onClose();
  };

  return (
    <Modal
      title={initial ? `${initial.code} exchange rate` : 'Add a currency'}
      size="sm"
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            {initial ? 'Save rate' : 'Add currency'}
          </button>
        </>
      }
    >
      {!initial && (
        <Field label="Currency">
          <select className="select" value={code} onChange={(e) => setCode(e.target.value)} autoFocus>
            {options.map((c) => (
              <option key={c} value={c}>
                {c} · {currencyName(c)}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="rate-pair">
        <Field label={`1 ${code} =`} error={submitted && !rate ? 'Enter a rate above zero' : null}>
          <div className="input-suffix">
            <input className="input tnum" inputMode="decimal" value={forward} onChange={(e) => onForward(e.target.value)} placeholder="0" />
            <span>{base}</span>
          </div>
        </Field>
        <ArrowLeftRight size={16} className="muted" aria-hidden />
        <Field label={`1 ${base} =`}>
          <div className="input-suffix">
            <input className="input tnum" inputMode="decimal" value={backward} onChange={(e) => onBackward(e.target.value)} placeholder="0" />
            <span>{code}</span>
          </div>
        </Field>
      </div>
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <button type="button" className="btn sm" onClick={fetchRate} disabled={loading || !code}>
          <Globe size={15} /> {loading ? 'Getting rate...' : "Use today's rate"}
        </button>
        <span className="field-hint">Type either side; the other updates.</span>
      </div>
      <p className="field-hint">
        This rate converts {code} balances into {base} totals. Each transaction keeps the rate of the day it was recorded,
        so updating it later does not change past reports.
      </p>
    </Modal>
  );
}

function RelabelForm({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useFormStore();
  const toast = useToast();
  const options = useMemo(allCurrencies, []);
  const [code, setCode] = useState(state.settings.baseCurrency);
  return (
    <Modal
      title="Change base currency"
      size="sm"
      onClose={onClose}
      onSubmit={async () => {
        if (!(await dispatch({ type: 'currency/relabelBase', code }))) return;
        toast(`Base currency is now ${code}`);
        onClose();
      }}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            Change
          </button>
        </>
      }
    >
      <p className="secondary">
        Use this if you picked the wrong currency when you started. Amounts are relabelled, not converted: 1,000{' '}
        {state.settings.baseCurrency} becomes 1,000 {code}.
      </p>
      <Field label="Base currency">
        <select className="select" value={code} onChange={(e) => setCode(e.target.value)} autoFocus>
          {options.map((c) => (
            <option key={c} value={c}>
              {c} · {currencyName(c)}
            </option>
          ))}
        </select>
      </Field>
    </Modal>
  );
}

export default function Currencies() {
  const { state, dispatch } = useStore();
  const rates = useRates();
  const toast = useToast();
  const confirm = useConfirm();
  const base = state.settings.baseCurrency;
  const [editing, setEditing] = useState<CurrencyRate | 'new' | null>(null);
  const [relabel, setRelabel] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const balances = useMemo(() => accountBalances(state), [state]);
  /** What is held in each currency: accounts and their combined balance. */
  const holdings = useMemo(() => {
    const m = new Map<string, { accounts: number; total: number }>();
    for (const a of state.accounts) {
      const h = m.get(a.currency) ?? { accounts: 0, total: 0 };
      h.accounts += 1;
      h.total += balances.get(a.id) ?? 0;
      m.set(a.currency, h);
    }
    return m;
  }, [state.accounts, balances]);

  const refreshAll = async () => {
    const codes = state.currencies.map((c) => c.code);
    if (!codes.length) return;
    setRefreshing(true);
    try {
      const got = await fetchOnlineRates(base, codes);
      if (!(await dispatch({ type: 'currency/rates', rates: got, source: 'online' }))) return;
      const missing = codes.filter((c) => !got.has(c));
      toast(missing.length ? `Updated ${got.size}; no rate for ${missing.join(', ')}` : `Updated ${got.size} rates`);
    } catch (err) {
      toast(err instanceof Error ? `Couldn't update rates: ${err.message}` : "Couldn't update rates");
    } finally {
      setRefreshing(false);
    }
  };

  const makeBase = async (c: CurrencyRate) => {
    const ok = await confirm({
      title: `Make ${c.code} your base currency?`,
      message: `Totals, budgets and goals will be shown in ${c.code}. Budgets and goals are converted at today's rate (${formatRate(
        c.code,
        base,
        c.rate,
      )}). Accounts keep their own currencies, and ${base} stays in your list.`,
      confirmLabel: `Switch to ${c.code}`,
    });
    if (!ok) return;
    if (!(await dispatch({ type: 'currency/setBase', code: c.code }))) return;
    toast(`Base currency is now ${c.code}`);
  };

  const remove = async (c: CurrencyRate) => {
    const ok = await confirm({
      title: `Remove ${c.code}?`,
      message: 'You can add it back any time.',
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!ok) return;
    if (!(await dispatch({ type: 'currency/delete', code: c.code }))) return;
    toast(`${c.code} removed`);
  };

  const baseHolding = holdings.get(base);
  const sorted = [...state.currencies].sort((a, b) => (holdings.get(b.code)?.accounts ?? 0) - (holdings.get(a.code)?.accounts ?? 0) || a.code.localeCompare(b.code));

  return (
    <>
      <PageHeader
        title="Currencies"
        subtitle="Hold accounts in any currency. Everything is added up in your base currency."
        actions={
          <>
            {state.currencies.length > 0 && (
              <button type="button" className="btn" onClick={refreshAll} disabled={refreshing}>
                <RefreshCw size={16} className={refreshing ? 'spin' : ''} /> {refreshing ? 'Updating...' : 'Update rates online'}
              </button>
            )}
            <button type="button" className="btn primary" onClick={() => setEditing('new')}>
              <Plus size={16} /> Add currency
            </button>
          </>
        }
      />

      <section className="card base-card">
        <div className="currency-code lg">{base}</div>
        <div className="list-main">
          <span className="row" style={{ gap: 8 }}>
            <span className="list-title">{currencyName(base)}</span>
            <span className="badge accent">
              <Star size={11} /> Base currency
            </span>
          </span>
          <span className="list-meta" style={{ whiteSpace: 'normal' }}>
            Totals, budgets, goals and charts are shown in {base}.
            {baseHolding ? ` ${baseHolding.accounts} ${baseHolding.accounts === 1 ? 'account' : 'accounts'}.` : ''}
          </span>
        </div>
        {state.currencies.length === 0 ? (
          <button type="button" className="btn sm" onClick={() => setRelabel(true)}>
            Change
          </button>
        ) : (
          <span className="list-meta" style={{ maxWidth: 220, whiteSpace: 'normal', textAlign: 'right' }}>
            To switch, use "Make base" on a currency below.
          </span>
        )}
      </section>

      {sorted.length === 0 ? (
        <div className="card">
          <Empty
            icon={Coins}
            title="Only one currency so far"
            action={
              <button type="button" className="btn primary sm" onClick={() => setEditing('new')}>
                <Plus size={15} /> Add a currency
              </button>
            }
          >
            Add dollars, euros or any other currency you hold, then create an account in it. Transfers between accounts in
            different currencies record both amounts, so you see the real rate you got.
          </Empty>
        </div>
      ) : (
        <div className="currency-list">
          {sorted.map((c) => {
            const h = holdings.get(c.code);
            const used = (h?.accounts ?? 0) > 0;
            return (
              <article key={c.code} className="card currency-row">
                <div className="currency-code">{c.code}</div>
                <div className="list-main currency-name">
                  <span className="list-title">{currencyName(c.code)}</span>
                  <span className="list-meta">
                    {used ? (
                      <>
                        {h!.accounts} {h!.accounts === 1 ? 'account' : 'accounts'} · <Money value={h!.total} currency={c.code} /> ≈{' '}
                        <Money value={toBase(h!.total, c.code, rates)} />
                      </>
                    ) : (
                      'Not used by any account'
                    )}
                  </span>
                </div>
                <div className="currency-rate">
                  <span className="rate-main tnum">{formatRate(c.code, base, c.rate)}</span>
                  <span className="list-meta tnum">{formatRate(base, c.code, 1 / c.rate)}</span>
                  <span className="list-meta">
                    {c.source === 'online' ? 'Online' : 'Manual'} · {formatDate(toISODate(new Date(c.updatedAt)))}
                  </span>
                </div>
                <div className="currency-actions">
                  <button type="button" className="btn sm" onClick={() => setEditing(c)}>
                    <Pencil size={14} /> Rate
                  </button>
                  <button type="button" className="btn ghost sm" onClick={() => makeBase(c)}>
                    <Star size={14} /> Make base
                  </button>
                  <button
                    type="button"
                    className="btn ghost danger icon sm"
                    onClick={() => remove(c)}
                    disabled={used}
                    aria-label={`Remove ${c.code}`}
                    title={used ? 'In use by an account' : 'Remove'}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <p className="muted" style={{ fontSize: 12.5, marginTop: 16 }}>
        Online rates come from{' '}
        <a className="card-link" href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer">
          Rates By Exchange Rate API
        </a>
        , updated daily. Only your base currency code is sent; nothing about your money leaves this device.
      </p>

      {editing && <CurrencyForm initial={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {relabel && <RelabelForm onClose={() => setRelabel(false)} />}
    </>
  );
}
