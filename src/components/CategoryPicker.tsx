import { useLookups, useStore } from '../lib/store';
import type { CategoryKind } from '../lib/types';
import { ChipIcon } from './ui';

/**
 * Two-step category choice: a grid of top-level categories, then (if the
 * chosen one has any) a row of its sub-categories. Picking the parent alone
 * is always allowed.
 */
export function CategoryPicker({
  kind,
  value,
  onChange,
}: {
  kind: CategoryKind;
  value: string | undefined;
  onChange: (id: string) => void;
}) {
  const { state } = useStore();
  const { category, children, rollup } = useLookups();
  const parents = state.categories.filter((c) => c.kind === kind && !c.parentId);
  const parentId = rollup(value);
  const subs = parentId ? (children.get(parentId) ?? []) : [];
  const parent = parentId ? category.get(parentId) : undefined;

  return (
    <>
      <div className="picker" role="group" aria-label="Category">
        {parents.map((c) => (
          <button type="button" key={c.id} className="picker-item" aria-pressed={parentId === c.id} onClick={() => onChange(c.id)}>
            <ChipIcon icon={c.icon} color={c.color} size="sm" />
            <span className="truncate" style={{ maxWidth: '100%' }}>
              {c.name}
            </span>
          </button>
        ))}
      </div>
      {subs.length > 0 && parent && (
        <div className="sub-picker" role="group" aria-label={`${parent.name} sub-category`}>
          <button type="button" className="sub-chip" aria-pressed={value === parent.id} onClick={() => onChange(parent.id)}>
            Any {parent.name.toLowerCase()}
          </button>
          {subs.map((s) => (
            <button type="button" key={s.id} className="sub-chip" aria-pressed={value === s.id} onClick={() => onChange(s.id)}>
              {s.name}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** <option>s for a category <select>, sub-categories indented under their parent. */
export function CategoryOptions({ kind }: { kind?: CategoryKind }) {
  const { state } = useStore();
  const { children } = useLookups();
  const parents = state.categories.filter((c) => !c.parentId && (!kind || c.kind === kind));
  return (
    <>
      {parents.map((p) => [
        <option key={p.id} value={p.id}>
          {p.name}
        </option>,
        ...(children.get(p.id) ?? []).map((s) => (
          <option key={s.id} value={s.id}>
            {'    '}
            {s.name}
          </option>
        )),
      ])}
    </>
  );
}

/** "Dining out › Coffee" or just "Dining out". */
export function useCategoryLabel() {
  const { category } = useLookups();
  return (id: string | undefined) => {
    const c = id ? category.get(id) : undefined;
    if (!c) return 'Uncategorized';
    const p = c.parentId ? category.get(c.parentId) : undefined;
    return p ? `${p.name} › ${c.name}` : c.name;
  };
}
