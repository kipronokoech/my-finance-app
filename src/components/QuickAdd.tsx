import { ArrowLeftRight } from 'lucide-react';
import { todayISO } from '../lib/dates';
import { uid } from '../lib/defaults';
import { useLookups, useStore } from '../lib/store';
import type { Template } from '../lib/types';
import { useToast } from './feedback';
import { useOverdraftGuard } from './overdraft';
import { draftFromTemplate, useTxEditor } from './TxEditor';
import { ChipIcon, Money } from './ui';

/**
 * Templates with a fixed amount are recorded with one tap (with undo).
 * Templates without an amount open the editor pre-filled.
 */
export function useUseTemplate() {
  const { dispatch } = useStore();
  const openTx = useTxEditor();
  const toast = useToast();
  const guardOverdraft = useOverdraftGuard();
  return async (t: Template) => {
    if (!t.amount) {
      openTx(draftFromTemplate(t));
      return;
    }
    if (!(await guardOverdraft(t.accountId, t.type === 'income' ? t.amount : -t.amount))) return;
    const txId = uid();
    if (!(await dispatch({ type: 'template/post', id: t.id, date: todayISO(), txId }))) return;
    toast(`${t.name} added`, { label: 'Undo', run: () => dispatch({ type: 'tx/delete', id: txId }) });
  };
}

export function TemplateButton({ template: t }: { template: Template }) {
  const { category, account } = useLookups();
  const use = useUseTemplate();
  const cat = t.categoryId ? category.get(t.categoryId) : undefined;
  const acc = account.get(t.accountId);
  return (
    <button type="button" className="quick-btn" onClick={() => use(t)} title={t.amount ? 'Add now' : 'Opens the form to enter the amount'}>
      {t.type === 'transfer' ? <ChipIcon icon={ArrowLeftRight} size="sm" neutral /> : <ChipIcon icon={cat?.icon ?? 'other'} color={cat?.color} size="sm" />}
      <span className="list-main">
        <span className="list-title">{t.name}</span>
        <span className="list-meta">
          {t.amount ? <Money value={t.amount} currency={acc?.currency} /> : 'Enter amount'}
        </span>
      </span>
    </button>
  );
}
