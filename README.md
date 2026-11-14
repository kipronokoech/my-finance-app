# My Wallet

A private, local-first personal finance app. Track spending across bank, mobile money, cash and cards; set monthly budgets; save towards goals; and keep on top of bills. No account, no server: your data stays in your browser.

## Run it

Requires Node 20 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
```

```bash
npm run build      # type-check and produce a static site in dist/
npm run preview    # serve the production build locally
```

The build is a plain static site. Host `dist/` anywhere (or open it from any static file server); routing uses the URL hash, so no server rewrites are needed.

## What it does

| Area | Highlights |
|---|---|
| Overview | Net worth with 12-month trend, this month's income/spending vs the same point last month, 6-month cash flow, "safe to spend per day", where your money went, bills due soon, recent activity, goals and balances |
| Transactions | Expense, income and transfers; search and filter by month, type, account and category; grouped by day with daily totals; CSV export; undo on delete |
| Accounts | Cash, bank, mobile money, savings, investments, credit cards and loans; balances computed from history; correct a balance without editing history; archive old accounts |
| Budgets | Monthly limit per category, a "today" tick showing pace through the month, pace warnings for steady spending, one-click budgets suggested from your last 3 months |
| Goals | Target and optional date, required monthly saving, add or withdraw money |
| Bills & recurring | Weekly, monthly or yearly items; mark paid or received in one tap (records the transaction and moves the due date); skip or pause; fixed costs as a share of income |
| Insights | 3/6/12-month averages, savings rate, income vs spending, net worth, category breakdown and trend, largest expenses |
| Settings | Currency, decimals, light/dark/system theme, "hide amounts" privacy blur, category editor, JSON backup and restore, sample data, erase all |

Keyboard: press `N` anywhere to add a transaction; `Enter` saves; `Esc` closes.

## Your data

- Stored in `localStorage` under the key `my-wallet:v1`. Nothing leaves the device.
- Clearing site data in your browser deletes it. **Export a backup from Settings regularly.**
- Data is per browser: a phone and a laptop each have their own copy. Use backup/restore to move it.
- Several open tabs stay in sync.

## Project layout

```
src/
  lib/            pure logic, no UI
    types.ts      data model (single source of truth)
    calc.ts       balances, totals, budgets, goals: pure functions
    store.tsx     reducer, persistence, validation of loaded/imported data
    dates.ts      local-date helpers (never parses YYYY-MM-DD as UTC)
    money.ts      formatting and parsing of amounts
    seed.ts       deterministic sample data
  components/     shared UI: modal, forms, charts, transaction editor, layout
  pages/          one file per screen
  styles.css      design tokens (light and dark) and all styling
```

## Design decisions

- **Money is stored as integer minor units** (amount x 100). Sums are exact; formatting happens only at the edge.
- **Dates are local calendar strings** (`YYYY-MM-DD`). This avoids the classic off-by-one-day bug from UTC parsing.
- **Balances are derived, never stored.** An account's balance is its opening balance plus its transactions, so it cannot drift out of sync. "Correcting" a balance adjusts the opening balance and leaves history intact.
- **One reducer, plain React context.** The whole state is small enough that a state library would add weight without benefit.
- **Charts** use Recharts with a colour-blind-checked palette in a fixed order; income is always series 1 and spending series 2. Each chart has a hidden data table for screen readers.

## Known limitations and next steps

- Single currency. Changing the currency relabels amounts; it does not convert them.
- No bank or mobile-money statement import yet. A CSV importer with column mapping would be the most valuable next feature.
- No cloud sync. If you want the same data on phone and laptop, the next step would be optional encrypted sync, or a native wrapper.
- Recurring items are confirmed manually rather than posted automatically, by design, so nothing appears in your history that you did not see.
- Backups are validated for shape, not field by field; only restore files exported from this app.
- The JS bundle is about 220 KB gzipped, mostly the charting library. Fine for a personal app; route-level code splitting would trim it if needed.
