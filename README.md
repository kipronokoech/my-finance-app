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

## Install on a phone

The production build is an installable app (PWA) that works offline. It needs to be served over HTTPS, so host it first:

- **GitHub Pages:** in the repository's Settings > Pages choose "GitHub Actions" as the source, then add the repository variable `DEPLOY_PAGES` = `true` (Settings > Secrets and variables > Actions > Variables). `.github/workflows/deploy.yml` then publishes every commit on `main` whose tests pass. Pages on a private repository needs a paid GitHub plan.
- Any other static host (Netlify, Cloudflare Pages) also works: build command `npm run build`, output folder `dist`.

Then open the site on the phone. In Chrome on Android use Settings > Install (or the browser menu > Install app); on iPhone use Safari's Share > Add to Home Screen. A new deployment shows a "new version is ready" banner; it only switches when you press Reload. App icons are generated with `node scripts/make-icons.mjs`.

## What it does

| Area | Highlights |
|---|---|
| Overview | Three health gauges (Balance, Cash flow, Spending), net worth trend, this month vs the same point last month, cash flow, safe to spend per day, where your money went, bills due soon, quick add, goals and balances |
| Transactions | Expense, income and transfers (including currency exchanges); search and filter by month, type, account, category or sub-category; grouped by day; CSV export; undo on delete |
| Accounts | Cash, bank, mobile money, savings, investments, credit cards and loans, each in its own currency; balances computed from history; correct a balance without editing history; archive old accounts |
| Currencies | Hold any number of currencies; set rates by hand (either direction) or fetch today's rates online; see what you hold in each; switch base currency with budgets and goals converted |
| Templates | Saved transactions for one-tap entry; templates without an amount open the form pre-filled; "save as template" when adding a transaction |
| Budgets | Monthly limit per top-level category (includes its sub-categories), a "today" tick showing pace, pace warnings for steady spending, budgets suggested from your last 3 months |
| Goals | Target and optional date, required monthly saving, add or withdraw money |
| Bills & recurring | Weekly, monthly or yearly items in any account currency; mark paid or received in one tap; skip or pause; fixed costs as a share of income |
| Insights | Any date range (presets or custom), grouped by day, week or month; filter by account, category and sub-category; drill from category into sub-categories; comparison with the previous period; net worth or account balance over time; largest transactions |
| Settings | Light/dark/system theme, decimals, "hide amounts" privacy blur, categories and sub-categories, JSON backup and restore, sample data, erase all |

Keyboard: press `N` anywhere to add a transaction; `Enter` saves; `Esc` closes.

## Android app (APK)

The same app packaged as an Android APK with Capacitor (`android/`). Everything ships inside the APK, so it works offline from the first launch. Backups and CSV exports open Android's share sheet (Drive, Files, email); restore uses Android's file picker. The Back button closes forms and menus first, then steps back a screen.

**One-time: create your signing key.** Android only installs an update signed with the same key as the installed app, and uninstalling wipes the wallet. So keep this key and its password safe (back the file up, password in a password manager); losing either means future versions can't update the app. It asks you for a password:

```bash
mkdir -p ~/.android-keys && keytool -genkeypair -v -keystore ~/.android-keys/my-wallet-release.jks -alias my-wallet -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=My Wallet"
```

**Build and sign a release** (needs Java 21 and the Android SDK; `scripts/android.sh` picks Homebrew's `openjdk@21` automatically). It asks for the key's password and writes `releases/my-wallet-<version>.apk`:

```bash
npm run apk:release
```

Before each new release, raise `version` in `package.json` (for example 1.0.0 to 1.0.1); the APK's version comes from it, and Android refuses an update whose version is not higher. For testing, `npm run apk:debug` builds a debug-signed APK.

**Install on the phone:** copy the APK over (USB, Drive or email), open it, and allow installing from that source when Android asks. Data in the APK is separate from the website and from the installed web app; use backup and restore to move it.

## Your data

- Stored atomically in IndexedDB (`my-wallet`, store `wallet`). Legacy `my-wallet:v1` localStorage data is read on first use and preserved as a recovery copy. Nothing about your money leaves the device.
- M-PESA statements are read and imported on the device. The PDF password is used only to open the file and is never saved. Statement text is never sent anywhere.
- The only network request is the optional "Update rates online" / "Use today's rate" button, which sends just your base currency code to ExchangeRate-API's free endpoint.
- Older saved data and backups are upgraded automatically when loaded (schema version 1 to 2).
- Clearing site data in your browser deletes it. **Export a backup from Settings regularly**; the overview reminds you (every 2 weeks by default, adjustable or off in Settings).
- Data is per browser: a phone and a laptop each have their own copy. Use backup/restore to move it.
- Updated tabs stay in sync through atomic transactions and BroadcastChannel. Stale overlapping edits are rejected. Close older app tabs during the upgrade; do not downgrade without exporting a current backup.

## Project layout

```
src/
  lib/            pure logic, no UI
    types.ts      data model (single source of truth)
    calc.ts       balances, totals, time buckets, budgets, goals: pure functions
    fx.ts         exchange rates, conversion, the base-currency ledger
    health.ts     the three health scores and their thresholds
    store.tsx     React hooks and form snapshot handling
    reducer.ts    wallet commands
    validation.ts field and reference validation, legacy migration
    indexedDbRepository.ts atomic durable commits across tabs
    persistence.tsx recovery, loading and save feedback
    dates.ts      local-date helpers (never parses YYYY-MM-DD as UTC)
    money.ts      formatting and parsing of amounts
    seed.ts       deterministic sample data
    mpesa/        M-PESA statement PDF parser: text positions -> table -> typed, checked lines
  components/     shared UI: modal, forms, charts, transaction editor, layout
  pages/          one file per screen
  styles.css      design tokens (light and dark) and all styling
```

## Design decisions

- **Money is stored as integer minor units** (amount x 100). Sums are exact; formatting happens only at the edge.
- **Every amount lives in its account's currency.** Reports convert to the base currency through a "ledger" view; the type checker refuses raw transactions in any function that adds money up, so a forgotten conversion is a compile error.
- **Foreign transactions keep the rate of their day.** Updating a rate never rewrites past months. Balances and net worth use today's rate, which is what they are worth now.
- **Exchanges record both sides.** A transfer between currencies stores the amount sent and the amount received, so the real rate and any fees are kept.
- **Health gauges are deliberately simple and explainable.** Each shows how it is measured; thresholds are rules of thumb kept in one file (`src/lib/health.ts`) to tune.
- **Dates are local calendar strings** (`YYYY-MM-DD`). This avoids the classic off-by-one-day bug from UTC parsing.
- **Balances are derived, never stored.** An account's balance is its opening balance plus its transactions, so it cannot drift out of sync. "Correcting" a balance adjusts the opening balance and leaves history intact.
- **One reducer, plain React context.** The whole state is small enough that a state library would add weight without benefit.
- **Charts** use Recharts with a colour-blind-checked palette in a fixed order; income is always series 1 and spending series 2. Each chart has a hidden data table for screen readers.

## Known limitations and next steps

- M-PESA statement import: Settings → M-PESA statement reads a statement PDF (asking for its password if it has one), checks it, and imports it into an M-PESA account in one step that can be undone. M-Shwari, unit-trust and agent cash lines become transfers with their own accounts, Fuliza is a loan account whose charges show as spending, categories are set once per payee, and importing the same statement again adds nothing. Bank CSV import is not built yet. The same page shows insights: month by month in and out (savings and Fuliza kept apart), what fees were for, Fuliza spells and what they cost, regular bills with their next date, frequent habits, the balance around payday, and when in the week and day money goes. `npm run sample:statement` makes a synthetic statement to try it with (password 1234). The M-PESA PDF parser behind it is built and tested (`src/lib/mpesa/`): it opens password-protected statements, follows the table across pages, puts same-second lines back in the order the balance was computed, checks every line's balance and the statement's own totals, and names each line's kind and counterparty. A bank CSV importer with column mapping comes later.
- No cloud sync. Browser wallets remain device-local.
- Recurring items are confirmed manually rather than posted automatically, by design, so nothing appears in your history that you did not see.
- Backups are validated field by field and checked for duplicate IDs, broken references, invalid dates, unsafe amounts and rates before replacing data. Corrupt stored data opens recovery rather than resetting the wallet.
- The JS bundle is about 220 KB gzipped, mostly the charting library. Fine for a personal app; route-level code splitting would trim it if needed.

## Verification

```bash
npm test                         # domain, validation and persistence regression tests
npx playwright install chromium webkit
npm run test:e2e                  # desktop Chromium and phone-size WebKit workflows
npm run build                    # strict type check and production build
```

To check the M-PESA parser against one of your own statements, put the PDF in `private/` (git-ignored) and run `npm run check:statement`. It asks for the password without showing it and prints only counts and checks, never names, numbers or amounts.

Tests use synthetic wallets, synthetic statements and isolated browser contexts. See [verification results](docs/TEST_REPORT.md). GitHub Actions runs the build and both test suites on every push.
