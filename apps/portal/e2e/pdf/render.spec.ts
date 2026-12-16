// The PDF content checks of R1-17 with a real Chromium (the group e2e of CI, project chromium).
// The spec needs no service: it prints the HTML of @prb/documents with the Chromium renderer and
// reads the PDF on the Node side (pdf-read.ts).
import { readdirSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { hostname, tmpdir } from 'node:os';
import { chromium, expect, test, type Browser } from '@playwright/test';
import {
  applicationHtmlOf,
  createChromiumRenderer,
  documentModelOf,
  findTemplate,
  type PdfRenderer,
} from '@prb/documents';
import { viewA1, viewA10 } from '@prb/documents/test-support';
import { J } from '@prb/files/test-support';
import {
  pdfFonts,
  pdfGlyphIds,
  pdfImages,
  pdfPages,
  pdfRaw,
  pdfText,
  pdfTextRuns,
} from './pdf-read';

type View = ReturnType<typeof viewA1>;

const PHOTO = J(138, 177, 20480);
const SIGNATURE = J(350, 90, 10240);
const BENGALI = /[ঀ-৿]/;
const BENGALI_DIGIT = /[০-৯]/;

let renderer: PdfRenderer;

test.beforeAll(() => {
  renderer = createChromiumRenderer({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  });
});

test.afterAll(async () => {
  await renderer.close();
});

function htmlOf(view: View, language: 'en' | 'bn'): string {
  const template = findTemplate('application_pdf', 'application_pdf_standard');
  if (template === undefined) throw new Error('the standard template is missing');
  return applicationHtmlOf({
    template,
    language,
    model: documentModelOf(view, language),
    images: { photo: PHOTO, signature: SIGNATURE },
  });
}

function pdfOf(view: View, language: 'en' | 'bn'): Promise<Uint8Array> {
  return renderer.render(htmlOf(view, language));
}

/** A view of A1 with the Bengali name of the Review Focus and an English spelling variant. */
function viewSk(): View {
  return {
    ...viewA1(),
    applicant: { name: 'শেখ রহমান', fatherName: 'Sk. Rahaman', motherName: null },
  };
}

/** Byte-equal in UTF-8: no normalization. */
function hasBytes(text: string, value: string): boolean {
  return Buffer.from(text, 'utf8').includes(Buffer.from(value, 'utf8'));
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ');
}

test('TC-R1-17-90 renders Bengali name in PDF', async () => {
  const bengali = await pdfOf(viewA10(), 'bn');
  const variant = await pdfOf(viewSk(), 'en');
  const bengaliText = await pdfText(bengali);
  const variantText = await pdfText(variant);
  expect(hasBytes(bengaliText, 'রাহুল মণ্ডল')).toBe(true);
  expect(hasBytes(bengaliText, 'সুভাষ মণ্ডল')).toBe(true);
  expect(hasBytes(variantText, 'শেখ রহমান')).toBe(true);
  expect(hasBytes(variantText, 'Sk. Rahaman')).toBe(true);

  for (const pdf of [bengali, variant]) {
    const fonts = await pdfFonts(pdf);
    expect(fonts.some((font) => font.name.includes('NotoSansBengali'))).toBe(true);
    for (const font of fonts) expect(font.embedded, font.name).toBe(true);
    // No .notdef glyph.
    const glyphs = pdfGlyphIds(pdf);
    expect(glyphs.length).toBeGreaterThan(0);
    expect(glyphs.filter((glyph) => glyph === '0000')).toEqual([]);
    // Each Bengali run is drawn with Noto Sans Bengali (no fallback font).
    const runs = pdfTextRuns(pdf).filter((run) => BENGALI.test(run.text));
    expect(runs.length).toBeGreaterThan(0);
    for (const run of runs) expect(run.font).toContain('NotoSansBengali');
    // The layout: A4 pages and exactly the 2 images.
    const pages = await pdfPages(pdf);
    expect(pages.length).toBeGreaterThanOrEqual(1);
    expect(pages.length).toBeLessThanOrEqual(3);
    expect(await pdfImages(pdf)).toEqual([
      { width: 138, height: 177 },
      { width: 350, height: 90 },
    ]);
  }
});

test('TC-R1-17-12 the PDF has the number, the values, the 2 images and A4 pages', async () => {
  const view = viewA1();
  const pdf = await pdfOf(view, 'en');
  const text = await pdfText(pdf);
  for (const value of [
    'WC24000001',
    'ANANYA MONDAL',
    'SUBHAS MONDAL',
    '15 June 1995',
    'General',
    'Female',
    'Kolkata',
    '10 March 2024',
  ]) {
    expect(text, value).toContain(value);
  }
  const declarations = documentModelOf(view, 'en').declarations;
  expect(declarations.length).toBeGreaterThan(0);
  for (const item of declarations) expect(oneLine(text)).toContain(oneLine(item.text));
  expect(await pdfImages(pdf)).toEqual([
    { width: 138, height: 177 },
    { width: 350, height: 90 },
  ]);
  const pages = await pdfPages(pdf);
  expect(pages.length).toBeGreaterThanOrEqual(1);
  for (const page of pages) {
    expect(Math.abs(page.width - 595)).toBeLessThanOrEqual(1);
    expect(Math.abs(page.height - 842)).toBeLessThanOrEqual(1);
  }
});

test('TC-R1-17-25 the PDF is in the language of the candidate', async () => {
  const bengali = await pdfText(await pdfOf(viewA10(), 'bn'));
  for (const value of ['আবেদনপত্র', 'কলকাতা', '১০ মার্চ ২০২৪', 'WC24000002']) {
    expect(hasBytes(bengali, value), value).toBe(true);
  }
  expect(bengali).not.toContain('Application form');
  const english = await pdfText(await pdfOf(viewA1(), 'en'));
  expect(english).toContain('Application form');
  expect(BENGALI_DIGIT.test(english)).toBe(false);
});

test('TC-R1-17-25 the PDF is tagged, with a structure tree and the language of the candidate', async () => {
  // The a11y review of R1-17: a tagged PDF (page.pdf tagged and outline).
  const raw = pdfRaw(await pdfOf(viewA10(), 'bn'));
  expect(raw).toContain('/StructTreeRoot');
  expect(raw).toContain('/MarkInfo');
  expect(raw).toMatch(/\/Lang\s*\(bn\)/);
});

test('TC-R1-17-26 HTML and SQL characters of a value are text in the PDF', async () => {
  const markup = '<b>x</b><img src=x>';
  const html = await pdfOf({ ...viewA1(), place: markup }, 'en');
  expect(await pdfText(html)).toContain(markup);
  expect(await pdfImages(html)).toHaveLength(2);

  const sql = "x'); drop table application; --";
  expect(await pdfText(await pdfOf({ ...viewA1(), place: sql }, 'en'))).toContain(sql);
});

test('TC-R1-17-22 the renderer makes no network request and runs no script', async () => {
  let requests = 0;
  const server: Server = createServer((_request, response) => {
    requests += 1;
    response.writeHead(200, { 'content-type': 'text/plain' });
    response.end('x');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const port = String((server.address() as AddressInfo).port);
    const origin = `http://127.0.0.1:${port}`;
    // An HTML that did not pass the template check.
    const html =
      `<!doctype html><html><head><link rel="stylesheet" href="${origin}/a.css">` +
      `<style>@import url(${origin}/b.css);</style></head><body>` +
      `<img src="${origin}/a.png">` +
      `<p id="x">before</p><script>document.getElementById('x').textContent='after';window.fetch.call(window, '${origin}/c')</script>` +
      `</body></html>`;
    const text = await pdfText(await renderer.render(html));
    expect(text).toContain('before');
    expect(text).not.toContain('after');
    expect(requests).toBe(0);
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  }
});

test('TC-R1-17-23 each font of the PDF is embedded and is a portal font', async () => {
  const fonts = await pdfFonts(await pdfOf(viewA10(), 'bn'));
  expect(fonts.length).toBeGreaterThan(0);
  for (const font of fonts) {
    expect(font.embedded, font.name).toBe(true);
    // A subset font has a name of the form ABCDEF+<font name>.
    expect(font.name, font.name).toMatch(/^[A-Z]{6}\+(NotoSansBengali|PublicSans)/);
  }
  const names = fonts.map((font) => font.name);
  expect(names.some((name) => name.includes('NotoSansBengali'))).toBe(true);
  expect(names.some((name) => name.includes('PublicSans'))).toBe(true);
});

test('TC-R1-17-24 the PDF has no script, no link, no key and no secret', async () => {
  const pdf = await pdfOf(viewA1(), 'en');
  const raw = pdfRaw(pdf);
  for (const value of [
    '/JavaScript',
    '/JS',
    '/Launch',
    '/URI',
    '/SubmitForm',
    '/EmbeddedFile',
    '/RichMedia',
    '/OpenAction',
    'http://',
    'https://',
    'documents/',
    'files/',
    'print/',
    'X-Amz-',
    '234567890123',
  ]) {
    expect(raw.includes(value), value).toBe(false);
  }
  for (const key of ['Producer', 'Creator', 'Title']) {
    const match = new RegExp(`/${key}\\s*\\(((?:\\\\.|[^\\\\)])*)\\)`).exec(raw);
    const value = match?.[1] ?? '';
    for (const part of ['/tmp', '/app', '/home', hostname(), 'ANANYA']) {
      expect(value.includes(part), `${key} has ${part}`).toBe(false);
    }
  }
});

test('TC-R1-17-21 the renderer leaves no page and no process', async () => {
  const playwrightFiles = (): number =>
    readdirSync(tmpdir()).filter((name) => name.startsWith('playwright')).length;
  const browsers: Browser[] = [];
  const own = createChromiumRenderer({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    launch: async (options) => {
      const browser = await chromium.launch(options);
      browsers.push(browser);
      return browser;
    },
  });
  const before = playwrightFiles();
  const html = htmlOf(viewA1(), 'en');
  for (let run = 0; run < 3; run += 1) {
    expect(
      Buffer.from(await own.render(html))
        .subarray(0, 5)
        .toString('latin1'),
    ).toBe('%PDF-');
  }
  await own.close();
  // A new render after close starts a new browser.
  expect((await own.render(html)).length).toBeGreaterThan(0);
  await own.close();
  expect(browsers).toHaveLength(2);
  for (const browser of browsers) expect(browser.isConnected()).toBe(false);
  expect(playwrightFiles()).toBeLessThanOrEqual(before);
});
