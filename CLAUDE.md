# My Wallet

A private, local-first personal finance app: React 19 + Vite + TypeScript, state in IndexedDB, shipped as a PWA (GitHub Pages) and an Android APK (Capacitor). Single user, no server. README.md is the user-facing description; docs/ROADMAP.md is the agreed plan.

**The GitHub repository is public.** Never commit personal data: real statements, exports, backups, screenshots with amounts.

## Where things stand (2026-12-07)

- Milestones 1 (PWA) and 3's cheap step (backup reminders) are done; see docs/ROADMAP.md.
- Milestone 2, M-PESA import, step 1 of 5 built on branch `mpesa-parser` (not merged to main yet): the statement parser in `src/lib/mpesa/`. Checked on a real 39-page statement (Jun to Dec 2026, 1,416 lines): every line parsed, the running balance follows on every line, the SUMMARY totals match to the cent, no line moves money against its kind.
- Read-only preview page `#/mpesa` (`src/pages/Statement.tsx`, linked from Settings → Your data → M-PESA statement): pick a PDF, type the password if asked, see checks, totals, fees, Fuliza, totals by kind, top payees and every line with search and kind filter. Nothing is saved; the password is cleared after use. Checked in the dev and production builds (pdf.js and its worker load as separate chunks) with the synthetic sample and the real statement (1,416 lines, all checks green, ~0.3 s), at desktop and 375 px. Not checked: inside the Android APK.
- M-PESA insights (step 4, brought forward onto the preview page): `src/lib/mpesa/insights.ts`, shown by `src/pages/StatementInsights.tsx`. Month by month (in/out without savings and Fuliza, net, saved, fees, Fuliza, end balance, partial months), fees matched to their transaction by receipt, Fuliza spells (days owing, time to repay, cost per 100), regular bills (usual day, next date) and habits, daily balance with payday, days below KES 500, days from payday to low, Fuliza in the week before payday, money out by weekday and time of day. On the real statement (counts only): 7 months, all 317 charges matched, 31 Fuliza spells all repaid, 10 bills and 27 habits, income found (7 paydays). The balance there runs low a day after payday because money is swept into a unit trust, which is why the page says savings are not in the M-PESA balance. Checked in the browser with the synthetic sample only; the real statement was checked through `npm run check:statement`. Charts take an optional `currency` (KES here).
- Next for milestone 2 (agreed plan, build in this order):
  2. Import screen: pick a PDF, type its password (never stored), review lines (proposed type and category, include/exclude, duplicates shown as skipped), commit as one undoable batch into an "M-PESA" account. Fees stay their own expense lines. Fuliza as a loan account: draws and repayments are transfers; its cost is repayments minus draws.
  3. Categories: built-in rules by kind, user rules ("details contain X → category"), a manual choice remembered per payee (`payeeKey`).
  4. ~~M-PESA insights~~ (on the preview page; move onto imported history once step 2 lands, the functions take any `MpesaTx[]`).
  5. CSV export gains a receipt column once transactions carry one.
  Transactions will need a source reference (receipt + `lineKey`) for dedupe against what is already saved: that is a schema change (version 2 → 3, `validation.ts` migration).

## Commands

```bash
npm ci
npm run dev                 # http://localhost:5173
npm test                    # vitest (jsdom), tests/**/*.test.ts
npm run typecheck           # tsc over src/ (tests are not type-checked by this)
npm run build               # tsc + vite build + service worker
npm run test:e2e            # Playwright, desktop Chromium + phone WebKit
npm run check:statement     # parser against a real statement in private/ (see below)
npm run sample:statement    # synthetic password-protected statement -> private/sample-statement.pdf (password 1234)
npm run apk:debug | apk:release
```

Before calling work done: `npm run typecheck && npm test && npm run build`, and `npm run test:e2e` when UI changed.

## M-PESA statement parser (`src/lib/mpesa/`)

Pipeline, pure except the first step:

- `pdf.ts` reads positioned text with PDF.js (`pdfjs-dist`, loaded with `import()` so it stays out of the main bundle; Node and tests pass the legacy build). Handles RC4/AES-128/AES-256 passwords; errors are `PdfReadError` with `needs-password | wrong-password | not-a-pdf`.
- `layout.ts` rebuilds the tables from coordinates: header row on every page, rows start at a 10-character receipt + `yyyy-mm-dd hh:mm:ss`, wrapped details (also onto the next page) joined, footers skipped, amounts assigned by right edge. Reads the SUMMARY table and the period; **never reads the customer block** (name, phone, email).
- `parse.ts` turns cells into `StatementTx` (integer minor units, withdrawn stored positive). Odd rows become `problems`, never exceptions.
- `reconcile.ts`: statements print same-second lines in no reliable order (a charge before its transfer, a Fuliza draw after the payment it covered; 172 groups on the real statement). `orderByBalance` reorders each same-second group so the balance chains; `reconcile` then checks the chain, time order, status and the SUMMARY TOTAL.
- `classify.ts`: kind from Safaricom's wording (send, receive, paybill, till, pochi, withdrawal, deposit, airtime, business-in, M-Shwari, unit trust, Fuliza draw/repay, charge, reversal, other), `fuliza` flag, counterparty (name, number, account), `payeeKey`.
- `dedupe.ts`: `lineKey` = receipt + time + amounts + balance. **Receipt alone is not unique**: a charge and a Fuliza draw share the receipt of their transaction.
- `summary.ts`: `summarise` totals money in/out, fees, Fuliza borrowed/repaid, totals by kind and top payees.
- `insights.ts`: `monthlyFlows`, `feeSummary`, `fulizaSummary`, `recurringPayments`, `cashFlowRhythm`. Money in/out leave out moves between M-PESA, M-Shwari, unit trusts and Fuliza (`moneyIn`/`moneyOut`). Input is newest first as parsed; `chronological` reverses it and keeps same-second order. A bill is paid in ≥3 months and ≥60% of full months, at most twice a month, by a steady amount; anything else regular is a habit. Regular income is the business/person paying in most months with the largest median monthly total.
- `index.ts`: `parseStatement(data, password)` and `parseStatementText(items)`.
- A transaction-like line outside a table (e.g. below a footer) is reported as a problem, never dropped quietly.

Tests in `tests/mpesa/`: `fixtures.ts` lays out synthetic statements at the real statement's measured positions; `pdf.test.ts` (node environment) builds real encrypted PDFs with pdfkit. When Safaricom changes the layout, update the fixture builder from a new `--layout` dump first, then the parser.

## Privacy rules (non-negotiable)

- Real statements live only in `private/` (git-ignored, as is every `*.pdf`). Never copy them elsewhere or into tests.
- The PDF password is typed by the user, used for the parse, and never stored, logged or put in a URL.
- Statement data never leaves the device: no network calls, analytics or external services with it.
- The service worker precaches every built file, so installs also download pdf.js (~1.7 MB) for offline use.
- Diagnostics print counts, kinds and checks only. `mask.ts` (`maskText`) hides names, numbers and amounts in any statement text that must be shown; details can contain the account holder's own name ("… by NAME").
- `npm run check:statement` asks for the password without echo and passes it to `scripts/statement.check.ts` only through the child process's environment. `-- --layout` adds a masked dump of pages 1, 2 and the last.
- Fixtures use made-up names and numbers only.

## Conventions

- 2-space indent, single quotes, semicolons, functional React components.
- Money is integer minor units (`Minor`); dates are local `YYYY-MM-DD` (`ISODate`) strings, never parsed as UTC.
- Pure logic in `src/lib/`, tests in `tests/` (not co-located). One reducer for app state (`reducer.ts`); stored data is validated and migrated in `validation.ts`.
- Commit, tag or push only when the user asks. Branch from `origin/main`.
