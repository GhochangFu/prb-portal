// R1-151 point 5: the application PDF of an application with no fee has no fee line and no gap.
// A real Chromium prints the 2 new versions of application_pdf_legacy (no service). Invented
// candidates only.
import { expect, test } from '@playwright/test';
import type { DraftView } from '@prb/application';
import {
  applicationHtmlOf,
  createChromiumRenderer,
  findTemplate,
  legacyDocumentModelOf,
  legacyLinesDocumentModelOf,
  LIBRARY,
  type PdfRenderer,
} from '@prb/documents';
import {
  E1,
  EMAX,
  EMAXB,
  F1,
  F4,
  F4B,
  FT1,
  FT_EFR,
  K1,
  efrDrive,
  efrView,
  legacyView,
  maxDriveEdit,
  seedImages,
  type LegacyCandidate,
} from '@prb/documents/test-support';
import { barcodesOf } from './code39-read';
import {
  isWatermark,
  pdfImages,
  pdfPageItems,
  pdfPages,
  textLinesOf,
  type PdfTextLine,
} from './pdf-read';

type State = 'paid' | 'not_required';
type Edit = Parameters<typeof efrView>[1];
type Page = ReturnType<typeof pdfPageItems>[number];

interface Layout {
  name: string;
  lines: boolean;
  /** The version of main that the new version replaces. */
  old: number;
  candidate: LegacyCandidate;
  edit?: Edit;
}

const FEE_LABELS = ['Application Fees', 'Bank Charge', 'Processing Charge', 'Total Fees paid'];

const NORMAL: readonly Layout[] = [
  { name: 'no pdf block', lines: false, old: 4, candidate: F1 },
  { name: 'pdf block', lines: true, old: 7, candidate: E1 },
];

const ALL_EXAMINATIONS = ['madhyamik', 'higher_secondary', 'graduation', 'post_graduation'];

const LONGEST: readonly Layout[] = [
  { name: 'F4', lines: false, old: 4, candidate: F4 },
  { name: 'F4B', lines: false, old: 4, candidate: F4B },
  ...[EMAX, EMAXB].flatMap((candidate, index) =>
    [
      { count: 25, examinations: ALL_EXAMINATIONS.slice(0, 1) },
      { count: 4, examinations: ALL_EXAMINATIONS },
    ].map(({ count, examinations }) => ({
      name: `${index === 0 ? 'EMAX' : 'EMAXB'}, ${String(count)} lines`,
      lines: true,
      old: 7,
      candidate,
      edit: maxDriveEdit(count, examinations),
    })),
  ),
];

let renderer: PdfRenderer;

test.beforeAll(() => {
  renderer = createChromiumRenderer({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  });
});

test.afterAll(async () => {
  await renderer.close();
});

/** The PDF of the layout. `version`: an old version; absent: the version that the job takes. */
function pdfOf(layout: Layout, paymentState: State, version?: number): Promise<Uint8Array> {
  const candidate: LegacyCandidate = { ...layout.candidate, paymentState };
  const template =
    version === undefined
      ? findTemplate('application_pdf', 'application_pdf_legacy', LIBRARY, { lines: layout.lines })
      : LIBRARY.find((item) => item.code === 'application_pdf_legacy' && item.version === version);
  if (template === undefined) throw new Error('no template');
  const withFee = (view: DraftView): DraftView =>
    paymentState === 'paid' ? { ...view, fee: { onlinePaise: 17_000 } } : view;
  const pdf = efrDrive(layout.edit).facts.pdf;
  if (pdf === undefined) throw new Error('no pdf block');
  const model = layout.lines
    ? legacyLinesDocumentModelOf(withFee(efrView(candidate, layout.edit)), {
        formTitle: FT_EFR,
        checksumKey: K1,
        pdf,
      })
    : legacyDocumentModelOf(withFee(legacyView(candidate)), { formTitle: FT1, checksumKey: K1 });
  const images = seedImages();
  return renderer.render(
    applicationHtmlOf({
      template,
      language: 'en',
      model,
      images: { photo: images.photo.print, signature: images.signature.print },
    }),
  );
}

function linesOf(page: Page): PdfTextLine[] {
  return textLinesOf(page.texts, isWatermark);
}

function twoPagesOf(pdf: Uint8Array): [Page, Page] {
  const pages = pdfPageItems(pdf);
  expect(pages).toHaveLength(2);
  const [one, two] = pages;
  if (one === undefined || two === undefined) throw new Error('2 pages');
  return [one, two];
}

/** The distance in points from the row above "Declaration :" to it. */
function gapAboveDeclaration(page: Page): number {
  const lines = linesOf(page);
  const at = lines.findIndex((line) => line.text.trim() === 'Declaration :');
  const [above, line] = [lines[at - 1], lines[at]];
  if (above === undefined || line === undefined) throw new Error('no declaration');
  return above.y - line.y;
}

/** The size of the text of "Declaration :" (the font size class of the page). */
function sizeOf(page: Page): number {
  const line = linesOf(page).find((item) => item.text.trim() === 'Declaration :');
  return Math.max(...(line?.items ?? []).map((entry) => entry.item.size));
}

/** The texts of a page without the watermark and without the 2 rows of the fee lines. */
function textWithoutFees(page: Page): string[] {
  return linesOf(page)
    .map((line) => line.text)
    .filter((text) => !FEE_LABELS.some((label) => text.includes(label)));
}

test('TC-R1-151-45 the PDF of an application with no fee has 2 pages, no fee line and no gap', async () => {
  for (const layout of NORMAL) {
    const free = await pdfOf(layout, 'not_required');
    const sizes = await pdfPages(free);
    expect(sizes, layout.name).toHaveLength(2);
    for (const size of sizes) {
      expect(Math.abs(size.width - 595), layout.name).toBeLessThanOrEqual(1);
      expect(Math.abs(size.height - 842), layout.name).toBeLessThanOrEqual(1);
    }
    const [one, two] = twoPagesOf(free);
    expect(linesOf(one).filter((line) => line.text.includes('Page 1 of 2'))).toHaveLength(1);
    expect(linesOf(two).filter((line) => line.text.includes('Page 2 of 2'))).toHaveLength(1);
    const text = [...linesOf(one), ...linesOf(two)].map((line) => line.text).join('\n');
    for (const label of [...FEE_LABELS, 'Rs.']) {
      expect(text, `${layout.name} ${label}`).not.toContain(label);
    }

    const [, paid] = twoPagesOf(await pdfOf(layout, 'paid'));
    const paidText = linesOf(paid)
      .map((line) => line.text)
      .join('\n');
    expect(paidText, layout.name).toContain('Application Fees : Rs. 170.00 Bank Charge :');
    expect(paidText, layout.name).toContain('Processing Charge : Total Fees paid : Rs. 170.00');
    expect(sizeOf(two), layout.name).toBe(sizeOf(paid));
    expect(
      Math.abs(gapAboveDeclaration(two) - gapAboveDeclaration(paid)),
      layout.name,
    ).toBeLessThanOrEqual(1);
  }
});

test('TC-R1-151-46 the longest values keep 2 pages with and without the fee lines', async () => {
  test.slow();
  for (const layout of LONGEST) {
    for (const state of ['paid', 'not_required'] as const) {
      const name = `${layout.name}, ${state}`;
      const pdf = await pdfOf(layout, state);
      const old = await pdfOf(layout, state, layout.old);
      const pages = twoPagesOf(pdf);
      const before = twoPagesOf(old);
      // No text is cut: the text is the text of the version of main, only without the fee lines.
      for (const index of [0, 1] as const) {
        expect(textWithoutFees(pages[index]), name).toEqual(textWithoutFees(before[index]));
      }
      const fees = linesOf(pages[1]).filter((line) =>
        FEE_LABELS.some((label) => line.text.includes(label)),
      );
      expect(fees, name).toHaveLength(state === 'paid' ? 2 : 0);

      // The text of page 2 stays above the footer.
      const lines = linesOf(pages[1]);
      const footer = lines.find((line) => line.text.includes('Page 2 of 2'));
      if (footer === undefined) throw new Error('no footer');
      const top = footer.y + Math.max(...footer.items.map((entry) => entry.item.size));
      const lowest = Math.min(...lines.filter((line) => line.y > footer.y + 1).map((l) => l.y));
      expect(lowest, name).toBeGreaterThan(top);

      // The barcodes, the watermark, the checksum (in the text) and the images are as before.
      const marks = (list: readonly Page[]) =>
        list.map((page) => ({
          codes: barcodesOf(page.rects).map((code) => code.text),
          watermark: page.texts.filter(isWatermark).map((item) => item.text),
          images: page.images.length,
        }));
      expect(marks(pages), name).toEqual(marks(before));
      expect(await pdfImages(pdf), name).toEqual(await pdfImages(old));
    }
  }
});
