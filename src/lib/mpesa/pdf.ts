/**
 * Reads the text of a (possibly password-protected) PDF with PDF.js, keeping
 * each piece's page and position so tables can be rebuilt from coordinates.
 * Everything runs on the device; the password is only passed to PDF.js.
 */

/** A piece of text on a page. x and y are in PDF points from the top-left corner. */
export interface TextItem {
  page: number;
  x: number;
  y: number;
  width: number;
  str: string;
}

export type PdfErrorReason = 'needs-password' | 'wrong-password' | 'not-a-pdf';

export class PdfReadError extends Error {
  readonly reason: PdfErrorReason;
  constructor(reason: PdfErrorReason) {
    super(
      reason === 'needs-password'
        ? 'This statement is password-protected.'
        : reason === 'wrong-password'
          ? 'That password did not open the statement.'
          : 'This file could not be read as a PDF.',
    );
    this.name = 'PdfReadError';
    this.reason = reason;
  }
}

/** The part of the PDF.js module this file uses, so Node tests can pass the legacy build. */
export type PdfJs = Pick<typeof import('pdfjs-dist'), 'getDocument'>;

/** PDF.js for the browser, loaded on first use so it stays out of the main bundle. */
async function browserPdfJs(): Promise<PdfJs> {
  const [lib, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  lib.GlobalWorkerOptions.workerSrc = worker.default;
  return lib;
}

const round = (n: number) => Math.round(n * 10) / 10;

export async function readPdfText(data: Uint8Array, password = '', pdfjs?: PdfJs): Promise<TextItem[]> {
  const lib = pdfjs ?? (await browserPdfJs());
  // PDF.js takes ownership of the buffer, so give it a copy.
  const task = lib.getDocument({ data: data.slice(), password, verbosity: 0 });
  try {
    let doc;
    try {
      doc = await task.promise;
    } catch (e) {
      const err = e as { name?: string; code?: number };
      if (err?.name === 'PasswordException') throw new PdfReadError(err.code === 2 || password ? 'wrong-password' : 'needs-password');
      throw new PdfReadError('not-a-pdf');
    }
    const items: TextItem[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const height = page.getViewport({ scale: 1 }).height;
      const content = await page.getTextContent();
      for (const it of content.items) {
        if (!('str' in it) || !it.str.trim()) continue;
        items.push({ page: p, x: round(it.transform[4]), y: round(height - it.transform[5]), width: round(it.width), str: it.str });
      }
    }
    return items;
  } finally {
    await task.destroy();
  }
}
