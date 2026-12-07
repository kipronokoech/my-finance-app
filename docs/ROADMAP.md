# Roadmap

Agreed 25 November 2026. Work top to bottom; each milestone should ship on its own (branch, tests passing, merged to `main`).

State at the time of writing: web app on `main` at `3e1bf92` with multi-currency, templates, health gauges, Insights, IndexedDB storage, validation, 45 unit tests and 15 browser workflows (desktop and phone). The native Android attempt was removed; the JDK and Android SDK are still installed on the Mac.

## 1. Installable phone app (PWA)

**Status (2 December 2026): built and live at https://kipronokoech.github.io/my-finance-app/** (repository made public; Pages deploys from Actions after tests pass). Manifest and PNG icons (`scripts/make-icons.mjs`), offline service worker generated at build (`src/sw-template.js`, plugin in `vite.config.ts`), "new version ready" banner, Install row in Settings, 16 px fields on touch screens, safe-area padding. Browser tests on the production build cover offline load and the update prompt. Deploy workflow `.github/workflows/deploy.yml` runs when the repository variable `DEPLOY_PAGES` is `true` (set). Browser tests retry up to twice on CI only. Still to do: install on a real Android phone.

**Why:** gets the wallet onto the phone with every existing feature, without rebuilding the app in Kotlin (the native attempt stalled for that reason).

- Web app manifest (name, icons in 192/512 px and maskable, theme colours, `display: standalone`).
- Service worker that caches the built app so it opens and works fully offline; show a "new version available, reload" prompt rather than updating silently.
- Host on GitHub Pages from `main` via GitHub Actions (`base: './'` in `vite.config.ts` already allows a sub-path).
- Phone polish: safe-area insets, no zoom on input focus, install hint in Settings.

**Done when:** installed from Chrome on Android, it opens offline from the home-screen icon, a transaction added offline is still there after closing the app, and a new deployment is picked up after the prompt. Browser tests cover offline load.

**Known limit:** each device keeps its own wallet until milestone 3. Revisit native only if a real need appears (for example reading M-PESA SMS automatically).

## 2. Statement import

**Status (7 December 2026): M-PESA parser, import and insights built** on branch `mpesa-parser` (`src/lib/mpesa/`, tests in `tests/mpesa/`). M-PESA import comes first and is a PDF import (Safaricom sends PDFs, often password-protected); PDF.js reads them on the device. On a real 39-page statement every line parsed, the balance followed on every line and the totals matched the statement's SUMMARY. Agreed order for the rest:

1. ~~Parser~~ (done), with a read-only preview page (Settings → M-PESA statement) to try it on real statements.
2. ~~Import screen~~ (done): pick the PDF, type the password (never stored), review, commit as one undoable batch into an "M-PESA" account. M-Shwari, unit trust and agent cash are transfers with their own accounts; Fuliza is a loan account and the part of a repayment above what was borrowed is a "Fuliza charges" expense. Categories per payee in review; importing again adds nothing.
3. Categories: built-in rules by line kind, user rules, a choice remembered per payee.
4. ~~M-PESA insights~~ (done on the preview page): month by month, fees by what they were for, Fuliza spells and cost, regular bills and habits, balance around payday, spending by weekday and time of day.
5. Receipt column in CSV export.

Then the bank CSV importer below.

**Why:** typing every transaction is what makes people give up; this removes most of the daily effort.

- **M-PESA statement:** PDF (password-protected or not). Map each line to expense, income or transfer; treat transaction fees as their own expense line.
- **Bank CSV:** a mapping step (date, description, amount or debit/credit columns, date format), remembered per account.
- **Review screen before anything is saved:** every row shows the proposed category and account, with include/exclude.
- **No double-counting:** skip rows matching an existing transaction (same account, date, amount and reference or similar note); show what was skipped.
- **Auto-categorise** from notes already used ("Supermarket" → Groceries), plus user rules ("contains NAIVAS → Groceries › Supermarket").
- One import is undoable as a single batch.

**Done when:** a real M-PESA statement imports with correct totals (checked against the statement's own totals), importing it twice adds nothing, and unit tests use anonymised fixture files only. Never commit a real statement: it contains names and phone numbers.

## 3. Protect the data

**Status (2 December 2026): cheap step built** (reminder every 1, 2 or 4 weeks or off, "Back up now / Later" on the overview, last-backup date in Settings, export time stored inside the file). The automatic folder backup is not built yet.

**Cheap first step:**
- Remind to export a backup when the last export is older than N days (configurable).
- One-tap export and a visible "last backup" date in Settings.
- Optional automatic backup to a folder the user picks, where the browser supports it.

**Bigger, needs a decision first: sync between phone and laptop.**
- End-to-end encrypted with a passphrase the server never sees.
- Options to compare: a small self-hosted service, or a storage service the user already has.
- Must handle edits on both devices while offline; the per-item conflict checks used between tabs are a starting point.

**Done when (sync):** two devices converge after offline edits on both, a wrong passphrase reveals nothing, and losing the server loses no local data.

## Smaller items, any time

- Confirm the first GitHub Actions run (triggered by the push of `3e1bf92`) passed; fix it if not.
- Credit limit per card, so the overdraft warning can cover cards too.
- Split the bundle (about 230 KB gzipped, mostly charts) so screens load only what they need.
