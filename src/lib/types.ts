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

/**
 * A currency the user holds, other than the base currency.
 * `rate` is how many base-currency units one unit of this currency is worth
 * (base KES: USD rate ~129 means 1 USD = 129 KES).
 */
export interface CurrencyRate {
  code: string;
  rate: number;
  updatedAt: number;
  source: 'manual' | 'online';
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  /** ISO 4217 code. All of this account's amounts are in this currency. */
  currency: string;
  /** Balance before the first recorded transaction, in the account's currency. Negative for debts. */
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
  /** Set for sub-categories (one level deep). Reports roll sub-categories up into their parent. */
  parentId?: string;
}

export interface Transaction {
  id: string;
  type: TxType;
  /** Always positive, in the (source) account's currency; the type decides the direction. */
  amount: Minor;
  date: ISODate;
  accountId: string;
  /** Destination account, transfers only. */
  toAccountId?: string;
  /**
   * Amount that arrived in the destination account, in its currency. Only set
   * when the two accounts use different currencies (an exchange).
   */
  toAmount?: Minor;
  /**
   * Base-currency units per unit of the account's currency at the time of the
   * transaction. Missing when the account is in the base currency. Keeping it
   * per transaction means past reports do not shift when rates are updated.
   */
  rate?: number;
  /** Expense and income only. Missing means "Uncategorized". May be a sub-category. */
  categoryId?: string;
  note: string;
  /** Set when the transaction was created from a recurring item. */
  recurringId?: string;
  /**
   * Set when the transaction came from an imported statement: the statement
   * line's identity (M-PESA: `lineKey`), so importing it again adds nothing.
   * A line split in two (a Fuliza repayment and its cost) adds `#cost` to the second.
   */
  importKey?: string;
  createdAt: number;
}

/** A saved transaction you add often. Leaving the amount out means "ask each time". */
export interface Template {
  id: string;
  name: string;
  type: TxType;
  amount?: Minor;
  accountId: string;
  toAccountId?: string;
  categoryId?: string;
  note: string;
}

/** A monthly spending limit for one top-level expense category (includes its sub-categories). Base currency. */
export interface Budget {
  categoryId: string;
  amount: Minor;
}

/** Positive amount = money put towards the goal, negative = withdrawn. Base currency. */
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
  /** In the account's currency. */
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
  /** Totals, budgets and goals are expressed in this currency. */
  baseCurrency: string;
  theme: ThemePref;
  /** Show amounts without the minor-unit decimals. */
  hideDecimals: boolean;
  /** Blur all amounts on screen, for using the app in public. */
  privacy: boolean;
  onboarded: boolean;
  /** When a backup file was last exported (ms since epoch). */
  lastBackupAt?: number;
  /** Remind to export a backup after this many days; 0 turns reminders off. */
  backupReminderDays: number;
}

export interface AppState {
  version: 2;
  settings: Settings;
  currencies: CurrencyRate[];
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  templates: Template[];
  budgets: Budget[];
  goals: Goal[];
  recurring: Recurring[];
}
