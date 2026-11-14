import { addMonths, currentMonth, daysInMonth, todayISO } from './dates';
import { defaultCategories, uid } from './defaults';
import type { Account, AppState, Goal, Recurring, Settings, Transaction } from './types';

/**
 * Rough units-per-USD, only used to make demo amounts look plausible in the
 * chosen currency. Not exchange rates for anything real.
 */
const DEMO_SCALE: Record<string, number> = {
  USD: 1, EUR: 0.92, GBP: 0.79, CHF: 0.88, CAD: 1.37, AUD: 1.52, AED: 3.67,
  KES: 129, NGN: 1500, UGX: 3700, TZS: 2600, RWF: 1350, ZAR: 18, GHS: 15, ZMW: 26,
  MWK: 1730, ETB: 120, XOF: 600, EGP: 49, MAD: 10, INR: 84, JPY: 150, CNY: 7.2, BRL: 5.5,
};

/** Small deterministic PRNG so the demo looks the same on every load. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildDemoState(settings: Settings): AppState {
  const rand = mulberry32(42);
  const scale = DEMO_SCALE[settings.currency] ?? 1;

  /** Base amount in "dollars" -> minor units in the target currency, rounded to a natural price. */
  const money = (base: number) => {
    const v = base * scale;
    const step = v >= 10_000 ? 100 : v >= 1_000 ? 10 : v >= 100 ? 1 : 0.05;
    return Math.round(Math.round(v / step) * step * 100);
  };
  const between = (lo: number, hi: number) => money(lo + rand() * (hi - lo));
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];

  const now = Date.now();
  const acc = (name: string, type: Account['type'], opening: number, color: number): Account => ({
    id: uid(), name, type, openingBalance: money(opening), color, archived: false, createdAt: now,
  });

  const bank = acc('Main bank', 'bank', 1800, 0);
  const mobile = acc('Mobile money', 'mobile', 120, 2);
  const cash = acc('Cash', 'cash', 60, 3);
  const card = acc('Credit card', 'card', -350, 7);
  const savings = acc('Savings', 'savings', 2600, 5);
  const accounts = [bank, mobile, cash, card, savings];

  const today = todayISO();
  const thisMonth = currentMonth();
  const txs: Transaction[] = [];
  let created = now - 10_000_000;

  const add = (date: string, type: Transaction['type'], amount: number, accountId: string, extra: Partial<Transaction> = {}) => {
    if (date > today) return;
    txs.push({ id: uid(), type, amount, date, accountId, note: '', createdAt: created++, ...extra });
  };
  const day = (month: string, d: number) => `${month}-${String(Math.min(d, daysInMonth(month))).padStart(2, '0')}`;

  const spendAccounts = [mobile.id, mobile.id, card.id, cash.id];
  const dining = ['Lunch', 'Coffee', 'Dinner out', 'Takeaway', 'Brunch'];
  const shops = ['Clothes', 'Shoes', 'Home supplies', 'Electronics accessory', 'Books'];
  const fun = ['Cinema', 'Concert tickets', 'Bowling', 'Museum'];

  for (let i = -6; i <= 0; i++) {
    const month = addMonths(thisMonth, i);
    const dim = daysInMonth(month);

    add(day(month, 25), 'income', money(3200), bank.id, { categoryId: 'salary', note: 'Monthly salary' });
    if (rand() > 0.45) add(day(month, 8 + Math.floor(rand() * 15)), 'income', between(250, 700), mobile.id, { categoryId: 'freelance', note: 'Design project' });
    if (i % 3 === 0) add(day(month, 28), 'income', between(30, 70), savings.id, { categoryId: 'investments', note: 'Interest' });

    add(day(month, 1), 'expense', money(900), bank.id, { categoryId: 'housing', note: 'Rent' });
    add(day(month, 5), 'expense', between(55, 95), bank.id, { categoryId: 'utilities', note: 'Electricity & water' });
    add(day(month, 10), 'expense', money(40), mobile.id, { categoryId: 'internet', note: 'Home internet' });
    add(day(month, 3), 'expense', money(30), card.id, { categoryId: 'health', note: 'Gym membership' });
    add(day(month, 15), 'expense', money(12), card.id, { categoryId: 'subscriptions', note: 'Video streaming' });
    add(day(month, 20), 'expense', money(6), card.id, { categoryId: 'subscriptions', note: 'Music streaming' });
    add(day(month, dim), 'expense', between(2, 5), mobile.id, { categoryId: 'fees', note: 'Transaction fees' });

    for (let w = 0; w < 4; w++) {
      add(day(month, 2 + w * 7 + Math.floor(rand() * 3)), 'expense', between(45, 105), pick([card.id, mobile.id]), { categoryId: 'groceries', note: 'Supermarket' });
    }
    for (let k = 0, n = 6 + Math.floor(rand() * 4); k < n; k++) {
      add(day(month, 1 + Math.floor(rand() * dim)), 'expense', between(6, 32), pick(spendAccounts), { categoryId: 'dining', note: pick(dining) });
    }
    for (let k = 0, n = 10 + Math.floor(rand() * 6); k < n; k++) {
      add(day(month, 1 + Math.floor(rand() * dim)), 'expense', between(1.5, 7), pick([mobile.id, cash.id]), { categoryId: 'transport', note: pick(['Bus fare', 'Ride share', 'Train']) });
    }
    for (let k = 0; k < 2; k++) {
      add(day(month, 6 + k * 13), 'expense', between(38, 58), card.id, { categoryId: 'fuel', note: 'Fuel' });
    }
    for (let k = 0, n = 1 + Math.floor(rand() * 3); k < n; k++) {
      add(day(month, 1 + Math.floor(rand() * dim)), 'expense', between(18, 120), card.id, { categoryId: 'shopping', note: pick(shops) });
    }
    for (let k = 0, n = Math.floor(rand() * 3); k < n; k++) {
      add(day(month, 1 + Math.floor(rand() * dim)), 'expense', between(10, 45), pick(spendAccounts), { categoryId: 'entertainment', note: pick(fun) });
    }
    if (rand() > 0.5) add(day(month, 12 + Math.floor(rand() * 10)), 'expense', between(15, 70), mobile.id, { categoryId: 'health', note: 'Pharmacy' });
    if (rand() > 0.6) add(day(month, 1 + Math.floor(rand() * dim)), 'expense', between(20, 60), mobile.id, { categoryId: 'gifts', note: 'Birthday gift' });
    add(day(month, 14), 'expense', between(10, 28), pick(spendAccounts), { categoryId: 'personal', note: 'Haircut' });
    if (i === -3) add(day(month, 18), 'expense', money(420), card.id, { categoryId: 'travel', note: 'Weekend trip' });
    if (i === -1) add(day(month, 9), 'expense', money(150), bank.id, { categoryId: 'education', note: 'Online course' });

    add(day(month, 26), 'transfer', money(400), bank.id, { toAccountId: savings.id, note: 'Monthly saving' });
    add(day(month, 2), 'transfer', money(330), bank.id, { toAccountId: mobile.id, note: 'Top up mobile money' });
    add(day(month, 2), 'transfer', money(80), bank.id, { toAccountId: cash.id, note: 'Cash withdrawal' });
    add(day(month, 27), 'transfer', money(470), bank.id, { toAccountId: card.id, note: 'Card repayment' });
  }

  const recurring: Recurring[] = [
    { name: 'Rent', type: 'expense', amount: money(900), categoryId: 'housing', accountId: bank.id, day: 1 },
    { name: 'Gym membership', type: 'expense', amount: money(30), categoryId: 'health', accountId: card.id, day: 3 },
    { name: 'Home internet', type: 'expense', amount: money(40), categoryId: 'internet', accountId: mobile.id, day: 10 },
    { name: 'Video streaming', type: 'expense', amount: money(12), categoryId: 'subscriptions', accountId: card.id, day: 15 },
    { name: 'Music streaming', type: 'expense', amount: money(6), categoryId: 'subscriptions', accountId: card.id, day: 20 },
    { name: 'Monthly salary', type: 'income', amount: money(3200), categoryId: 'salary', accountId: bank.id, day: 25 },
  ].map(({ day: d, ...r }) => {
    const nextMonth = `${thisMonth}-${String(d).padStart(2, '0')}` > today ? thisMonth : addMonths(thisMonth, 1);
    return {
      ...r,
      type: r.type as Recurring['type'],
      id: uid(),
      frequency: 'monthly' as const,
      anchorDay: d,
      nextDate: day(nextMonth, d),
      active: true,
    };
  });

  const goal = (name: string, target: number, monthsOut: number, icon: Goal['icon'], color: number, deposits: number[]): Goal => ({
    id: uid(),
    name,
    target: money(target),
    deadline: day(addMonths(thisMonth, monthsOut), 28),
    icon,
    color,
    createdAt: now,
    entries: deposits.map((d, idx) => ({ id: uid(), date: day(addMonths(thisMonth, idx - deposits.length + 1), 26), amount: money(d) })),
  });

  const goals = [
    goal('Emergency fund', 6000, 10, 'piggy', 0, [800, 400, 400, 400, 400]),
    goal('New laptop', 1500, 4, 'laptop', 6, [300, 200, 200, 200]),
    goal('Holiday', 2500, 8, 'plane', 2, [250, 150, 200]),
  ];

  return {
    version: 1,
    settings: { ...settings, onboarded: true },
    accounts,
    categories: defaultCategories(),
    transactions: txs,
    budgets: [
      { categoryId: 'groceries', amount: money(380) },
      { categoryId: 'dining', amount: money(170) },
      { categoryId: 'transport', amount: money(70) },
      { categoryId: 'fuel', amount: money(110) },
      { categoryId: 'shopping', amount: money(150) },
      { categoryId: 'entertainment', amount: money(60) },
      { categoryId: 'utilities', amount: money(100) },
      { categoryId: 'subscriptions', amount: money(20) },
    ],
    goals,
    recurring,
  };
}
