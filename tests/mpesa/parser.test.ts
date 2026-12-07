import { describe, expect, it } from 'vitest';
import { classify, counterparty, lineKey, mergeStatements, parseStatementText, payeeKey, summarise, type MpesaTx } from '../../src/lib/mpesa';
import { readLayout } from '../../src/lib/mpesa/layout';
import { maskText } from '../../src/lib/mpesa/mask';
import { parseStatementAmount, parseStatementDate } from '../../src/lib/mpesa/parse';
import { fmt, ledger, receipt, statementItems, type Entry, type Row } from './fixtures';

const parse = (rows: Row[], extra: Partial<Parameters<typeof statementItems>[0]> = {}) => parseStatementText(statementItems({ rows, ...extra }));
const at = (day: number, hh = 9, mm = 0, ss = 0) =>
  `2026-11-${String(day).padStart(2, '0')} ${[hh, mm, ss].map((n) => String(n).padStart(2, '0')).join(':')}`;

/** A month of everyday use, oldest first. */
function month(): Entry[] {
  const r = receipt();
  return [
    { time: at(1, 8), amount: 50000, details: 'Business Payment from 222111 - EXAMPLE BANK PLC via API. Transaction ID is 12345678_AB12345CDEF.' },
    { time: at(2, 12, 30), amount: -1500, details: 'Customer Transfer to - 0712***678 JOHN EXAMPLE', receipt: r },
    { time: at(2, 12, 30), amount: -23, details: 'Customer Transfer of Funds Charge', receipt: r },
    { time: at(3, 18, 5), amount: -2500, details: 'Pay Bill Online to 888880 - KENYA POWER PREPAID Acc. 37190000001' },
    { time: at(4, 7, 45), amount: -340, details: 'Merchant Payment Online to 5123456 - CORNER SHOP LTD' },
    { time: at(5, 13), amount: -100, details: 'Airtime Purchase' },
    { time: at(6, 10), amount: 2000, details: 'Funds received from - 0722***111 MARY SAMPLE' },
    { time: at(7, 19), amount: -5000, details: 'Customer Withdrawal At Agent Till 654321 - SAMPLE AGENCIES SHOP 4' },
    { time: at(7, 19), amount: -67, details: 'Withdrawal Charge' },
    { time: at(8, 9), amount: -1000, details: 'M-Shwari Deposit' },
    { time: at(9, 9), amount: 400, details: 'M-Shwari Withdraw' },
    { time: at(10, 6), amount: -200, details: 'Unit Trust Purchase To 1234567 - SAMPLE MONEY MARKET FUND by SAMPLE HOLDER' },
    { time: at(11, 20), amount: -250, details: 'Customer Payment to Small Business to - 0733***222 MAMA MBOGA' },
  ];
}

describe('amounts and dates', () => {
  it.each([
    ['1,234.50', 123450],
    ['-99.00', -9900],
    ['0.05', 5],
    ['1,234,567.89', 123456789],
    ['', 0],
    ['1,23.00', null],
    ['12.5', null],
    ['abc', null],
  ])('reads %s', (s, expected) => expect(parseStatementAmount(s)).toBe(expected));

  it.each([
    ['07 Jun 2026', '2026-06-07'],
    ['7 Dec 2026', '2026-12-07'],
    ['01 September 2026', '2026-09-01'],
    ['31 Foo 2026', null],
  ])('reads the date %s', (s, expected) => expect(parseStatementDate(s)).toBe(expected));
});

describe('one-page statement', () => {
  const s = parse(ledger(1000, month()));

  it('reads every row with exact amounts, newest first', () => {
    expect(s.problems).toEqual([]);
    expect(s.transactions).toHaveLength(13);
    const newest = s.transactions[0];
    expect(newest).toMatchObject({ date: '2026-11-11', time: '20:00:00', status: 'Completed', paidIn: 0, withdrawn: 25000, kind: 'pochi' });
    const salary = s.transactions[12];
    expect(salary).toMatchObject({ paidIn: 5000000, withdrawn: 0, balance: 5100000, kind: 'business-in' });
    expect(salary.details).toBe('Business Payment from 222111 - EXAMPLE BANK PLC via API. Transaction ID is 12345678_AB12345CDEF.');
  });

  it('reads the period and SUMMARY, and they agree with the rows', () => {
    expect(s.period).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(s.total).toEqual({ label: 'TOTAL', paidIn: 5240000, paidOut: 1098000 });
    expect(s.reconciliation).toMatchObject({ breaks: [], outOfOrder: 0, notCompleted: 0, matchesSummary: true });
  });

  it('never reads the customer block', () => {
    const json = JSON.stringify(s);
    for (const pii of ['JANE TESTER', '0700000001', 'jane.tester@example.com']) expect(json).not.toContain(pii);
  });

  it('keeps a charge apart from the transfer that shares its receipt', () => {
    const shared = s.transactions.find((t) => t.details === 'Customer Transfer of Funds Charge')!.receipt;
    const [charge, transfer] = s.transactions.filter((t) => t.receipt === shared);
    expect(charge.kind).toBe('charge');
    expect(transfer.kind).toBe('send');
    expect(lineKey(charge)).not.toBe(lineKey(transfer));
  });
});

describe('layout', () => {
  it('follows the table across pages, skipping repeated headers and footers', () => {
    const entries = Array.from({ length: 60 }, (_, i): Entry => ({
      time: at(1 + Math.floor(i / 3), 8 + (i % 3)),
      amount: i % 4 ? -(10 + i) : 500,
      details: i % 2 ? 'Merchant Payment Online to 5123456 - CORNER SHOP LTD NAIROBI BRANCH' : 'Funds received from - 0722***111 MARY SAMPLE',
    }));
    const items = statementItems({ rows: ledger(0, entries), rowsPerPage: 18 });
    expect(new Set(items.map((i) => i.page)).size).toBeGreaterThanOrEqual(4);
    const s = parseStatementText(items);
    expect(s.problems).toEqual([]);
    expect(s.transactions).toHaveLength(60);
    expect(s.reconciliation.breaks).toEqual([]);
    expect(s.reconciliation.matchesSummary).toBe(true);
    expect(s.transactions.every((t) => !/Disclaimer|Receipt No|Page \d/.test(t.details))).toBe(true);
  });

  it('joins wrapped details, pieces printed side by side, and words broken at a hyphen', () => {
    const rows = ledger(5000, [
      { time: at(3), amount: -100, details: ['Pay Bill Online to 4567890 -', 'SAMPLE WATER AND SEWERAGE', 'COMPANY Acc. 998877'] },
      { time: at(4), amount: -50, details: ['Merchant Payment to 7654321 -', 'TOTAL | SERVICE STATION'] },
      { time: at(5), amount: -10, details: ['Unit Trust Purchase To 1234567 -', 'SAMPLE FUND by JANE TESTER-', 'SMITH'] },
    ]);
    const [unit, fuel, water] = parse(rows).transactions;
    expect(water.details).toBe('Pay Bill Online to 4567890 - SAMPLE WATER AND SEWERAGE COMPANY Acc. 998877');
    expect(water.counterparty).toEqual({ number: '4567890', name: 'SAMPLE WATER AND SEWERAGE COMPANY', account: '998877' });
    expect(fuel.details).toBe('Merchant Payment to 7654321 - TOTAL SERVICE STATION');
    expect(unit.details).toBe('Unit Trust Purchase To 1234567 - SAMPLE FUND by JANE TESTER-SMITH');
  });

  it('carries details that run onto the next page back to their row', () => {
    const rows = ledger(5000, [
      { time: at(3), amount: -100, details: 'Airtime Purchase' },
      { time: at(4), amount: -200, details: ['Pay Bill Online to 4567890 -', 'SAMPLE WATER COMPANY', 'Acc. 998877'] },
    ]);
    rows[0].breakAfterLine = 2; // newest row printed first; its last line lands on page 2
    const items = statementItems({ rows });
    expect(new Set(items.map((i) => i.page)).size).toBe(2);
    const s = parseStatementText(items);
    expect(s.problems).toEqual([]);
    expect(s.transactions[0].details).toBe('Pay Bill Online to 4567890 - SAMPLE WATER COMPANY Acc. 998877');
  });

  it('reports a line it does not understand instead of failing', () => {
    const items = statementItems({ rows: ledger(100, [{ time: at(3), amount: -10, details: 'Airtime Purchase' }]) });
    items.push({ page: 1, x: 300, y: 600, width: 40, str: 'Unexpected' });
    const s = parseStatementText(items);
    expect(s.transactions).toHaveLength(1);
    expect(s.problems).toEqual([{ page: 1, message: 'Line not understood', text: 'Unexpected' }]);
  });

  it('reports a transaction printed outside the table instead of dropping it', () => {
    const items = statementItems({ rows: ledger(100, [{ time: at(3), amount: -10, details: 'Airtime Purchase' }]) });
    items.push({ page: 1, x: 38, y: 800, width: 40, str: 'TK99999999' }, { page: 1, x: 108, y: 800, width: 64, str: at(4) });
    const s = parseStatementText(items);
    expect(s.transactions).toHaveLength(1);
    expect(s.problems.map((p) => p.message)).toEqual(['Transaction outside the table']);
  });

  it('reports an amount it cannot read', () => {
    const rows = ledger(100, [{ time: at(3), amount: -10, details: 'Airtime Purchase' }]);
    rows[0].balance = '9O.00';
    const layout = readLayout(statementItems({ rows }));
    expect(layout.rows[0].balance).toBe('');
    expect(parse(rows).problems.map((p) => p.message)).toEqual(['Row has unexpected cells', 'Amount not understood']);
  });

  it('says so when there is no transaction table', () => {
    const s = parseStatementText([{ page: 1, x: 38, y: 70, width: 100, str: 'Some other document' }]);
    expect(s.transactions).toEqual([]);
    expect(s.problems.map((p) => p.message)).toEqual(['No transaction table found']);
  });
});

describe('balance checks', () => {
  /** A till payment paid with Fuliza: the draw and the payment complete in the same second. */
  const fuliza = (): Row[] =>
    ledger(30, [
      { time: at(10, 14), amount: 470, details: 'OverDraft of Credit Party' },
      { time: at(10, 14), amount: -500, details: 'Merchant Payment Fuliza M-Pesa Online to 5123456 - CORNER SHOP LTD' },
      { time: at(12, 9), amount: 1000, details: 'Funds received from - 0722***111 MARY SAMPLE' },
      { time: at(12, 9), amount: -475.5, details: 'OD Loan Repayment to 232323 - M-PESA Overdraw' },
    ]);

  it('puts same-second rows back in balance order', () => {
    const rows = fuliza();
    [rows[2], rows[3]] = [rows[3], rows[2]]; // printed: payment before the draw that paid for it
    [rows[0], rows[1]] = [rows[1], rows[0]];
    const s = parse(rows);
    expect(s.reordered).toBe(2);
    expect(s.reconciliation.breaks).toEqual([]);
    expect(s.transactions.map((t) => t.kind)).toEqual(['fuliza-repay', 'receive', 'till', 'fuliza-draw']);
    expect(s.transactions.find((t) => t.kind === 'till')!.fuliza).toBe(true);
  });

  it('keeps the printed order when it already follows the balance', () => {
    const s = parse(fuliza());
    expect(s.reordered).toBe(0);
    expect(s.reconciliation.breaks).toEqual([]);
  });

  it('flags a balance that does not follow', () => {
    const rows = ledger(1000, month());
    rows[4].balance = fmt(1);
    const r = parse(rows).reconciliation;
    expect(r.breaks.map((b) => b.index)).toEqual([3, 4]);
    expect(r.breaks[1]).toMatchObject({ actual: 100 });
  });

  it('flags rows that do not add up to the SUMMARY total', () => {
    const s = parse(ledger(1000, month()), { total: ['52,400.00', '10,000.00'] });
    expect(s.reconciliation.matchesSummary).toBe(false);
  });

  it('counts rows that did not complete', () => {
    const rows = ledger(1000, month());
    rows[2].status = 'Failed';
    expect(parse(rows).reconciliation.notCompleted).toBe(1);
  });
});

describe('kinds and counterparties', () => {
  it.each([
    ['Customer Transfer to - 0712***678 JOHN EXAMPLE', 'send', { number: '0712***678', name: 'JOHN EXAMPLE' }],
    ['Customer Transfer Fuliza MPesa to - 254712***678 JOHN EXAMPLE', 'send', { number: '254712***678', name: 'JOHN EXAMPLE' }],
    ['Funds received from - 0722***111 MARY SAMPLE', 'receive', { number: '0722***111', name: 'MARY SAMPLE' }],
    ['Pay Bill Online to 888880 - KENYA POWER PREPAID Acc. 37190000001', 'paybill', { number: '888880', name: 'KENYA POWER PREPAID', account: '37190000001' }],
    ['Pay Bill to 247247 - SAMPLE BANK . Acc. AB12cd', 'paybill', { number: '247247', name: 'SAMPLE BANK', account: 'AB12cd' }],
    ['Merchant Payment to 7654321 - SAMPLE SUPERMARKET', 'till', { number: '7654321', name: 'SAMPLE SUPERMARKET' }],
    ['Customer Payment to Small Business to - 0733***222 MAMA MBOGA', 'pochi', { number: '0733***222', name: 'MAMA MBOGA' }],
    ['Customer Send Money to Micro Business SME Fuliza MPesa to - 0733***222 MAMA MBOGA', 'pochi', { number: '0733***222', name: 'MAMA MBOGA' }],
    ['Customer Withdrawal At Agent Till 654321 - SAMPLE AGENCIES', 'withdrawal', { number: '654321', name: 'SAMPLE AGENCIES' }],
    ['Deposit of Funds at Agent Till 654321 - SAMPLE AGENCIES', 'deposit', { number: '654321', name: 'SAMPLE AGENCIES' }],
    ['Business Payment from 222111 - EXAMPLE BANK PLC via API. Transaction ID is 1_AB.', 'business-in', { number: '222111', name: 'EXAMPLE BANK PLC' }],
    ['Funds received from Business 333444 - SAMPLE SACCO 2', 'business-in', { number: '333444', name: 'SAMPLE SACCO 2' }],
    ['Unit Trust Purchase To 1234567 - SAMPLE FUND by JANE TESTER', 'investment-buy', { number: '1234567', name: 'SAMPLE FUND' }],
    ['Unit Trust Withdraw From 1234567 - SAMPLE FUND by JANE TESTER', 'investment-sell', { number: '1234567', name: 'SAMPLE FUND' }],
    ['OverDraft of Credit Party', 'fuliza-draw', undefined],
    ['OD Loan Repayment to 232323 - M-PESA Overdraw', 'fuliza-repay', { number: '232323', name: 'M-PESA Overdraw' }],
    ['Customer Transfer of Funds Charge', 'charge', undefined],
    ['Pay Bill Charge', 'charge', undefined],
    ['Pay Merchant Charge', 'charge', undefined],
    ['M-Shwari Deposit', 'mshwari-deposit', undefined],
    ['M-Shwari Withdraw', 'mshwari-withdraw', undefined],
    ['Airtime Purchase', 'airtime', undefined],
    ['Reversal of transaction TK00000001', 'reversal', undefined],
    ['Something new from Safaricom', 'other', undefined],
  ])('%s', (details, kind, party) => {
    expect(classify(details)).toBe(kind);
    expect(counterparty(details)).toEqual(party);
  });

  it('groups payees by business number, and people by name', () => {
    expect(payeeKey('till', { number: '7654321', name: 'A' })).toBe('business:7654321');
    expect(payeeKey('send', { number: '0712***678', name: 'John Example' })).toBe('person:JOHN EXAMPLE');
    expect(payeeKey('airtime', undefined)).toBeUndefined();
  });
});

describe('overlapping statements', () => {
  it('keeps each line once, including charges that share a receipt', () => {
    const rows = ledger(1000, month());
    const older = parse(rows.slice(5)).transactions; // first half of the month
    const newer = parse(rows.slice(0, 9)).transactions; // overlaps by four rows
    const merged = mergeStatements<MpesaTx>([newer, older]);
    expect(merged.duplicates).toBe(4);
    expect(merged.transactions.map(lineKey)).toEqual(parse(rows).transactions.map(lineKey));
  });

  it('keeps two identical-looking lines with different receipts', () => {
    const rows = ledger(100, [
      { time: at(3), amount: -10, details: 'Airtime Purchase' },
      { time: at(3), amount: -10, details: 'Airtime Purchase' },
    ]);
    const s = parse(rows).transactions;
    expect(mergeStatements([s, s]).transactions).toHaveLength(2);
  });
});

describe('summary', () => {
  it('totals money in and out, fees, Fuliza and payees', () => {
    const entries = [
      ...month(),
      { time: at(20, 14), amount: 470, details: 'OverDraft of Credit Party' },
      { time: at(20, 14), amount: -500, details: 'Merchant Payment Fuliza M-Pesa Online to 5123456 - CORNER SHOP LTD' },
      { time: at(21, 9), amount: -475.5, details: 'OD Loan Repayment to 232323 - M-PESA Overdraw' },
    ];
    const s = summarise(parse(ledger(1000, entries)).transactions);
    expect(s.paidIn).toBe(5287000);
    expect(s.withdrawn).toBe(1098000 + 50000 + 47550);
    expect(s.fees).toBe(2300 + 6700);
    expect(s.fuliza).toEqual({ drawn: 47000, repaid: 47550, payments: 1 });
    expect(s.byKind[0]).toMatchObject({ kind: 'business-in', count: 1, paidIn: 5000000 });
    expect(s.byKind.find((k) => k.kind === 'till')).toMatchObject({ count: 2, withdrawn: 84000 });
    expect(s.topPayees.map((p) => [p.name, p.count, p.withdrawn])).toEqual([
      ['SAMPLE AGENCIES SHOP 4', 1, 500000],
      ['KENYA POWER PREPAID', 1, 250000],
      ['JOHN EXAMPLE', 1, 150000],
      ['CORNER SHOP LTD', 2, 84000],
      ['MAMA MBOGA', 1, 25000],
    ]);
  });

  it('limits the payee list and copes with no lines', () => {
    expect(summarise([])).toMatchObject({ paidIn: 0, withdrawn: 0, fees: 0, byKind: [], topPayees: [] });
    expect(summarise(parse(ledger(1000, month())).transactions, 2).topPayees).toHaveLength(2);
  });
});

describe('masking for diagnostics', () => {
  it('keeps M-PESA wording and hides names and numbers', () => {
    expect(maskText('Customer Transfer to - 0712***678 JOHN EXAMPLE')).toBe('Customer Transfer to - 9999***999 X X');
    expect(maskText('Pay Bill Online to 888880 - KENYA POWER Acc. AB12')).toBe('Pay Bill Online to 999999 - X X Acc. AA99');
    expect(maskText('Email: jane@example.com')).toBe('Email: x@x');
  });
});
