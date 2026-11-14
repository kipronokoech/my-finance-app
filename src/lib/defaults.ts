import type { AccountType, AppState, Category, Settings } from './types';
import type { IconName } from './icons';

/**
 * Collision-resistant id. crypto.randomUUID only exists in secure contexts
 * (https or localhost), so opening the dev server from a phone over the LAN
 * would break it; getRandomValues works everywhere.
 */
export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto && window.isSecureContext) {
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

export function defaultCategories(): Category[] {
  return [
    ...EXPENSE_CATEGORIES.map(([id, name, icon, color]) => ({ id, name, icon, color, kind: 'expense' as const })),
    ...INCOME_CATEGORIES.map(([id, name, icon, color]) => ({ id, name, icon, color, kind: 'income' as const })),
  ];
}

export function defaultSettings(): Settings {
  return {
    name: '',
    currency: 'USD',
    theme: 'system',
    hideDecimals: false,
    privacy: false,
    onboarded: false,
  };
}

export function emptyState(): AppState {
  return {
    version: 1,
    settings: defaultSettings(),
    accounts: [],
    categories: defaultCategories(),
    transactions: [],
    budgets: [],
    goals: [],
    recurring: [],
  };
}
