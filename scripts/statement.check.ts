/**
 * Real-statement check, run by scripts/check-statement.mjs (never by `npm test`).
 * Prints only counts, kinds, checks and masked text: no names, numbers or amounts.
 */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  balanceBefore, buildTransactions, cashFlowRhythm, feeSummary, fulizaSummary, mergeStatements, monthlyFlows, parseStatementText, payeeKey, planImport, recurringPayments, type MpesaKind,
} from '../src/lib/mpesa';
import { accountBalances } from '../src/lib/calc';
import { emptyState } from '../src/lib/defaults';
import { reducer } from '../src/lib/reducer';
import { normaliseState } from '../src/lib/validation';
import { maskText } from '../src/lib/mpesa/mask';
import { readPdfText, type TextItem } from '../src/lib/mpesa/pdf';

/** Masked details with numbers and unknown words collapsed, to count wording patterns. */
const template = (details: string) =>
  maskText(details).replace(/[9A][9A*,._:]*9[9A*,._:]*/g, '#').replace(/X(?:[ .-]+X)*/g, 'X').replace(/\s+/g, ' ');

function tally<T>(xs: T[]) {
  const m = new Map<T, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
}

function printLayout(items: TextItem[]) {
  const pages = [...new Set(items.map((i) => i.page))];
  const show = new Set([pages[0], pages[1], pages[pages.length - 1]]);
  for (const p of pages) {
    if (!show.has(p)) continue;
    const onPage = items.filter((i) => i.page === p).sort((a, b) => a.y - b.y || a.x - b.x);
    console.log(`\n=== page ${p} of ${pages.length}: ${onPage.length} items ===`);
    let lineY = -1;
    let line: string[] = [];
    const flush = () => line.length && console.log(`y=${lineY.toFixed(1)} ${line.join(' | ')}`);
    for (const it of onPage) {
      if (Math.abs(it.y - lineY) > 2) {
        flush();
        line = [];
        lineY = it.y;
      }
      line.push(`${it.x.toFixed(0)}+${it.width.toFixed(0)} "${maskText(it.str)}"`);
    }
    flush();
  }
}

/** Kinds that only ever move money one way. */
const IN: MpesaKind[] = ['receive', 'deposit', 'business-in', 'mshwari-withdraw', 'investment-sell', 'fuliza-draw'];
const OUT: MpesaKind[] = ['send', 'paybill', 'till', 'pochi', 'withdrawal', 'airtime', 'mshwari-deposit', 'investment-buy', 'fuliza-repay', 'charge'];

it('parses the real statement', async () => {
  const file = process.env.MPESA_FILE;
  if (!file) throw new Error('Run through npm run check:statement');
  const started = performance.now();
  const items = await readPdfText(new Uint8Array(readFileSync(file)), process.env.MPESA_PASSWORD ?? '', pdfjs);
  if (process.env.MPESA_LAYOUT) printLayout(items);
  const s = parseStatementText(items);
  const txs = s.transactions;
  const r = s.reconciliation;
  const months = [...new Set(txs.map((t) => t.date.slice(0, 7)))].sort();

  console.log(`\nPages: ${new Set(items.map((i) => i.page)).size}. Rows: ${txs.length}. Months: ${months[0]} to ${months[months.length - 1]}. Period read: ${!!s.period}. Took ${Math.round(performance.now() - started)} ms.`);
  console.log(`Layout problems: ${s.problems.length}`);
  for (const [k, n] of tally(s.problems.map((p) => `${p.message}: ${maskText(p.text)}`)).slice(0, 20)) console.log(`  ${n} x ${k}`);
  console.log(`Balance: ${r.breaks.length} breaks after reordering ${s.reordered} same-second groups; ${r.outOfOrder} out of time order; ${r.notCompleted} not completed.`);
  console.log(`SUMMARY TOTAL matches the rows: ${r.matchesSummary}.`);

  const wrongWay = txs.filter((t) => (IN.includes(t.kind) && t.withdrawn) || (OUT.includes(t.kind) && t.paidIn));
  console.log(`Kinds (rows, with counterparty, paid with Fuliza); ${wrongWay.length} rows move money the wrong way for their kind:`);
  for (const [kind, n] of tally(txs.map((t) => t.kind))) {
    const of = txs.filter((t) => t.kind === kind);
    console.log(`  ${kind.padEnd(16)} ${String(n).padStart(4)}  ${String(of.filter((t) => t.counterparty?.name).length).padStart(4)}  ${of.filter((t) => t.fuliza).length}`);
  }
  console.log(`Distinct payees: ${new Set(txs.map((t) => payeeKey(t.kind, t.counterparty)).filter(Boolean)).size}`);
  for (const [k, n] of tally(txs.filter((t) => t.kind === 'other').map((t) => template(t.details)))) console.log(`  other: ${n} x ${k}`);

  // Insights: counts, days and ratios only.
  const flows = monthlyFlows(txs, s.period);
  console.log(`Insights. Months: ${flows.length} (${flows.filter((m) => m.partial).length} partial); months with net out: ${flows.filter((m) => m.net < 0).length}.`);
  const fees = feeSummary(txs);
  console.log(`  Fees: ${fees.count} lines, ${fees.byKind.filter((g) => g.kind !== 'other').reduce((n, g) => n + g.count, 0)} linked to their transaction by receipt; share of money out ${(fees.shareOfSpending * 100).toFixed(1)}%; by kind ${fees.byKind.map((g) => `${g.kind} ${g.count}/${g.of}`).join(', ')}`);
  const fz = fulizaSummary(txs);
  console.log(`  Fuliza: ${fz.draws} draws in ${fz.spells.length} spells (${fz.spells.filter((x) => x.end).length} repaid); ${fz.daysOwing} days owing; median ${fz.daysToRepay} days to repay; cost per 100 borrowed ${fz.costPer100?.toFixed(2)}; owed at start ${fz.owedAtStart > 0}, at end ${fz.owedAtEnd > 0}`);
  const rec = recurringPayments(txs, s.period);
  console.log(`  Recurring: ${rec.filter((r) => r.type === 'bill').length} bills (${tally(rec.filter((r) => r.type === 'bill').map((r) => r.kind)).map(([k, n]) => `${k} ${n}`).join(', ')}), ${rec.filter((r) => r.type === 'habit').length} habits (${tally(rec.filter((r) => r.type === 'habit').map((r) => r.kind)).map(([k, n]) => `${k} ${n}`).join(', ')})`);
  const rh = cashFlowRhythm(txs);
  console.log(`  Rhythm: ${rh.daily.length} days; ${rh.daysBelow} below KES 500; regular income found ${!!rh.income}${rh.income ? ` (usual day ${rh.income.usualDay}, ${rh.paydays.length} paydays, ${rh.cycles.length} full cycles)` : ''}; low ${rh.daysToLow} days after payday (median); Fuliza draws in the week before payday ${rh.fulizaBeforePayday.draws}/${rh.fulizaBeforePayday.of}`);
  console.log(`  Payments by time of day: ${rh.byTime.map((b) => `${b.band} ${b.count}`).join(', ')}`);

  // Import dry run into an empty KES wallet: new accounts, built-in category guesses only.
  const plan = planImport(txs, { existingKeys: new Set(), categories: new Set(emptyState().categories.map((c) => c.id)), fulizaOwed: fz.owedAtStart, incomeKey: rh.income?.key });
  let id = 0;
  const places = ['cash', 'mshwari', 'investment', 'fuliza'] as const;
  const wallet = emptyState();
  wallet.settings.baseCurrency = 'KES';
  const accounts = [{ id: 'mpesa', balance: balanceBefore(txs) }, ...places.map((p) => ({ id: p, balance: p === 'fuliza' ? -fz.owedAtStart : 0 }))]
    .map(({ id: aid, balance }) => ({ id: aid, name: aid, type: 'mobile' as const, currency: 'KES', openingBalance: balance, color: 0, archived: false, createdAt: 1 }));
  const built = buildTransactions(plan, { accounts: { mpesa: 'mpesa', cash: 'cash', mshwari: 'mshwari', investment: 'investment', fuliza: 'fuliza' }, category: (l) => l.category, costCategory: 'fees', now: 1, newId: () => `t${++id}` });
  const imported = normaliseState(reducer(wallet, { type: 'import/add', accounts, transactions: built }));
  const balances = accountBalances(imported);
  const again = planImport(txs, { existingKeys: new Set(built.map((t) => t.importKey!)), categories: new Set(), fulizaOwed: 0 });
  console.log(`Import dry run: ${plan.length} lines -> ${built.length} transactions (${built.filter((t) => t.type === 'transfer').length} transfers, ${built.filter((t) => t.importKey!.endsWith('#cost')).length} Fuliza charge lines); ${plan.filter((l) => l.category).length} lines with a guessed category, ${new Set(plan.map((l) => l.group).filter(Boolean)).size} payee groups; M-PESA ends on the statement balance: ${balances.get('mpesa') === txs[0].balance}; Fuliza owed at end matches: ${-(balances.get('fuliza') ?? 0) === fz.owedAtEnd}; importing again adds ${again.filter((l) => !l.duplicate).length}.`);

  const merged = mergeStatements([txs, txs.slice(0, Math.floor(txs.length / 2))]);
  console.log(`Merging with an overlapping copy: ${merged.transactions.length} rows kept, ${merged.duplicates} duplicates dropped.`);

  expect(s.problems).toEqual([]);
  expect(r.breaks).toEqual([]);
  expect(r.matchesSummary).toBe(true);
  expect(merged.transactions.length).toBe(txs.length);
  expect(balances.get('mpesa')).toBe(txs[0].balance);
  expect(again.every((l) => l.duplicate)).toBe(true);
});
