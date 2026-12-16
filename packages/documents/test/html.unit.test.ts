import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PDF_FONT_FILES } from '../src/fonts.js';
import { applicationHtmlOf } from '../src/html.js';
import { findTemplate } from '../src/library/index.js';
import { documentModelOf, type ApplicationDocumentModel } from '../src/model.js';
import { viewA1, viewA10 } from '../src/test-support/seed.js';
import type { DocumentTemplate } from '../src/template/types.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const FONTS = join(ROOT, 'packages/ui/assets/fonts');
const SRC = join(ROOT, 'packages/documents/src');

/** The first bytes of a JPEG file. */
const PHOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x01]);
const SIGNATURE = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x20]);

function standard(): DocumentTemplate {
  const template = findTemplate('application_pdf', 'application_pdf_standard');
  if (template === undefined) throw new Error('no standard template');
  return template;
}

function htmlOf(model: ApplicationDocumentModel, language: 'en' | 'bn' = 'en'): string {
  return applicationHtmlOf({
    template: standard(),
    language,
    model,
    images: { photo: PHOTO, signature: SIGNATURE },
  });
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function filesOf(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesOf(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

describe('applicationHtmlOf', () => {
  it('TC-R1-17-22 the HTML has the images as data URLs and no outside address', () => {
    const html = htmlOf(documentModelOf(viewA1(), 'en'));
    expect(
      html.startsWith(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Application form</title><style>@font-face{',
      ),
    ).toBe(true);
    expect(html.endsWith('</body></html>')).toBe(true);
    expect(count(html, '<img src="data:image/jpeg;base64,')).toBe(2);
    expect(html).toContain(
      `<img src="data:image/jpeg;base64,${Buffer.from(PHOTO).toString('base64')}" alt="">`,
    );
    expect(html).toContain(
      `<img src="data:image/jpeg;base64,${Buffer.from(SIGNATURE).toString('base64')}" alt="">`,
    );
    for (const part of [
      'http://',
      'https://',
      'X-Amz-',
      'files/',
      'print/',
      'documents/',
      '<script',
    ]) {
      expect(html, part).not.toContain(part);
    }
    expect(html).toContain('WC24000001');
    expect(html).toContain('ANANYA MONDAL');
    expect(html).toContain('15 June 1995');
    const bengali = htmlOf(documentModelOf(viewA10(), 'bn'), 'bn');
    expect(bengali).toContain('<html lang="bn">');
    // The title of the PDF is the label of the form: no personal data (the a11y review).
    expect(bengali).toContain('<title>আবেদনপত্র</title>');
  });

  it('TC-R1-17-26 a value with HTML or SQL characters stays text', () => {
    const model = documentModelOf(viewA1(), 'en');
    const html = htmlOf({ ...model, place: '<b>x</b><img src=x>' });
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;&lt;img src=x&gt;');
    expect(count(html, '<img')).toBe(2);
    const sql = htmlOf({ ...model, place: "x'); drop table application; --" });
    expect(sql).toContain('x&#39;); drop table application; --');
  });

  it('TC-R1-17-23 the HTML has the 4 font files of the portal', () => {
    const html = htmlOf(documentModelOf(viewA10(), 'bn'), 'bn');
    expect(count(html, '@font-face{')).toBe(4);
    const sources = [
      ...html.matchAll(/url\(data:font\/woff2;base64,([A-Za-z0-9+/=]+)\) format\('woff2'\)/g),
    ].map((match) => match[1] ?? '');
    expect(sources).toHaveLength(4);
    expect(PDF_FONT_FILES.map((font) => font.file)).toEqual([
      'public-sans-latin-400-normal.woff2',
      'public-sans-latin-700-normal.woff2',
      'noto-sans-bengali-bengali-400-normal.woff2',
      'noto-sans-bengali-bengali-700-normal.woff2',
    ]);
    PDF_FONT_FILES.forEach((font, index) => {
      const embedded = Buffer.from(sources[index] ?? '', 'base64');
      expect(sha256(embedded), font.file).toBe(sha256(readFileSync(join(FONTS, font.file))));
      expect(html).toContain(
        `@font-face{font-family:'${font.family}';font-weight:${String(font.weight)};font-style:normal;src:url(data:font/woff2;base64,${sources[index] ?? ''}) format('woff2')}`,
      );
    });
    const texts = [
      html,
      ...filesOf(SRC).map((file) => readFileSync(file, 'utf8')),
      readFileSync(join(ROOT, 'apps/worker/Dockerfile'), 'utf8'),
    ];
    for (const text of texts) {
      expect(text).not.toContain('fonts.googleapis.com');
      expect(text).not.toContain('fonts.gstatic.com');
    }
  });
});
