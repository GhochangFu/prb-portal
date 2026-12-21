// The PDF checks of the lines of the drive file (R1-88) with a real Chromium (the group e2e of
// CI, project chromium). The spec needs no service: it prints the HTML of the template
// application_pdf_legacy with the Chromium renderer and reads the PDF on the Node side
// (pdf-read.ts). The text checks drop the watermark items (a grey fill). The helpers are copies of
// legacy-render.spec.ts (R1-76; they are not exported).
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { DraftView } from '@prb/application';
import {
  applicationHtmlOf,
  createChromiumRenderer,
  findTemplate,
  legacyDocumentModelOf,
  type PdfRenderer,
} from '@prb/documents';
import {
  F1,
  F2,
  FT1,
  K1,
  legacyView,
  seedImages,
  type LegacyCandidate,
} from '@prb/documents/test-support';
import {
  isWatermark,
  pdfFonts,
  pdfImages,
  pdfPageItems,
  textLinesOf,
  type PdfRectItem,
  type PdfTextItem,
  type PdfTextLine,
} from './pdf-read';

let renderer: PdfRenderer;

test.beforeAll(() => {
  renderer = createChromiumRenderer({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  });
});

test.afterAll(async () => {
  await renderer.close();
});

function legacyHtmlOf(view: DraftView, language: 'en' | 'bn' = 'en'): string {
  const template = findTemplate('application_pdf', 'application_pdf_legacy');
  if (template === undefined) throw new Error('the legacy template is missing');
  const images = seedImages();
  return applicationHtmlOf({
    template,
    language,
    model: legacyDocumentModelOf(view, { formTitle: FT1, checksumKey: K1 }),
    images: { photo: images.photo.print, signature: images.signature.print },
  });
}

// The PDF of each candidate is made 1 time for the spec.
const made = new Map<LegacyCandidate, Promise<Uint8Array>>();

function pdfOf(candidate: LegacyCandidate): Promise<Uint8Array> {
  let pdf = made.get(candidate);
  if (pdf === undefined) {
    pdf = renderer.render(legacyHtmlOf(legacyView(candidate)));
    made.set(candidate, pdf);
  }
  return pdf;
}

interface Page {
  texts: PdfTextItem[];
  rects: PdfRectItem[];
  images: ReturnType<typeof pdfPageItems>[number]['images'];
  /** The text lines without the watermark, from top to bottom. */
  lines: PdfTextLine[];
}

function pagesOf(pdf: Uint8Array): Page[] {
  return pdfPageItems(pdf).map((page) => ({
    ...page,
    lines: textLinesOf(page.texts, isWatermark),
  }));
}

function linesText(page: Page): string[] {
  return page.lines.map((line) => line.text);
}

/** The golden file of a PDF of main (plan Task 1): JSON text, not PDF. */
interface Golden {
  pageCount: number;
  pages: string[];
  images: { width: number; height: number }[];
  fonts: string[];
}

/** The font names of the PDF without the 6-letter subset prefix, sorted. */
async function fontNamesOf(pdf: Uint8Array): Promise<string[]> {
  return [
    ...new Set((await pdfFonts(pdf)).map((font) => font.name.replace(/^[A-Z]{6}\+/, ''))),
  ].sort();
}

test('TC-R1-88-43 the PDF of a drive with no pdf block is the PDF of main', async () => {
  for (const [candidate, file] of [
    [F1, 'legacy-f1-en.json'],
    [F2, 'legacy-f2-en.json'],
  ] as const) {
    const golden = JSON.parse(
      readFileSync(new URL(`./golden/${file}`, import.meta.url), 'utf8'),
    ) as Golden;
    const pdf = await pdfOf(candidate);
    const pages = pagesOf(pdf);
    expect(pages.length, file).toBe(golden.pageCount);
    expect(
      pages.map((page) => linesText(page).join('\n')),
      file,
    ).toEqual(golden.pages);
    expect(await pdfImages(pdf), file).toEqual(golden.images);
    expect(await fontNamesOf(pdf), file).toEqual(golden.fonts);
  }
});
