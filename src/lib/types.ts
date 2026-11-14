import type { IconName } from './icons';

/**
 * Money is always stored as an integer number of minor units (amount x 100),
 * regardless of currency. This avoids floating-point drift when summing
 * (0.1 + 0.2 !== 0.3) and keeps every calculation exact.
 */
export type Minor = number;

/** Calendar date in the user's local time zone, formatted YYYY-MM-DD. */
export type ISODate = string;

/** Calendar month, formatted YYYY-MM. */
export type MonthKey = string;

export type TxType = 'expense' | 'income' | 'transfer';
export type CategoryKind = 'expense' | 'income';
export type AccountType = 'cash' | 'bank' | 'mobile' | 'card' | 'savings' | 'investment' | 'loan';
export type Frequency = 'weekly' | 'monthly' | 'yearly';
export type ThemePref = 'system' | 'light' | 'dark';

/** Index into the 8-slot palette defined in styles.css (--c-0 .. --c-7). */
export type ColorSlot = number;

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  /** Balance before the first recorded transaction. Negative for debts. */
  openingBalance: Minor;
  color: ColorSlot;
  archived: boolean;
  createdAt: number;
}

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
  icon: IconName;
  color: ColorSlot;
}

export interface Transaction {
  id: string;
  type: TxType;
  /** Always positive; the type decides the direction. */
  amount: Minor;
  date: ISODate;
  accountId: string;
  /** Destination account, transfers only. */
  toAccountId?: string;
  /** Expense and income only. Missing means "Uncategorized". */
  categoryId?: string;
  note: string;
  /** Set when the transaction was created from a recurring item. */
  recurringId?: string;
  createdAt: number;
}

/** A monthly spending limit for one expense category. */
export interface Budget {
  categoryId: string;
  amount: Minor;
}

/** Positive amount = money put towards the goal, negative = withdrawn. */
export interface GoalEntry {
  id: string;
  date: ISODate;
  amount: Minor;
}

export interface Goal {
  id: string;
  name: string;
  target: Minor;
  deadline?: ISODate;
  icon: IconName;
  color: ColorSlot;
  entries: GoalEntry[];
  createdAt: number;
}

export interface Recurring {
  id: string;
  name: string;
  type: 'expense' | 'income';
  amount: Minor;
  categoryId?: string;
  accountId: string;
  frequency: Frequency;
  /**
   * Day of month the item was first scheduled on. Kept separately from
   * nextDate so that "the 31st" survives short months (31 Jan -> 28 Feb -> 31 Mar).
   */
  anchorDay: number;
  nextDate: ISODate;
  active: boolean;
}

export interface Settings {
  name: string;
  currency: string;
  theme: ThemePref;
  /** Show amounts without the minor-unit decimals. */
  hideDecimals: boolean;
  /** Blur all amounts on screen, for using the app in public. */
  privacy: boolean;
  onboarded: boolean;
}

export interface AppState {
  version: 1;
  settings: Settings;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  goals: Goal[];
  recurring: Recurring[];
}
