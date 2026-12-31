// R1-153 (owner decision of 2026-12-30): the table "Documents submitted" of the application PDF with
// a real Chromium. The spec needs no service: it prints the HTML of @prb/documents.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  applicationHtmlOf,
  createChromiumRenderer,
  findTemplate,
  fontFaceCss,
  legacyLinesDocumentModelOf,
  legacyPagesTextOf,
  type PdfRenderer,
} from '@prb/documents';
import {
  D1,
  DOCS_SLOTS,
  D_MIN,
  FT_EFR,
  K1,
  documentsDriveEdit,
  efrDrive,
  efrView,
  largestOf,
  type LegacyCandidate,
} from '@prb/documents/test-support';
import {
  PAGE_FIT_POINTS,
  WIDEST_LETTER,
  page1HeightOf,
  page2PageHeightOf,
  textWidthOf,
} from '@prb/drives';
import { J } from '@prb/files/test-support';
import { isWatermark, pdfPageItems, textLinesOf } from './pdf-read';

const images = { photo: J(138, 177, 20480), signature: J(350, 90, 10240) };
const edit = documentsDriveEdit();
let renderer: PdfRenderer;

test.beforeAll(() => {
  renderer = createChromiumRenderer({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  });
});
test.afterAll(async () => {
  await renderer.close();
});

function modelOf(candidate: LegacyCandidate, draft = false) {
  const { pdf } = efrDrive(edit).facts;
  if (pdf === undefined) throw new Error('no pdf block');
  return legacyLinesDocumentModelOf(efrView(candidate, edit), {
    formTitle: FT_EFR,
    checksumKey: K1,
    pdf,
    uploaded: DOCS_SLOTS,
    draft,
  });
}

function htmlOf(candidate: LegacyCandidate, draft = false): string {
  const template = findTemplate('application_pdf', 'application_pdf_legacy', undefined, {
    lines: true,
    documents: true,
  });
  if (template === undefined) throw new Error('no template');
  const model = modelOf(candidate, draft);
  return applicationHtmlOf({ template, language: 'en', model, images, draft });
}

/** The real heights of the content of the 2 pages, in mm, and the texts that a box cuts. */
async function realHeights(page: Page, html: string) {
  await page.setContent(html);
  // The letter widths of the print: the screen rounds them to whole pixels.
  await page.addStyleTag({ content: 'body { text-rendering: geometricPrecision; }' });
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(() => {
    const mm = 96 / 25.4;
    return [...document.querySelectorAll('.page')].map((section) => {
      const box = section.getBoundingClientRect();
      const parts = [...section.children].filter(
        (child) => !child.matches('.wm, .foot') && child.getBoundingClientRect().height > 0,
      );
      const wide = [...section.querySelectorAll('p, td, th')].filter(
        (item) => item.getBoundingClientRect().right > box.right - 14.9 * mm,
      );
      const bottom = Math.max(...parts.map((part) => part.getBoundingClientRect().bottom));
      return { height: (bottom - box.top) / mm - 12, wide: wide.length };
    });
  });
}

const CASES = [
  ['the smallest', D_MIN, 8.5],
  ['4 documents', D1, 8.5],
  ['the largest in capital letters', largestOf('BURDWAN SADAR SUBDIVISION '), 7],
  ['the largest in small letters', largestOf('Burdwan sadar subdivision '), 7],
  ['the largest of the letter W', largestOf('W'), 5],
  ['the largest of the widest letter', largestOf(WIDEST_LETTER), 5],
] as const;

test.describe('TC-R1-153-108 the application with the table', () => {
  for (const [name, candidate, points] of CASES) {
    test(`TC-R1-153-108 ${name}: 2 pages, nothing on the foot, the measure holds`, async ({
      page,
    }) => {
      const model = modelOf(candidate);
      expect(PAGE_FIT_POINTS[model.fit_page_1]).toBeGreaterThanOrEqual(points);
      expect(PAGE_FIT_POINTS[model.fit_page_2]).toBeGreaterThanOrEqual(points);

      const text = legacyPagesTextOf(model);
      const measured = [
        page1HeightOf(text, model.fit_page_1),
        page2PageHeightOf(text, model.fit_page_2),
      ];
      const real = await realHeights(page, htmlOf(candidate));
      expect(real).toHaveLength(2);
      real.forEach((item, index) => {
        const line = `${name}, page ${String(index + 1)}`;
        console.log(
          `${line}: real ${item.height.toFixed(1)} mm, measured ${String(measured[index]?.toFixed(1))} mm`,
        );
        expect(item.height, line).toBeLessThanOrEqual(268);
        expect(item.height, line).toBeLessThanOrEqual(measured[index] ?? 0);
        expect(item.wide, line).toBe(0);
      });

      const pdf = await renderer.render(htmlOf(candidate));
      const pages = pdfPageItems(pdf);
      expect(pages).toHaveLength(2);
      const lines = pages.map((item) => textLinesOf(item.texts, isWatermark));
      // Only the footer is in the last 16 mm of a page of the PDF.
      lines.forEach((items, index) => {
        const low = items.filter((item) => item.y < (16 * 72) / 25.4).map((item) => item.text);
        expect(low).toHaveLength(1);
        expect(low[0]).toContain(`Page ${String(index + 1)} of 2`);
      });
      const all = lines
        .flat()
        .map((item) => item.text)
        .join('\n');
      // TC-R1-153-110: 1 table, on page 2, before the declaration; the education is on page 1.
      expect(all).not.toContain('continued');
      const [one = [], two = []] = lines.map((items) => items.map((item) => item.text));
      const at = (items: string[], text: string) => items.findIndex((item) => item.includes(text));
      expect(at(one, 'Documents submitted')).toBe(-1);
      expect(at(one, 'Name of Examination')).toBeGreaterThan(at(one, 'POLICE STATION'));
      expect(at(two, 'Name of Examination')).toBe(-1);
      expect(at(two, 'Documents submitted')).toBeGreaterThan(at(two, 'Religion'));
      expect(at(two, 'Declaration :')).toBeGreaterThan(at(two, 'Documents submitted'));
      if (candidate === D1) {
        for (const value of ['TEST/ST/0042', '09/02/2024', 'SDO, Testpur', 'WB-TEST-0099']) {
          expect(all.split(value), value).toHaveLength(2);
        }
      }
      const folder = process.env.PDF_PICTURES;
      const fileName = `${name.replaceAll(' ', '-')}.pdf`;
      if (folder) writeFileSync(join(folder, fileName), pdf);
    });
  }
});

test('TC-R1-153-109 the draft PDF has the rows of the final PDF', async ({ page }) => {
  const rowsOf = async (draft: boolean) => {
    await page.setContent(htmlOf(D1, draft));
    return page.locator('table.docs tr').allInnerTexts();
  };
  const final = await rowsOf(false);
  expect(final).toHaveLength(5);
  expect(await rowsOf(true)).toEqual(final);
});

test('TC-R1-153-107 the letter widths of the measure are the widths of the fonts', async ({
  page,
}) => {
  await page.setContent(`<style>${fontFaceCss()}</style>`);
  const widths = await page.evaluate(async () => {
    const context = document.createElement('canvas').getContext('2d');
    if (context === null) throw new Error('no canvas');
    const found: Record<string, number>[] = [];
    for (const weight of [400, 700]) {
      const fonts = ['Public Sans', 'Noto Sans Bengali'];
      await Promise.all(
        fonts.map((font) => document.fonts.load(`${String(weight)} 10px '${font}'`, 'aঞ')),
      );
      context.font = `${String(weight)} 1000px 'Public Sans', 'Noto Sans Bengali', sans-serif`;
      const letters: Record<string, number> = {};
      for (const [from, to] of [
        [0x20, 0x7e],
        [0x980, 0x9ff],
      ] as const) {
        for (let code = from; code <= to; code += 1) {
          const letter = String.fromCodePoint(code);
          letters[letter] = context.measureText(letter).width;
        }
      }
      found.push(letters);
    }
    return found;
  });
  widths.forEach((letters, bold) => {
    for (const [letter, width] of Object.entries(letters)) {
      expect(width, `${letter} ${String(bold)}`).toBeLessThanOrEqual(
        textWidthOf(letter, bold === 1) + 1,
      );
    }
  });
});
