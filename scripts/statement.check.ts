/**
 * Real-statement check, run by scripts/check-statement.mjs (never by `npm test`).
 * Prints only counts, kinds, checks and masked text: no names, numbers or amounts.
 */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { mergeStatements, parseStatementText, payeeKey, type MpesaKind } from '../src/lib/mpesa';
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

  const merged = mergeStatements([txs, txs.slice(0, Math.floor(txs.length / 2))]);
  console.log(`Merging with an overlapping copy: ${merged.transactions.length} rows kept, ${merged.duplicates} duplicates dropped.`);

  expect(s.problems).toEqual([]);
  expect(r.breaks).toEqual([]);
  expect(r.matchesSummary).toBe(true);
  expect(merged.transactions.length).toBe(txs.length);
});
