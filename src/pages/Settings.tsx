import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Download, FileSpreadsheet, Plus, Sparkles, Trash2, TriangleAlert, Upload } from 'lucide-react';
import { useConfirm, useToast } from '../components/feedback';
import { ChipIcon, ColorPicker, Field, Modal, PageHeader, Segmented, Switch } from '../components/ui';
import { emptyState, uid } from '../lib/defaults';
import { ICON_NAMES, iconFor, type IconName } from '../lib/icons';
import { exportBackup, exportCsv } from '../lib/io';
import { allCurrencies, currencyName } from '../lib/money';
import { navigate } from '../lib/router';
import { buildDemoState } from '../lib/seed';
import { normaliseState, STORAGE_KEY, useStore } from '../lib/store';
import type { Category, CategoryKind, ThemePref } from '../lib/types';

function CategoryForm({ initial, kind, onClose }: { initial: Category | null; kind: CategoryKind; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const toast = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState(initial?.name ?? '');
  const [icon, setIcon] = useState<IconName>(initial?.icon ?? 'other');
  const [color, setColor] = useState(initial?.color ?? 0);
  const [submitted, setSubmitted] = useState(false);

  const duplicate = state.categories.some(
    (c) => c.kind === kind && c.id !== initial?.id && c.name.toLowerCase() === name.trim().toLowerCase(),
  );
  const error = !name.trim() ? 'Give it a name' : duplicate ? 'A category with this name already exists' : null;

  const save = () => {
    setSubmitted(true);
    if (error) return;
    dispatch({ type: 'category/upsert', category: { id: initial?.id ?? uid(), name: name.trim(), kind, icon, color } });
    toast(initial ? 'Category saved' : 'Category added');
    onClose();
  };

  const remove = async () => {
    if (!initial) return;
    const used = state.transactions.filter((t) => t.categoryId === initial.id).length;
    const ok = await confirm({
      title: `Delete "${initial.name}"?`,
      message: used
        ? `${used} transactions will become Uncategorized, and any budget for it is removed.`
        : 'Any budget for this category is removed.',
      confirmLabel: 'Delete category',
      danger: true,
    });
    if (!ok) return;
    dispatch({ type: 'category/delete', id: initial.id });
    toast('Category deleted');
    onClose();
  };

  return (
    <Modal
      title={initial ? 'Edit category' : `New ${kind} category`}
      size="sm"
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          {initial && (
            <button type="button" className="btn ghost danger left" onClick={remove}>
              <Trash2 size={16} /> Delete
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary">
            Save
          </button>
        </>
      }
    >
      <div className="row">
        <ChipIcon icon={icon} color={color} size="lg" />
        <Field label="Name" error={submitted ? error : null}>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} autoFocus />
        </Field>
      </div>
      <div className="field">
        <span className="field-label">Icon</span>
        <div className="icon-grid" role="group" aria-label="Icon">
          {ICON_NAMES.map((n) => {
            const I = iconFor(n);
            return (
              <button type="button" key={n} aria-pressed={icon === n} onClick={() => setIcon(n)} aria-label={n}>
                <I size={18} />
              </button>
            );
          })}
        </div>
      </div>
      <div className="field">
        <span className="field-label">Colour</span>
        <ColorPicker value={color} onChange={setColor} />
      </div>
    </Modal>
  );
}

function Row({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <div className="settings-row">
      <div className="text">
        <div className="title">{title}</div>
        {desc && <div className="desc">{desc}</div>}
      </div>
      <div className="control">{children}</div>
    </div>
  );
}

export default function Settings() {
  const { state, dispatch, saveOk } = useStore();
  const toast = useToast();
  const confirm = useConfirm();
  const { settings } = state;
  const currencies = useMemo(allCurrencies, []);
  const fileRef = useRef<HTMLInputElement>(null);
  const [catKind, setCatKind] = useState<CategoryKind>('expense');
  const [editingCat, setEditingCat] = useState<Category | 'new' | null>(null);

  const update = (patch: Partial<typeof settings>) => dispatch({ type: 'settings/update', patch });
  const sizeKb = useMemo(() => Math.round(new Blob([JSON.stringify(state)]).size / 1024), [state]);
  const usage = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of state.transactions) if (t.categoryId) m.set(t.categoryId, (m.get(t.categoryId) ?? 0) + 1);
    return m;
  }, [state.transactions]);

  const importBackup = async (file: File) => {
    try {
      const next = normaliseState(JSON.parse(await file.text()));
      const ok = await confirm({
        title: 'Restore this backup?',
        message: `It contains ${next.transactions.length} transactions and ${next.accounts.length} accounts. Everything currently in the app will be replaced.`,
        confirmLabel: 'Replace my data',
        danger: true,
      });
      if (!ok) return;
      dispatch({ type: 'state/replace', state: { ...next, settings: { ...next.settings, onboarded: true } } });
      toast('Backup restored');
    } catch (err) {
      toast(err instanceof Error && err.message.length < 80 ? err.message : 'That file could not be read as a backup.');
    }
  };

  const loadDemo = async () => {
    const ok = await confirm({
      title: 'Load sample data?',
      message: 'This replaces everything in the app with six months of sample activity. Export a backup first if you want to keep your data.',
      confirmLabel: 'Load sample data',
      danger: true,
    });
    if (!ok) return;
    dispatch({ type: 'state/replace', state: buildDemoState(settings) });
    navigate('/');
    toast('Sample data loaded');
  };

  const eraseAll = async () => {
    const ok = await confirm({
      title: 'Erase everything?',
      message: 'All accounts, transactions, budgets, goals and settings will be permanently deleted from this browser. This cannot be undone.',
      confirmLabel: 'Erase everything',
      danger: true,
    });
    if (!ok) return;
    localStorage.removeItem(STORAGE_KEY);
    dispatch({ type: 'state/replace', state: emptyState() });
    navigate('/');
  };

  return (
    <>
      <PageHeader title="Settings" />

      {!saveOk && (
        <div className="callout warn" style={{ marginBottom: 16 }}>
          <TriangleAlert size={18} />
          <span>Your latest changes could not be saved. The browser may be blocking storage or be out of space. Export a backup now.</span>
        </div>
      )}

      <div className="grid">
        <div className="span-6 stack">
          <section className="card">
            <h2 className="card-title">Preferences</h2>
            <Row title="Your name" desc="Used in the greeting on the overview.">
              <input className="input" value={settings.name} onChange={(e) => update({ name: e.target.value })} maxLength={40} placeholder="Optional" />
            </Row>
            <Row title="Currency" desc="Changing it relabels amounts; it does not convert them.">
              <select className="select" value={settings.currency} onChange={(e) => update({ currency: e.target.value })}>
                {currencies.map((c) => (
                  <option key={c} value={c}>
                    {c} · {currencyName(c)}
                  </option>
                ))}
              </select>
            </Row>
            <Row title="Show cents" desc="Display amounts with two decimal places.">
              <Switch checked={!settings.hideDecimals} onChange={(v) => update({ hideDecimals: !v })} label="Show cents" />
            </Row>
            <Row title="Appearance">
              <Segmented<ThemePref>
                label="Theme"
                value={settings.theme}
                onChange={(theme) => update({ theme })}
                options={[
                  { value: 'system', label: 'System' },
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                ]}
              />
            </Row>
            <Row title="Hide amounts" desc="Blur every amount, for using the app in public.">
              <Switch checked={settings.privacy} onChange={(v) => update({ privacy: v })} label="Hide amounts" />
            </Row>
          </section>

          <section className="card">
            <h2 className="card-title">Your data</h2>
            <p className="card-subtitle" style={{ marginBottom: 6 }}>
              Everything is stored in this browser only ({state.transactions.length} transactions, about {sizeKb} KB). Nothing is sent anywhere.
              Clearing your browser data deletes it, so export a backup regularly.
            </p>
            <Row title="Export backup" desc="A JSON file you can restore later or on another device.">
              <button type="button" className="btn" onClick={() => exportBackup(state)}>
                <Download size={16} /> Export
              </button>
            </Row>
            <Row title="Restore backup" desc="Replace all data with a backup file.">
              <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
                <Upload size={16} /> Import
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) importBackup(f);
                  e.target.value = '';
                }}
              />
            </Row>
            <Row title="Export transactions" desc="All transactions as a spreadsheet-friendly CSV.">
              <button type="button" className="btn" onClick={() => exportCsv(state, state.transactions)} disabled={!state.transactions.length}>
                <FileSpreadsheet size={16} /> CSV
              </button>
            </Row>
            <Row title="Sample data" desc="Replace everything with demo data to explore.">
              <button type="button" className="btn" onClick={loadDemo}>
                <Sparkles size={16} /> Load
              </button>
            </Row>
            <Row title="Erase everything" desc="Start over with an empty wallet.">
              <button type="button" className="btn danger" onClick={eraseAll}>
                <Trash2 size={16} /> Erase
              </button>
            </Row>
          </section>
        </div>

        <section className="card span-6">
          <div className="card-header">
            <h2 className="card-title">Categories</h2>
            <Segmented
              label="Category type"
              value={catKind}
              onChange={setCatKind}
              options={[
                { value: 'expense', label: 'Expenses' },
                { value: 'income', label: 'Income' },
              ]}
            />
          </div>
          <div className="list">
            {state.categories
              .filter((c) => c.kind === catKind)
              .map((c) => (
                <button key={c.id} type="button" className="list-item" onClick={() => setEditingCat(c)}>
                  <ChipIcon icon={c.icon} color={c.color} size="sm" />
                  <span className="list-main">
                    <span className="list-title">{c.name}</span>
                  </span>
                  <span className="list-meta">{usage.get(c.id) ?? 0} uses</span>
                </button>
              ))}
          </div>
          <button type="button" className="btn block" style={{ marginTop: 12 }} onClick={() => setEditingCat('new')}>
            <Plus size={16} /> Add {catKind} category
          </button>
        </section>
      </div>

      <p className="muted" style={{ fontSize: 12.5, marginTop: 24, textAlign: 'center' }}>
        My Wallet · local-first personal finance · press <span className="kbd">N</span> anywhere to add a transaction
      </p>

      {editingCat && (
        <CategoryForm
          initial={editingCat === 'new' ? null : editingCat}
          kind={editingCat === 'new' ? catKind : editingCat.kind}
          onClose={() => setEditingCat(null)}
        />
      )}
    </>
  );
}
