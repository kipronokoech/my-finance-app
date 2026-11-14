import { projectBalance } from '../lib/calc';
import { useStore, useMoney } from '../lib/store';
import { useConfirm } from './feedback';

/**
 * Ask before a change would take a cash, bank, mobile money or savings
 * account below zero. Resolves true to go ahead. Cards and loans are skipped
 * because owing on them is normal.
 */
export function useOverdraftGuard() {
  const { state } = useStore();
  const confirm = useConfirm();
  const fmt = useMoney();
  return async (accountId: string, delta: number, excludeTxId?: string): Promise<boolean> => {
    const p = projectBalance(state, accountId, delta, excludeTxId);
    if (!p || !p.overdraws) return true;
    const account = state.accounts.find((a) => a.id === accountId)!;
    const money = (m: number) => fmt(m, { currency: account.currency });
    return confirm({
      title: `Overdraw ${account.name}?`,
      message:
        p.before < 0
          ? `${account.name} is already overdrawn at ${money(p.before)}. This takes it to ${money(p.after)}.`
          : `${account.name} has ${money(p.before)}. This takes it to ${money(p.after)}, below zero. Overdrafts and mobile money credit usually cost fees.`,
      confirmLabel: 'Record anyway',
      danger: true,
    });
  };
}
