import type { AccountType, AppState, Category, Settings } from './types';
import type { IconName } from './icons';

/**
 * Collision-resistant id. crypto.randomUUID only exists in secure contexts
 * (https or localhost), so opening the dev server from a phone over the LAN
 * would break it; getRandomValues works everywhere.
 */
export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto && (typeof window === 'undefined' || window.isSecureContext)) {
    return crypto.randomUUID();
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const ACCOUNT_TYPES: Record<AccountType, { label: string; icon: IconName; liability: boolean }> = {
  cash: { label: 'Cash', icon: 'cash', liability: false },
  bank: { label: 'Bank account', icon: 'bank', liability: false },
  mobile: { label: 'Mobile money', icon: 'phone', liability: false },
  savings: { label: 'Savings', icon: 'piggy', liability: false },
  investment: { label: 'Investment', icon: 'invest', liability: false },
  card: { label: 'Credit card', icon: 'card', liability: true },
  loan: { label: 'Loan', icon: 'receipt', liability: true },
};

type CategorySeed = [id: string, name: string, icon: IconName, color: number];

const EXPENSE_CATEGORIES: CategorySeed[] = [
  ['groceries', 'Groceries', 'cart', 2],
  ['dining', 'Dining out', 'food', 1],
  ['transport', 'Transport', 'bus', 0],
  ['fuel', 'Fuel', 'fuel', 3],
  ['housing', 'Rent & housing', 'home', 6],
  ['utilities', 'Utilities', 'bolt', 3],
  ['internet', 'Internet & phone', 'wifi', 0],
  ['shopping', 'Shopping', 'bag', 4],
  ['health', 'Health', 'health', 7],
  ['entertainment', 'Entertainment', 'film', 6],
  ['subscriptions', 'Subscriptions', 'repeat', 4],
  ['education', 'Education', 'school', 5],
  ['personal', 'Personal care', 'care', 4],
  ['gifts', 'Gifts & giving', 'gift', 7],
  ['travel', 'Travel', 'plane', 0],
  ['family', 'Family', 'family', 1],
  ['fees', 'Fees & charges', 'receipt', 1],
  ['other-expense', 'Other', 'other', 5],
];

const INCOME_CATEGORIES: CategorySeed[] = [
  ['salary', 'Salary', 'briefcase', 5],
  ['business', 'Business', 'business', 0],
  ['freelance', 'Side income', 'laptop', 6],
  ['investments', 'Investments', 'invest', 2],
  ['gifts-in', 'Gifts received', 'handcoins', 4],
  ['other-income', 'Other income', 'coins', 3],
];

/** Sub-categories: [parentId, slug, name, icon]. Ids are `${parentId}:${slug}`, colour follows the parent. */
const SUB_CATEGORIES: [parent: string, slug: string, name: string, icon: IconName][] = [
  ['groceries', 'supermarket', 'Supermarket', 'cart'],
  ['groceries', 'market', 'Market', 'sprout'],
  ['dining', 'restaurants', 'Restaurants', 'food'],
  ['dining', 'coffee', 'Coffee & snacks', 'coffee'],
  ['dining', 'takeaway', 'Takeaway', 'package'],
  ['transport', 'public', 'Public transport', 'bus'],
  ['transport', 'rideshare', 'Ride share', 'car'],
  ['transport', 'parking', 'Parking', 'car'],
  ['housing', 'rent', 'Rent', 'home'],
  ['housing', 'repairs', 'Repairs', 'tools'],
  ['utilities', 'electricity', 'Electricity', 'bolt'],
  ['utilities', 'water', 'Water', 'water'],
  ['internet', 'home-internet', 'Home internet', 'wifi'],
  ['internet', 'airtime', 'Airtime & data', 'phone'],
  ['shopping', 'clothes', 'Clothes', 'shirt'],
  ['shopping', 'electronics', 'Electronics', 'laptop'],
  ['shopping', 'home', 'Home', 'home'],
  ['health', 'pharmacy', 'Pharmacy', 'pill'],
  ['health', 'doctor', 'Doctor', 'health'],
  ['health', 'fitness', 'Fitness', 'gym'],
  ['subscriptions', 'streaming', 'Streaming', 'tv'],
  ['subscriptions', 'software', 'Software & cloud', 'laptop'],
  ['entertainment', 'events', 'Events', 'music'],
  ['entertainment', 'games', 'Games', 'game'],
];

export function defaultCategories(): Category[] {
  const parents: Category[] = [
    ...EXPENSE_CATEGORIES.map(([id, name, icon, color]) => ({ id, name, icon, color, kind: 'expense' as const })),
    ...INCOME_CATEGORIES.map(([id, name, icon, color]) => ({ id, name, icon, color, kind: 'income' as const })),
  ];
  const byId = new Map(parents.map((c) => [c.id, c]));
  const subs: Category[] = SUB_CATEGORIES.map(([parentId, slug, name, icon]) => {
    const parent = byId.get(parentId)!;
    return { id: `${parentId}:${slug}`, name, icon, color: parent.color, kind: parent.kind, parentId };
  });
  return [...parents, ...subs];
}

export function defaultSettings(): Settings {
  return {
    name: '',
    baseCurrency: 'USD',
    theme: 'system',
    hideDecimals: false,
    privacy: false,
    onboarded: false,
    backupReminderDays: 14,
  };
}

export function emptyState(): AppState {
  return {
    version: 2,
    settings: defaultSettings(),
    currencies: [],
    accounts: [],
    categories: defaultCategories(),
    transactions: [],
    templates: [],
    budgets: [],
    goals: [],
    recurring: [],
  };
}
