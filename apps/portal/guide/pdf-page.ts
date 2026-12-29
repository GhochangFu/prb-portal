// The first page of the application PDF as a picture (R1-144): pdf.js draws it in the browser. The
// files of pdf.js come from the package; the page asks for them at an address that does not exist.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type { BrowserContext } from '@playwright/test';

const HOST = 'http://pdf.invalid';
const FILES = ['pdf.min.mjs', 'pdf.worker.min.mjs'];

export interface PdfPage {
  png: Buffer;
  /** The text of all pages: the guard reads it. */
  text: string;
}

interface Item {
  str?: string;
  hasEOL?: boolean;
}
interface PdfDocument {
  numPages: number;
  getPage(page: number): Promise<{
    getViewport(options: { scale: number }): { width: number; height: number };
    render(options: object): { promise: Promise<void> };
    getTextContent(): Promise<{ items: Item[] }>;
  }>;
}
interface PdfJs {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(options: { data: Uint8Array }): { promise: Promise<PdfDocument> };
}

/** Page 1 of the PDF at each width in pixels. */
export async function drawPdf(
  context: BrowserContext,
  pdf: Buffer,
  widths: readonly number[],
): Promise<PdfPage[]> {
  const find = createRequire(import.meta.url);
  const page = await context.newPage();
  try {
    await page.route(`${HOST}/**`, async (route) => {
      const name = new URL(route.request().url()).pathname.slice(1);
      if (name === '') {
        await route.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><title>PDF</title>',
        });
      } else if (FILES.includes(name)) {
        const body = await readFile(find.resolve(`pdfjs-dist/build/${name}`));
        await route.fulfill({ contentType: 'text/javascript', body });
      } else {
        await route.abort();
      }
    });
    await page.goto(`${HOST}/`);
    const pages: PdfPage[] = [];
    for (const width of widths) {
      const made = await page.evaluate(
        async ([host, data, size]) => {
          const pdfjs = (await import(`${host}/pdf.min.mjs`)) as unknown as PdfJs;
          pdfjs.GlobalWorkerOptions.workerSrc = `${host}/pdf.worker.min.mjs`;
          const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
          const file = await pdfjs.getDocument({ data: bytes }).promise;
          const first = await file.getPage(1);
          const viewport = first.getViewport({
            scale: size / first.getViewport({ scale: 1 }).width,
          });
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          await first.render({ canvas, viewport }).promise;
          const lines: string[] = [];
          for (let index = 1; index <= file.numPages; index += 1) {
            const { items } = await (await file.getPage(index)).getTextContent();
            lines.push(items.map((item) => (item.str ?? '') + (item.hasEOL ? '\n' : ' ')).join(''));
          }
          return { url: canvas.toDataURL('image/png'), text: lines.join('\n') };
        },
        [HOST, pdf.toString('base64'), width] as [string, string, number],
      );
      pages.push({
        png: Buffer.from(made.url.slice(made.url.indexOf(',') + 1), 'base64'),
        text: made.text,
      });
    }
    return pages;
  } finally {
    await page.close();
  }
}
