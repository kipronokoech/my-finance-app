import { describe, expect, it } from 'vitest';
import { cashFlowRhythm, feeSummary, fulizaSummary, monthlyFlows, parseStatementText, recurringPayments, type MpesaTx } from '../../src/lib/mpesa';
import { ledger, receipt, statementItems, type Entry } from './fixtures';

const lines = (opening: number, entries: Entry[], period = '01 Sep 2026 - 30 Nov 2026'): MpesaTx[] => {
  const s = parseStatementText(statementItems({ rows: ledger(opening, entries), period }));
  expect(s.problems).toEqual([]);
  expect(s.reconciliation.breaks).toEqual([]);
  return s.transactions;
};
const pad = (n: number) => String(n).padStart(2, '0');
const at = (month: number, day: number, h = 9, m = 0) => `2026-${pad(month)}-${pad(day)} ${pad(h)}:${pad(m)}:00`;

const SALARY = 'Business Payment from 222111 - EXAMPLE EMPLOYER LTD via API. Transaction ID is AB12345678.';
const RENT = 'Pay Bill Online to 555555 - SAMPLE HOMES Acc. FLAT 4';
const JOHN = 'Customer Transfer to - 0712***678 JOHN EXAMPLE';
const SHOP = 'Merchant Payment Online to 5123456 - CORNER SHOP LTD';

/** Pay on the 1st, rent on the 2nd, money to family on the 20th that leaves KES 300; one Fuliza top-up before November's pay. */
function threeMonths(): Entry[] {
  const out: Entry[] = [];
  for (const m of [9, 10, 11]) {
    out.push({ time: at(m, 1, 8), amount: 10000, details: SALARY });
    if (m === 11) out.push({ time: at(m, 1, 8), amount: -202, details: 'OD Loan Repayment to 232323 - M-PESA Overdraw' });
    out.push({ time: at(m, 2, 12), amount: -5000, details: RENT });
    out.push({ time: at(m, 20, 19), amount: m === 9 ? -4700 : -5000, details: JOHN });
    if (m === 10) {
      out.push({ time: at(m, 28, 14), amount: 200, details: 'OverDraft of Credit Party' });
      out.push({ time: at(m, 28, 14), amount: -200, details: 'Merchant Payment Fuliza M-Pesa Online to 5123456 - CORNER SHOP LTD' });
    }
  }
  return out;
}

describe('month by month', () => {
  it('splits money in and out from savings and Fuliza, and marks partial months', () => {
    const r1 = receipt();
    const txs = lines(1000, [
      { time: at(10, 15), amount: 5000, details: SALARY },
      { time: at(10, 16), amount: -1500, details: JOHN, receipt: r1 },
      { time: at(10, 16), amount: -13, details: 'Customer Transfer of Funds Charge', receipt: r1 },
      { time: at(10, 20), amount: -2000, details: 'M-Shwari Deposit' },
      { time: at(10, 25), amount: 500, details: 'M-Shwari Withdraw' },
      { time: at(10, 30), amount: 300, details: 'OverDraft of Credit Party' },
      { time: at(10, 30), amount: -3287, details: SHOP },
      { time: at(12, 2), amount: 1000, details: 'Funds received from - 0722***111 MARY SAMPLE' },
      { time: at(12, 3), amount: -303, details: 'OD Loan Repayment to 232323 - M-PESA Overdraw' },
    ], '10 Oct 2026 - 05 Dec 2026');
    const [oct, nov, dec] = monthlyFlows(txs, { from: '2026-10-10', to: '2026-12-05' });
    expect(oct).toEqual({
      month: '2026-10', moneyIn: 500000, moneyOut: 150000 + 1300 + 328700, net: 500000 - 480000, saved: 150000, fees: 1300,
      fulizaDrawn: 30000, fulizaRepaid: 0, endBalance: 0, lines: 7, partial: true,
    });
    expect(nov).toMatchObject({ month: '2026-11', lines: 0, moneyIn: 0, endBalance: 0, partial: false });
    expect(dec).toMatchObject({ moneyIn: 100000, moneyOut: 0, fulizaRepaid: 30300, endBalance: 69700, partial: true });
  });

  it('carries the opening balance into months before the first line', () => {
    const txs = lines(800, [{ time: at(11, 3), amount: -100, details: 'Airtime Purchase' }]);
    expect(monthlyFlows(txs, { from: '2026-10-01', to: '2026-11-30' }).map((m) => m.endBalance)).toEqual([80000, 70000]);
  });

  it('is empty without lines', () => expect(monthlyFlows([])).toEqual([]));
});

describe('fees', () => {
  it('finds what each fee was for through the shared receipt', () => {
    const [a, b, c] = [receipt(), receipt(), receipt()];
    const txs = lines(20000, [
      { time: at(11, 2), amount: -1000, details: JOHN, receipt: a },
      { time: at(11, 2), amount: -13, details: 'Customer Transfer of Funds Charge', receipt: a },
      { time: at(11, 3), amount: -500, details: JOHN, receipt: b },
      { time: at(11, 3), amount: -7, details: 'Customer Transfer of Funds Charge', receipt: b },
      { time: at(11, 4), amount: -3000, details: 'Customer Withdrawal At Agent Till 654321 - SAMPLE AGENCIES', receipt: c },
      { time: at(11, 4), amount: -53, details: 'Withdrawal Charge', receipt: c },
      { time: at(11, 5), amount: -427, details: SHOP },
      { time: at(11, 6), amount: -23, details: 'Pay Bill Charge' },
    ]);
    const f = feeSummary(txs);
    expect(f.total).toBe(9600);
    expect(f.count).toBe(4);
    expect(f.byKind).toEqual([
      { kind: 'withdrawal', fees: 5300, count: 1, of: 1 },
      { kind: 'other', fees: 2300, count: 1, of: 0 },
      { kind: 'send', fees: 2000, count: 2, of: 2 },
    ]);
    expect(f.shareOfSpending).toBeCloseTo(96 / 5023);
  });
});

describe('Fuliza', () => {
  it('follows spells from first draw to full repayment', () => {
    const txs = lines(0, [
      { time: at(11, 1, 8), amount: 1000, details: 'Funds received from - 0722***111 MARY SAMPLE' },
      { time: at(11, 1, 8), amount: -150, details: 'OD Loan Repayment to 232323 - M-PESA Overdraw' }, // owed from before
      { time: at(11, 5), amount: 400, details: 'OverDraft of Credit Party' },
      { time: at(11, 5), amount: -1250, details: SHOP },
      { time: at(11, 6), amount: 100, details: 'OverDraft of Credit Party' },
      { time: at(11, 6), amount: -100, details: 'Airtime Purchase' },
      { time: at(11, 9), amount: 300, details: 'Funds received from - 0722***111 MARY SAMPLE' },
      { time: at(11, 9), amount: -300, details: 'OD Loan Repayment to 232323 - M-PESA Overdraw' },
      { time: at(11, 12), amount: 600, details: 'Funds received from - 0722***111 MARY SAMPLE' },
      { time: at(11, 12), amount: -210, details: 'OD Loan Repayment to 232323 - M-PESA Overdraw' }, // 510 repaid for 500 drawn
      { time: at(11, 25), amount: 50, details: 'OverDraft of Credit Party' },
      { time: at(11, 25), amount: -440, details: SHOP },
    ]);
    const f = fulizaSummary(txs);
    expect(f.spells).toEqual([
      { start: '2026-11-05', end: '2026-11-12', drawn: 50000, repaid: 51000, draws: 2 },
      { start: '2026-11-25', drawn: 5000, repaid: 0, draws: 1 },
    ]);
    expect(f).toMatchObject({ drawn: 55000, repaid: 66000, draws: 3, owedAtStart: 15000, owedAtEnd: 5000, cost: 1000, costPer100: 2, daysToRepay: 7 });
    expect(f.daysOwing).toBe(8 + 1);
  });

  it('has no cost figure when nothing was repaid', () => {
    expect(fulizaSummary([])).toMatchObject({ spells: [], costPer100: null, daysOwing: 0, daysToRepay: 0 });
  });
});

describe('recurring payments', () => {
  it('finds monthly bills and frequent habits, and skips one-offs', () => {
    const entries = threeMonths();
    for (const m of [9, 10, 11]) for (const d of [5, 12, 19, 26]) entries.push({ time: at(m, d, 7), amount: -(40 + d), details: SHOP });
    entries.push({ time: at(9, 9), amount: -50, details: 'Merchant Payment to 7777777 - ONE OFF SHOP' });
    entries.push({ time: at(10, 9), amount: -50, details: 'Merchant Payment to 7777777 - ONE OFF SHOP' });
    entries.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
    const r = recurringPayments(lines(3000, entries), { from: '2026-09-01', to: '2026-11-30' });
    expect(r.map((x) => [x.name, x.type, x.months, x.outOf, x.timesPerMonth, x.perMonth])).toEqual([
      ['SAMPLE HOMES', 'bill', 3, 3, 1, 500000],
      ['JOHN EXAMPLE', 'bill', 3, 3, 1, 500000],
      ['CORNER SHOP LTD', 'habit', 3, 3, 4, 22200],
    ]);
    expect(r[0]).toMatchObject({ kind: 'paybill', number: '555555', usualDay: 2, last: '2026-11-02', next: '2026-12-02' });
    expect(r[2].next).toBeUndefined();
  });

  it('keeps the next date inside short months', () => {
    const entries = [10, 11, 12].map((m) => ({ time: at(m, m === 11 ? 30 : 31), amount: -100, details: RENT }));
    const [rent] = recurringPayments(lines(1000, entries, '01 Oct 2026 - 31 Dec 2026'));
    expect(rent).toMatchObject({ usualDay: 31, next: '2027-01-31' });
  });
});

describe('cash-flow rhythm', () => {
  const r = cashFlowRhythm(lines(0, threeMonths()));

  it('finds payday and how the balance runs down before it', () => {
    expect(r.income).toEqual({ key: 'business:222111', name: 'EXAMPLE EMPLOYER LTD', usualDay: 1, amount: 1000000 });
    expect(r.paydays).toEqual(['2026-09-01', '2026-10-01', '2026-11-01']);
    expect(r.cycles).toEqual([
      { payday: '2026-09-01', until: '2026-10-01', lowFrom: '2026-09-20', daysLow: 11 },
      { payday: '2026-10-01', until: '2026-11-01', lowFrom: '2026-10-20', daysLow: 12 },
    ]);
    expect(r.daysToLow).toBe(19);
    expect(r.fulizaBeforePayday).toEqual({ draws: 1, of: 1 });
  });

  it('gives a balance for every day and the lowest point', () => {
    expect(r.daily).toHaveLength(30 + 31 + 20);
    expect(r.daily.find((d) => d.date === '2026-10-10')?.balance).toBe(530000); // no lines that day
    expect(r.lowest).toEqual({ date: '2026-11-20', balance: 9800 });
    expect(r.daysBelow).toBe(11 + 12 + 1);
  });

  it('splits money out by weekday and time of day', () => {
    expect(r.byTime.map((b) => b.count)).toEqual([0, 0, 4, 3]);
    expect(r.byWeekday.reduce((s, d) => s + d.moneyOut, 0)).toBe(5000 * 3 * 100 + (4700 + 5000 + 5000) * 100 + 20000);
    expect(r.byWeekday[2]).toEqual({ moneyOut: 520000, count: 2 }); // Wednesdays: rent on 2 Sep, the shop on 28 Oct
  });

  it('copes with no lines and no regular income', () => {
    expect(cashFlowRhythm([])).toMatchObject({ daily: [], paydays: [], cycles: [], daysBelow: 0 });
    expect(cashFlowRhythm(lines(500, [{ time: at(11, 3), amount: -100, details: 'Airtime Purchase' }])).income).toBeUndefined();
  });
});
