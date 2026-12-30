// R1-153 part 3: the draft PDF with a real Chromium. The spec needs no service: it prints the HTML
// of @prb/documents and reads the PDF on the Node side.
import { chromium, expect, test } from '@playwright/test';
import {
  applicationHtmlOf,
  createChromiumRenderer,
  documentModelOf,
  findTemplate,
  legacyLinesDocumentModelOf,
  type PdfRenderer,
} from '@prb/documents';
import { E1, FT_EFR, PDF_EFR, efrView, viewA1 } from '@prb/documents/test-support';
import { J } from '@prb/files/test-support';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const images = { photo: J(138, 177, 20480), signature: J(350, 90, 10240) };
let renderer: PdfRenderer;

test.beforeAll(() => {
  renderer = createChromiumRenderer({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  });
});
test.afterAll(async () => {
  await renderer.close();
});

function templateOf(code: string, lines = false) {
  const template = findTemplate('application_pdf', code, undefined, { lines });
  if (template === undefined) throw new Error('no template');
  return template;
}

function legacyHtml(draft: boolean): string {
  const model = legacyLinesDocumentModelOf(efrView(E1), {
    formTitle: FT_EFR,
    pdf: PDF_EFR,
    checksumKey: draft ? '' : 'test-key-of-the-draft-spec-000000000000',
    draft,
  });
  const template = templateOf('application_pdf_legacy', true);
  return applicationHtmlOf({ template, language: 'en', model, images, draft });
}

function longHtml(draft: boolean): string {
  const model = documentModelOf(viewA1(), 'en', { draft });
  const text = 'A long declaration of the test. '.repeat(40);
  model.declarations = Array.from({ length: 14 }, () => ({ text }));
  const template = templateOf('application_pdf_standard');
  return applicationHtmlOf({ template, language: 'en', model, images, draft });
}

async function pagesOf(pdf: Uint8Array): Promise<string[]> {
  const loading = getDocument({ data: pdf.slice() });
  const document = await loading.promise;
  const pages: string[] = [];
  for (let page = 1; page <= document.numPages; page += 1) {
    const { items } = await (await document.getPage(page)).getTextContent();
    pages.push(items.map((item) => ('str' in item ? item.str : '')).join(' '));
  }
  await loading.destroy();
  return pages;
}

for (const [name, html, count] of [
  ['the legacy form', legacyHtml, 2],
  ['a long standard form', longHtml, 4],
] as const) {
  test(`TC-R1-153-64 ${name}: the mark is on each page and adds no page`, async () => {
    const draft = await pagesOf(await renderer.render(html(true)));
    const final = await pagesOf(await renderer.render(html(false)));
    expect(final.length).toBeGreaterThanOrEqual(count);
    expect(draft).toHaveLength(final.length);
    for (const page of draft) expect(page).toContain('DRAFT - NOT SUBMITTED');
    for (const page of final) expect(page).not.toContain('DRAFT');
    expect(draft.join(' ')).not.toContain('WC24000001');
  });
}

test('TC-R1-153-64 the mark is large and does not hide the text below it', async () => {
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  });
  try {
    const page = await browser.newPage();
    await page.setContent(legacyHtml(true));
    const mark = page.locator('.draft-mark');
    const box = await mark.boundingBox();
    expect(box?.width ?? 0).toBeGreaterThan(300);
    const style = await mark.evaluate((element) => {
      const { position, backgroundColor } = getComputedStyle(element);
      return { position, backgroundColor };
    });
    expect(style).toEqual({ position: 'fixed', backgroundColor: 'rgba(0, 0, 0, 0)' });
  } finally {
    await browser.close();
  }
});

test('TC-R1-153-76 the time of 40 draft PDFs, 2 at a time', async () => {
  test.setTimeout(180_000);
  const html = legacyHtml(true);
  await renderer.render(html);
  const times: number[] = [];
  let left = 40;
  const start = performance.now();
  const lane = async () => {
    while (left > 0) {
      left -= 1;
      const from = performance.now();
      await renderer.render(html);
      times.push(performance.now() - from);
    }
  };
  await Promise.all([lane(), lane()]);
  const total = performance.now() - start;
  times.sort((a, b) => a - b);
  const at = (part: number) => Math.round(times[Math.floor(times.length * part)] ?? 0);
  console.log(
    `draft PDF: median ${String(at(0.5))} ms, p95 ${String(at(0.95))} ms, 40 in ${String(Math.round(total))} ms, 1 hour ${String(Math.floor((3_600_000 * 40) / total))}`,
  );
  expect(times.at(-1)).toBeLessThan(10_000);
});
