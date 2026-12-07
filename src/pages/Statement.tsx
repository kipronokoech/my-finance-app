import { useMemo, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, FileText, Lock, Search, ShieldCheck } from 'lucide-react';
import { Empty, Field, PageHeader, Segmented } from '../components/ui';
import { formatDate } from '../lib/dates';
import { Kes, StatementInsights } from './StatementInsights';
import { StatementImport } from './StatementImport';
import { KIND_LABEL, lineKey, parseStatement, PdfReadError, summarise, type MpesaKind, type Statement as Parsed } from '../lib/mpesa';

const PAGE_SIZE = 100;

function Check({ ok, children }: { ok: boolean; children: ReactNode }) {
  const Icon = ok ? CircleCheck : CircleAlert;
  return (
    <div className={`statement-check ${ok ? 'ok' : 'bad'}`}>
      <Icon size={18} />
      <span>{children}</span>
    </div>
  );
}

function Lines({ statement, excluded, onToggle }: { statement: Parsed; excluded?: ReadonlySet<string>; onToggle?: (key: string) => void }) {
  const [kind, setKind] = useState<MpesaKind | ''>('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const kinds = useMemo(() => [...new Set(statement.transactions.map((t) => t.kind))].sort(), [statement]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return statement.transactions.filter((t) => (!kind || t.kind === kind) && (!q || `${t.details} ${t.receipt}`.toLowerCase().includes(q)));
  }, [statement, kind, query]);

  return (
    <section className="card span-12">
      <div className="card-header">
        <h2 className="card-title">Lines</h2>
        <span className="muted">{shown.length === statement.transactions.length ? `${shown.length} lines` : `${shown.length} of ${statement.transactions.length}`}</span>
      </div>
      <div className="statement-filters">
        <div className="input-group">
          <Search size={16} />
          <input className="input" placeholder="Search details or receipt" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search lines" />
        </div>
        <select className="select" value={kind} onChange={(e) => setKind(e.target.value as MpesaKind | '')} aria-label="Filter by kind">
          <option value="">All kinds</option>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </div>
      <div className="list" role="list">
        {shown.slice(0, limit).map((t) => (
          <div key={lineKey(t)} className="list-item" role="listitem">
            {onToggle && (
              <input
                type="checkbox"
                className="statement-include"
                checked={!excluded?.has(lineKey(t))}
                onChange={() => onToggle(lineKey(t))}
                aria-label={`Import ${t.receipt} ${t.time.slice(0, 5)}`}
              />
            )}
            <div className="list-main">
              <span className="list-title statement-details">{t.details}</span>
              <span className="list-meta">
                {formatDate(t.date)} {t.time.slice(0, 5)} · {KIND_LABEL[t.kind]}
                {t.fuliza && ' · paid with Fuliza'} · {t.receipt}
              </span>
            </div>
            <div className="list-end">
              <span className="amount">
                <Kes value={t.paidIn - t.withdrawn} tone="auto" />
              </span>
              <span className="list-meta">
                Balance <Kes value={t.balance} />
              </span>
            </div>
          </div>
        ))}
      </div>
      {shown.length > limit && (
        <button type="button" className="btn block" style={{ marginTop: 12 }} onClick={() => setLimit(limit + PAGE_SIZE)}>
          Show more ({shown.length - limit} left)
        </button>
      )}
    </section>
  );
}

function Results({ statement, fileName }: { statement: Parsed; fileName: string }) {
  const s = useMemo(() => summarise(statement.transactions), [statement]);
  const [view, setView] = useState<'import' | 'insights'>('import');
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string) => {
    const next = new Set(excluded);
    if (!next.delete(key)) next.add(key);
    setExcluded(next);
  };
  const r = statement.reconciliation;
  const n = statement.transactions.length;
  return (
    <>
      <div className="card summary-bar span-12" style={{ gap: 36, marginBottom: 0 }}>
        <div className="stat">
          <span className="mini-label">Money in</span>
          <span className="stat-value">
            <Kes value={s.paidIn} />
          </span>
        </div>
        <div className="stat">
          <span className="mini-label">Money out</span>
          <span className="stat-value">
            <Kes value={s.withdrawn} />
          </span>
        </div>
        <div className="stat">
          <span className="mini-label">Fees</span>
          <span className="stat-value">
            <Kes value={s.fees} />
          </span>
        </div>
        <div className="stat">
          <span className="mini-label">Lines</span>
          <span className="stat-value">{n}</span>
        </div>
      </div>

      <div className="span-12">
        <Segmented
          label="View"
          value={view}
          onChange={setView}
          options={[
            { value: 'import', label: 'Import' },
            { value: 'insights', label: 'Insights' },
          ]}
        />
      </div>

      <section className="card span-6" aria-label="Checks">
        <h2 className="card-title">Checks</h2>
        <p className="card-subtitle">
          {fileName}
          {statement.period && ` · ${formatDate(statement.period.from)} to ${formatDate(statement.period.to)}`}
        </p>
        <div className="stack" style={{ gap: 10, marginTop: 12 }}>
          <Check ok={n > 0}>{n > 0 ? `${n} lines read` : 'No lines found'}</Check>
          <Check ok={!r.breaks.length}>
            {r.breaks.length ? `The balance does not follow on ${r.breaks.length} lines` : 'The balance follows on every line'}
            {statement.reordered > 0 && ` (${statement.reordered} same-second ${statement.reordered === 1 ? 'group' : 'groups'} put back in order)`}
          </Check>
          {r.matchesSummary === undefined ? (
            <Check ok={false}>No SUMMARY table found to compare with</Check>
          ) : (
            <Check ok={r.matchesSummary}>{r.matchesSummary ? "Totals match the statement's SUMMARY" : "Totals differ from the statement's SUMMARY"}</Check>
          )}
          <Check ok={!statement.problems.length}>
            {statement.problems.length ? `${statement.problems.length} lines not understood` : 'Every line understood'}
          </Check>
          {r.notCompleted > 0 && <Check ok={false}>{r.notCompleted} lines not marked Completed</Check>}
        </div>
        {statement.problems.length > 0 && (
          <ul className="statement-problems">
            {statement.problems.slice(0, 20).map((p, i) => (
              <li key={i}>
                Page {p.page}: {p.message}
                {p.text && <span className="muted"> · {p.text}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {view === 'import' ? (
        <>
          <StatementImport statement={statement} excluded={excluded} />
          <Lines statement={statement} excluded={excluded} onToggle={toggle} />
        </>
      ) : (
        <>
          <section className="card span-6">
            <h2 className="card-title">By kind</h2>
            <div className="statement-table" role="table" aria-label="Totals by kind">
              {s.byKind.map((k) => (
                <div key={k.kind} role="row">
                  <span role="cell">
                    {KIND_LABEL[k.kind]} <span className="muted">· {k.count}</span>
                  </span>
                  <span role="cell">
                    <Kes value={k.paidIn - k.withdrawn} tone="auto" />
                  </span>
                </div>
              ))}
            </div>
          </section>

          <StatementInsights txs={statement.transactions} period={statement.period} paidWithFuliza={s.fuliza.payments} />

          <section className="card span-12">
            <h2 className="card-title">Where the money went</h2>
            <p className="card-subtitle">People, paybills, tills and agents, by amount paid.</p>
            <div className="statement-table" role="table" aria-label="Top payees">
              {s.topPayees.map((p) => (
                <div key={p.key} role="row">
                  <span role="cell" className="statement-details">
                    {p.name || p.number} <span className="muted">· {p.count}</span>
                  </span>
                  <span role="cell">
                    <Kes value={-p.withdrawn} />
                  </span>
                </div>
              ))}
            </div>
          </section>

          <Lines statement={statement} />
        </>
      )}
    </>
  );
}

const ERRORS: Record<string, string> = {
  'needs-password': 'This statement is password-protected. Type its password and read it again.',
  'wrong-password': 'That password did not open the statement.',
  'not-a-pdf': 'This file could not be read as a PDF.',
};

export default function Statement() {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ statement: Parsed; fileName: string } | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const read = async (f = file) => {
    if (!f) return;
    setBusy(true);
    setError('');
    try {
      const statement = await parseStatement(new Uint8Array(await f.arrayBuffer()), password);
      setResult({ statement, fileName: f.name });
      setPassword(''); // used once, never kept
      setNeedsPassword(false);
    } catch (e) {
      setResult(null);
      if (e instanceof PdfReadError) {
        setError(ERRORS[e.reason]);
        if (e.reason !== 'not-a-pdf') {
          setNeedsPassword(true);
          setTimeout(() => passwordRef.current?.focus());
        }
      } else setError('Something went wrong reading this statement.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="M-PESA statement"
        subtitle="Read a statement, check it, then import it into your wallet. The file and password never leave this device; nothing is saved until you import."
      />
      <div className="grid">
        <section className="card span-12">
          <form
            className="statement-form"
            onSubmit={(e) => {
              e.preventDefault();
              void read();
            }}
          >
            <Field label="Statement (PDF)">
              <input
                className="input"
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  setFile(f);
                  setResult(null);
                  setError('');
                  setNeedsPassword(false);
                  if (f) void read(f);
                }}
              />
            </Field>
            {needsPassword && (
              <Field label="Password" hint="Used only to open the file. It is not saved.">
                <input
                  ref={passwordRef}
                  className="input"
                  type="password"
                  autoComplete="off"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
            )}
            <button type="submit" className="btn primary" disabled={!file || busy}>
              <Lock size={16} /> {busy ? 'Reading…' : 'Read statement'}
            </button>
          </form>
          {error && (
            <div className="callout warn" role="alert" style={{ marginTop: 12 }}>
              <CircleAlert size={18} />
              <span>{error}</span>
            </div>
          )}
          <p className="card-subtitle" style={{ marginTop: 12, display: 'flex', gap: 6, alignItems: 'center' }}>
            <ShieldCheck size={15} /> Read with PDF.js inside the app. No upload, no network.
          </p>
        </section>

        {result ? (
          <Results statement={result.statement} fileName={result.fileName} />
        ) : (
          !busy && (
            <section className="card span-12">
              <Empty icon={FileText} title="Choose a statement">
                The full statement PDF from the M-PESA app or Safaricom, password-protected or not.
              </Empty>
            </section>
          )
        )}
      </div>
    </>
  );
}
