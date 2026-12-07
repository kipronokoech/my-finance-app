// @vitest-environment node
import PDFDocument from 'pdfkit';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { parseStatement, PdfReadError } from '../../src/lib/mpesa';
import { ledger, statementItems, type Entry } from './fixtures';

const PASSWORD = 'TEST1234';

/** Draws a synthetic statement into a real PDF, password-protected unless pdfVersion is omitted. */
function statementPdf(entries: Entry[], pdfVersion?: PDFKit.PDFDocumentOptions['pdfVersion']): Promise<Uint8Array> {
  const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: true, ...(pdfVersion && { pdfVersion, userPassword: PASSWORD }) });
  doc.font('Helvetica').fontSize(6.5);
  const items = statementItems({ rows: ledger(250, entries), rowsPerPage: 20, measure: (s) => doc.widthOfString(s) });
  let page = 1;
  for (const it of items.sort((a, b) => a.page - b.page)) {
    while (page < it.page) {
      doc.addPage();
      page++;
    }
    doc.text(it.str, it.x, it.y, { lineBreak: false });
  }
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  return new Promise((done) => {
    doc.on('end', () => done(new Uint8Array(Buffer.concat(chunks))));
    doc.end();
  });
}

const entries: Entry[] = Array.from({ length: 45 }, (_, i) => ({
  time: `2026-11-${String(1 + Math.floor(i / 2)).padStart(2, '0')} ${String(8 + (i % 2) * 9).padStart(2, '0')}:15:00`,
  amount: i % 3 ? -(25 + i) : 400,
  details: i % 3 ? 'Pay Bill Online to 4567890 - SAMPLE WATER AND SEWERAGE COMPANY Acc. 998877' : 'Funds received from - 0722***111 MARY SAMPLE',
}));

describe('reading a statement PDF', () => {
  it.each([
    ['RC4 128-bit', '1.4'],
    ['AES 128-bit', '1.6'],
    ['AES 256-bit', '1.7ext3'],
  ] as const)('opens a %s protected statement with its password', async (_, version) => {
    const s = await parseStatement(await statementPdf(entries, version), PASSWORD, pdfjs);
    expect(s.problems).toEqual([]);
    expect(s.transactions).toHaveLength(45);
    expect(new Set(s.transactions.map((t) => t.page)).size).toBe(3);
    expect(s.reconciliation).toMatchObject({ breaks: [], matchesSummary: true });
    expect(s.transactions.at(-1)).toMatchObject({ kind: 'receive', paidIn: 40000, balance: 65000 });
    expect(s.transactions[0].details).toBe('Pay Bill Online to 4567890 - SAMPLE WATER AND SEWERAGE COMPANY Acc. 998877');
  });

  it('asks for a password, and rejects a wrong one', async () => {
    const pdf = await statementPdf(entries.slice(0, 3), '1.7ext3');
    await expect(parseStatement(pdf, '', pdfjs)).rejects.toMatchObject({ name: 'PdfReadError', reason: 'needs-password' });
    await expect(parseStatement(pdf, 'nope', pdfjs)).rejects.toMatchObject({ reason: 'wrong-password' });
  });

  it('reads an unprotected statement without a password', async () => {
    const s = await parseStatement(await statementPdf(entries.slice(0, 3)), '', pdfjs);
    expect(s.transactions).toHaveLength(3);
  });

  it('refuses a file that is not a PDF', async () => {
    const err = await parseStatement(new TextEncoder().encode('not a pdf'), '', pdfjs).catch((e) => e);
    expect(err).toBeInstanceOf(PdfReadError);
    expect(err.reason).toBe('not-a-pdf');
  });
});
