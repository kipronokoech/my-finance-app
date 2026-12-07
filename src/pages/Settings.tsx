import { useMemo, useRef, useState, type ReactNode } from 'react';
import { CornerDownRight, Download, FileSpreadsheet, FileText, Plus, Sparkles, Trash2, TriangleAlert, Upload } from 'lucide-react';
import { useConfirm, useToast } from '../components/feedback';
import { ChipIcon, ColorPicker, Field, Modal, PageHeader, Segmented, Switch } from '../components/ui';
import { emptyState, uid } from '../lib/defaults';
import { ICON_NAMES, iconFor, type IconName } from '../lib/icons';
import { exportCsv } from '../lib/io';
import { formatDate, toISODate } from '../lib/dates';
import { install, isIos, usePwa } from '../lib/pwa';
import { isNativeApp } from '../lib/native';
import { useExportBackup } from '../components/BackupReminder';
import { currencyName } from '../lib/money';
import { navigate } from '../lib/router';
import { buildDemoState } from '../lib/seed';
import { normaliseState, useStore, useFormStore } from '../lib/store';
import type { Category, CategoryKind, ThemePref } from '../lib/types';

function CategoryForm({
  initial,
  kind,
  parentId: presetParent,
  onClose,
}: {
  initial: Category | null;
  kind: CategoryKind;
  parentId?: string;
  onClose: () => void;
}) {
  const { state, dispatch } = useFormStore();
  const toast = useToast();
  const confirm = useConfirm();
  const presetParentCat = state.categories.find((c) => c.id === presetParent);
  const [name, setName] = useState(initial?.name ?? '');
  const [parentId, setParentId] = useState(initial?.parentId ?? presetParent ?? '');
  const [icon, setIcon] = useState<IconName>(initial?.icon ?? presetParentCat?.icon ?? 'other');
  const [color, setColor] = useState(initial?.color ?? presetParentCat?.color ?? 0);
  const [submitted, setSubmitted] = useState(false);

  // One level only: a category with sub-categories cannot itself become one.
  const hasChildren = !!initial && state.categories.some((c) => c.parentId === initial.id);
  const parents = state.categories.filter((c) => c.kind === kind && !c.parentId && c.id !== initial?.id);

  // Names must be unique among siblings ("Other" can exist under several parents).
  const duplicate = state.categories.some(
    (c) =>
      c.kind === kind &&
      c.id !== initial?.id &&
      (c.parentId ?? '') === parentId &&
      c.name.toLowerCase() === name.trim().toLowerCase(),
  );
  const error = !name.trim() ? 'Give it a name' : duplicate ? 'A category with this name already exists' : null;

  const save = async () => {
    setSubmitted(true);
    if (error) return;
    if (!(await dispatch({
      type: 'category/upsert',
      category: { id: initial?.id ?? uid(), name: name.trim(), kind, icon, color, parentId: parentId || undefined },
    }))) return;
    toast(initial ? 'Category saved' : 'Category added');
    onClose();
  };

  const remove = async () => {
    if (!initial) return;
    const subs = state.categories.filter((c) => c.parentId === initial.id);
    const ids = new Set([initial.id, ...subs.map((c) => c.id)]);
    const used = state.transactions.filter((t) => t.categoryId && ids.has(t.categoryId)).length;
    const parent = initial.parentId ? state.categories.find((c) => c.id === initial.parentId) : undefined;
    const ok = await confirm({
      title: `Delete "${initial.name}"?`,
      message: parent
        ? `${used} transactions move to "${parent.name}".`
        : `${subs.length ? `Its ${subs.length} sub-categories are deleted too. ` : ''}${used} transactions become Uncategorized, and any budget for it is removed.`,
      confirmLabel: 'Delete category',
      danger: true,
    });
    if (!ok) return;
    if (!(await dispatch({ type: 'category/delete', id: initial.id }))) return;
    toast('Category deleted');
    onClose();
  };

  return (
    <Modal
      title={initial ? 'Edit category' : presetParentCat ? `New sub-category of ${presetParentCat.name}` : `New ${kind} category`}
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
      <Field label="Belongs to" hint={hasChildren ? 'Has its own sub-categories, so it stays top level.' : undefined}>
        <select className="select" value={parentId} onChange={(e) => setParentId(e.target.value)} disabled={hasChildren}>
          <option value="">Nothing (top-level category)</option>
          {parents.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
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
  const fileRef = useRef<HTMLInputElement>(null);
  const [catKind, setCatKind] = useState<CategoryKind>('expense');
  const [editingCat, setEditingCat] = useState<{ cat: Category | null; parentId?: string } | null>(null);

  const update = (patch: Partial<typeof settings>) => dispatch({ type: 'settings/update', patch });
  const exportNow = useExportBackup();
  const pwa = usePwa();
  const lastBackup = settings.lastBackupAt
    ? `Last backup ${formatDate(toISODate(new Date(settings.lastBackupAt)))} (${Math.floor((Date.now() - settings.lastBackupAt) / 86_400_000)} days ago).`
    : 'No backup downloaded yet.';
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
      if (!(await dispatch({ type: 'state/replace', state: { ...next, settings: { ...next.settings, onboarded: true } } }))) return;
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
    if (!(await dispatch({ type: 'state/replace', state: buildDemoState(settings) }))) return;
    navigate('/');
    toast('Sample data loaded');
  };

  const eraseAll = async () => {
    const ok = await confirm({
      title: 'Erase everything?',
      message: 'All accounts, transactions, budgets, goals and settings will be permanently deleted from this ' + (isNativeApp() ? 'app' : 'browser') + '. This cannot be undone.',
      confirmLabel: 'Erase everything',
      danger: true,
    });
    if (!ok) return;
    if (!(await dispatch({ type: 'state/replace', state: emptyState() }))) return;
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
            <Row title={`Base currency: ${settings.baseCurrency}`} desc={`${currencyName(settings.baseCurrency)}. Totals, budgets and goals use it.`}>
              <a className="btn" href="#/currencies">
                Manage currencies
              </a>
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

          {!isNativeApp() && (
          <section className="card">
            <h2 className="card-title">App</h2>
            <Row
              title="Install on this device"
              desc={
                pwa.installed
                  ? 'Installed. It opens from your home screen or app list and works offline.'
                  : pwa.canInstall
                    ? 'Adds My Wallet to your home screen or app list. It then opens full screen and works offline.'
                    : isIos()
                      ? 'In Safari, tap Share, then Add to Home Screen.'
                      : "Use your browser's menu and choose Install app or Add to Home screen. Chrome and Edge support this."
              }
            >
              {pwa.installed ? (
                <span className="badge good">Installed</span>
              ) : pwa.canInstall ? (
                <button type="button" className="btn primary" onClick={() => void install()}>
                  <Download size={16} /> Install
                </button>
              ) : null}
            </Row>
          </section>
          )}

          <section className="card">
            <h2 className="card-title">Your data</h2>
            <p className="card-subtitle" style={{ marginBottom: 6 }}>
              Everything is stored {isNativeApp() ? 'in this app' : 'in this browser'} only ({state.transactions.length} transactions, about {sizeKb} KB). Nothing is sent anywhere.
              {isNativeApp() ? 'Uninstalling the app deletes it' : 'Clearing your browser data deletes it'}, so export a backup regularly.
            </p>
            <Row title="Export backup" desc={`A JSON file you can restore later or on another device. ${lastBackup}`}>
              <button type="button" className="btn" onClick={exportNow}>
                <Download size={16} /> Export
              </button>
            </Row>
            <Row title="Backup reminder" desc="Shown on the overview when the last backup is older than this.">
              <select
                className="select"
                value={settings.backupReminderDays}
                onChange={(e) => update({ backupReminderDays: Number(e.target.value) })}
                aria-label="Backup reminder"
              >
                <option value={7}>Every week</option>
                <option value={14}>Every 2 weeks</option>
                <option value={30}>Every month</option>
                <option value={0}>Off</option>
              </select>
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
            <Row title="M-PESA statement" desc="Import a statement PDF into an M-PESA account, and see what it says about your money.">
              <a className="btn" href="#/mpesa">
                <FileText size={16} /> Open
              </a>
            </Row>
            <Row title="Export transactions" desc="All transactions as a spreadsheet-friendly CSV.">
              <button type="button" className="btn" onClick={() => void exportCsv(state, state.transactions).catch((e) => toast(`Export failed: ${e instanceof Error ? e.message : e}`))} disabled={!state.transactions.length}>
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
              .filter((c) => c.kind === catKind && !c.parentId)
              .map((c) => (
                <div key={c.id} className="cat-group">
                  <div className="row" style={{ gap: 4 }}>
                    <button type="button" className="list-item" onClick={() => setEditingCat({ cat: c })}>
                      <ChipIcon icon={c.icon} color={c.color} size="sm" />
                      <span className="list-main">
                        <span className="list-title">{c.name}</span>
                      </span>
                      <span className="list-meta">{usage.get(c.id) ?? 0} uses</span>
                    </button>
                    <button
                      type="button"
                      className="btn ghost icon sm"
                      title={`Add a sub-category to ${c.name}`}
                      aria-label={`Add a sub-category to ${c.name}`}
                      onClick={() => setEditingCat({ cat: null, parentId: c.id })}
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                  {state.categories
                    .filter((s) => s.parentId === c.id)
                    .map((s) => (
                      <button key={s.id} type="button" className="list-item sub" onClick={() => setEditingCat({ cat: s })}>
                        <CornerDownRight size={14} className="muted" />
                        <span className="list-main">
                          <span className="list-title" style={{ fontWeight: 500 }}>
                            {s.name}
                          </span>
                        </span>
                        <span className="list-meta">{usage.get(s.id) ?? 0} uses</span>
                      </button>
                    ))}
                </div>
              ))}
          </div>
          <button type="button" className="btn block" style={{ marginTop: 12 }} onClick={() => setEditingCat({ cat: null })}>
            <Plus size={16} /> Add {catKind} category
          </button>
        </section>
      </div>

      <p className="muted" style={{ fontSize: 12.5, marginTop: 24, textAlign: 'center' }}>
        My Wallet · local-first personal finance · press <span className="kbd">N</span> anywhere to add a transaction
      </p>

      {editingCat && (
        <CategoryForm
          initial={editingCat.cat}
          kind={editingCat.cat?.kind ?? catKind}
          parentId={editingCat.parentId}
          onClose={() => setEditingCat(null)}
        />
      )}
    </>
  );
}
