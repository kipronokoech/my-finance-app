#!/usr/bin/env node
/**
 * Writes a synthetic, password-protected M-PESA statement for trying the
 * statement preview (and for the browser tests). Everything in it is made up.
 * Password: 1234
 *
 *   npm run sample:statement              writes private/sample-statement.pdf
 *   node scripts/make-sample-statement.mjs out/file.pdf
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import PDFDocument from 'pdfkit';
import { ledger, statementItems } from '../tests/mpesa/fixtures.ts';

const PASSWORD = '1234';
const pad = (n) => String(n).padStart(2, '0');
const at = (month, day, h, m, s = 0) => `2026-${pad(month)}-${pad(day)} ${pad(h)}:${pad(m)}:${pad(s)}`;

let seq = 0;
const receipt = () => `TL${(++seq * 7919).toString(36).toUpperCase().padStart(8, 'X')}`;

const entries = [];
for (const month of [10, 11]) {
  entries.push({ time: at(month, 1, 8, 2), amount: 85000, details: 'Business Payment from 222111 - EXAMPLE BANK PLC via API. Transaction ID is 12345678_AB12345CDEF.' });
  for (let day = 2; day <= 28; day++) {
    const r = receipt();
    entries.push({ time: at(month, day, 7, 40 + (day % 15)), amount: -(120 + (day % 5) * 30), details: 'Merchant Payment Online to 5123456 - CORNER SHOP LTD' });
    if (day % 3 === 0) {
      entries.push({ time: at(month, day, 12, 15), amount: -(500 + day * 10), details: 'Customer Transfer to - 0712***678 JOHN EXAMPLE', receipt: r });
      entries.push({ time: at(month, day, 12, 15), amount: -13, details: 'Customer Transfer of Funds Charge', receipt: r });
    }
    if (day % 7 === 0) entries.push({ time: at(month, day, 18, 30), amount: -250, details: 'Customer Payment to Small Business to - 0733***222 MAMA MBOGA' });
    if (day === 5) {
      const p = receipt();
      entries.push({ time: at(month, day, 9, 0), amount: -2500, details: 'Pay Bill Online to 888880 - KENYA POWER PREPAID Acc. 37190000001', receipt: p });
      entries.push({ time: at(month, day, 9, 0), amount: -23, details: 'Pay Bill Charge', receipt: p });
      entries.push({ time: at(month, day, 9, 5), amount: -3000, details: 'Pay Bill Online to 444174 - SAMPLE WATER COMPANY Acc. 998877' });
    }
    if (day === 10) entries.push({ time: at(month, day, 6, 0), amount: -5000, details: 'Unit Trust Purchase To 1234567 - SAMPLE MONEY MARKET FUND by SAMPLE HOLDER' });
    if (day === 12) entries.push({ time: at(month, day, 20, 0), amount: -100, details: 'Airtime Purchase' });
    if (day === 15) entries.push({ time: at(month, day, 10, 30), amount: 3500, details: 'Funds received from - 0722***111 MARY SAMPLE' });
    if (day === 20) {
      entries.push({ time: at(month, day, 19, 0), amount: -10000, details: 'Customer Withdrawal At Agent Till 654321 - SAMPLE AGENCIES SHOP 4' });
      entries.push({ time: at(month, day, 19, 0), amount: -112, details: 'Withdrawal Charge' });
    }
  }
}
// Oldest first; a stable sort keeps same-second lines (a transfer and its charge) together.
entries.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
// End of November: money runs out, Fuliza covers a payment, the next deposit repays it.
const rows = ledger(1500, entries);
const balance = Number(rows[0].balance.replace(/,/g, ''));
const later = [
  { time: at(11, 30, 13, 0), amount: -balance, details: 'Pay Bill Online to 888880 - KENYA POWER PREPAID Acc. 37190000001' },
  { time: at(11, 30, 14, 20), amount: 900, details: 'OverDraft of Credit Party' },
  { time: at(11, 30, 14, 20), amount: -900, details: 'Merchant Payment Fuliza M-Pesa Online to 5123456 - CORNER SHOP LTD' },
  { time: at(11, 30, 17, 45), amount: 2000, details: 'Funds received from - 0722***111 MARY SAMPLE' },
  { time: at(11, 30, 17, 45), amount: -909.5, details: 'OD Loan Repayment to 232323 - M-PESA Overdraw' },
];
const all = ledger(1500, [...entries, ...later]);
// Statements print same-second lines in no reliable order: print the Fuliza draw above the payment it covered.
const i = all.findIndex((r) => r.lines.join(' ').startsWith('Merchant Payment Fuliza'));
[all[i], all[i + 1]] = [all[i + 1], all[i]];

const doc = new PDFDocument({ size: 'A4', margin: 0, pdfVersion: '1.7ext3', userPassword: PASSWORD });
doc.font('Helvetica').fontSize(6.5);
const items = statementItems({ rows: all, period: '01 Oct 2026 - 30 Nov 2026', rowsPerPage: 34, measure: (s) => doc.widthOfString(s) });
let page = 1;
for (const it of items) {
  while (page < it.page) {
    doc.addPage();
    page++;
  }
  doc.text(it.str, it.x, it.y, { lineBreak: false });
}
const chunks = [];
doc.on('data', (c) => chunks.push(c));
doc.on('end', () => {
  const out = process.argv[2] ?? 'private/sample-statement.pdf';
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.concat(chunks));
  console.log(`Wrote ${out}: ${all.length} lines on ${page} pages. Password: ${PASSWORD}`);
});
doc.end();
