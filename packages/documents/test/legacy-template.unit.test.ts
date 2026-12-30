// The template application_pdf_legacy version 1 and its fields (R1-76, plan Task 7). The HTML is
// made with the fake data of the test world; the checksum of TC-R1-76-20 is a literal made with
// openssl.
import { readFileSync } from 'node:fs';
import { APPLICATION_PDF_TEMPLATE_CODES } from '@prb/drives';
import { t } from '@prb/ui/text';
import { describe, expect, it } from 'vitest';
import { applicationHtmlOf } from '../src/html.js';
import { legacyDocumentModelOf, WATERMARK_TILES } from '../src/legacy/model.js';
import { LEGACY_APPLICATION_PDF } from '../src/library/application-pdf-legacy.js';
import { findTemplate, LIBRARY, validateLibrary } from '../src/library/index.js';
import { documentModelOf } from '../src/model.js';
import { checkTemplate } from '../src/template/check.js';
import { DOCUMENT_FIELDS, type FieldSpec } from '../src/template/fields.js';
import { renderTemplate } from '../src/template/render.js';
import type { DocumentTemplate } from '../src/template/types.js';
import {
  F1,
  F2,
  FT1,
  K1,
  legacyView,
  type LegacyCandidate,
} from '../src/test-support/legacy-seed.js';
import { seedImages, viewA1 } from '../src/test-support/seed.js';
import { decodeCode39 } from './support/code39-decoder.js';

/** The checksum of the message `TV26000001|DSOUZA B  C|31071999|9876500002|C|F` with K1 (openssl). */
const H_ESCAPE = 'F1871B4FAA7DA81B6ECB3817FE8E94DD34D1CCCD077B1628593EE95CC45B3249';

function legacy(): DocumentTemplate {
  const template = findTemplate('application_pdf', 'application_pdf_legacy');
  if (template === undefined) throw new Error('no legacy template');
  return template;
}

function htmlOfView(view: ReturnType<typeof legacyView>): string {
  const images = seedImages();
  return applicationHtmlOf({
    template: legacy(),
    language: 'en',
    model: legacyDocumentModelOf(view, { formTitle: FT1, checksumKey: K1 }),
    images: { photo: images.photo.print, signature: images.signature.print },
  });
}

function htmlOf(candidate: LegacyCandidate): string {
  return htmlOfView(legacyView(candidate));
}

/** The body of a full HTML document (without the CSS of the head). */
function bodyOf(html: string): string {
  return html.slice(html.indexOf('<body>'));
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

/** Each field name of a field list, also the names inside a list or a group. */
function namesOf(fields: Readonly<Record<string, FieldSpec>>): string[] {
  return Object.entries(fields).flatMap(([name, spec]) => [
    name,
    ...(spec.fields === undefined ? [] : namesOf(spec.fields)),
  ]);
}

describe('the template application_pdf_legacy', () => {
  it('TC-R1-76-17 the library has the standard and the legacy template', () => {
    // R1-22 Q13 (b): version 2 of each code is in the library also.
    // R1-88: version 3 of application_pdf_legacy (the lines of the drive file).
    // R1-94: version 4 of application_pdf_legacy (no EWS line) and version 5 (the lines, with the
    // R1-94 model).
    // R1-141: version 6 (the lines, without the row of the profile community).
    // R1-151: versions 8 and 9 (the fee lines only for an application that has a fee).
    // R1-153: 2 more, only for a drive version with details of its documents.
    expect(LIBRARY).toHaveLength(13);
    for (const template of LIBRARY) {
      expect(template.kind).toBe('application_pdf');
      for (const language of ['en', 'bn'] as const) {
        expect(checkTemplate({ kind: template.kind, ...template.texts[language] })).toEqual([]);
      }
    }
    expect(() => {
      validateLibrary(LIBRARY);
    }).not.toThrow();
    const standard = findTemplate('application_pdf', 'application_pdf_standard');
    expect(standard?.version).toBe(2);
    expect(standard === undefined ? true : Object.hasOwn(standard, 'model')).toBe(false);
    const found = legacy();
    expect(LIBRARY).toContain(LEGACY_APPLICATION_PDF);
    expect(LEGACY_APPLICATION_PDF.version).toBe(1);
    expect(found.version).toBe(8);
    expect(found.model).toBe('legacy');

    expect(() => {
      (LIBRARY as DocumentTemplate[]).push(found);
    }).toThrow(TypeError);
    expect(() => {
      (LEGACY_APPLICATION_PDF as { version: number }).version = 2;
    }).toThrow(TypeError);
    expect(() => {
      (LEGACY_APPLICATION_PDF.texts.en as { html: string }).html = '<p>x</p>';
    }).toThrow(TypeError);

    // A template with a model maker that the job does not know is refused.
    const bad = { ...found, code: 'other', model: 'other' } as unknown as DocumentTemplate;
    expect(() => {
      validateLibrary([bad]);
    }).toThrow('invalid_template');
    expect(() => {
      validateLibrary([{ ...found, code: 'other_standard', model: 'standard' }]);
    }).not.toThrow();

    expect([...new Set(LIBRARY.map((template) => template.code))].sort()).toEqual(
      [...APPLICATION_PDF_TEMPLATE_CODES].sort(),
    );
    // 1 renderer, 1 HTML maker and 1 job for each drive: the layout is a template.
    for (const file of ['chromium-renderer.ts', 'html.ts', 'jobs/pdf-job.ts']) {
      const text = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
      for (const part of ['wbp_', 'kp_', 'application_pdf_legacy']) {
        expect(text, file).not.toContain(part);
      }
    }
  });

  it('TC-R1-76-17 the en and bn texts of the legacy template are the English layout', () => {
    const { en, bn } = LEGACY_APPLICATION_PDF.texts;
    expect(bn.html).toBe(en.html);
    const enLines = en.css.split('\n');
    const bnLines = bn.css.split('\n');
    expect(bnLines).toHaveLength(enLines.length);
    const differ = enLines.flatMap((line, index) => (line === bnLines[index] ? [] : [index]));
    expect(differ).toHaveLength(1);
    const [at = -1] = differ;
    expect(enLines[at]).toContain("font-family: 'Public Sans', 'Noto Sans Bengali', sans-serif;");
    expect(bnLines[at]).toContain("font-family: 'Noto Sans Bengali', 'Public Sans', sans-serif;");
    for (const css of [en.css, bn.css]) {
      expect(css).not.toContain('url(');
      expect(css).not.toContain('@import');
      expect(css).not.toContain('{{');
    }
  });

  it('TC-R1-76-19 the field list has the legacy fields and no secret field', () => {
    const fields = DOCUMENT_FIELDS.application_pdf;
    const names = namesOf(fields);
    for (const name of [
      'watermark_tiles',
      'barcode_page_1',
      'barcode_page_2',
      'checksum',
      'form_title',
      'post',
      'gender_text',
      'category_text',
      'ews_text',
      'date_of_birth',
      'service_years',
      'service_months',
      'service_days',
      'submitted_at',
      'fit_page_1',
      'fit_page_2',
      'marital_status',
      'husband_name',
      'service_text',
      'msp_text',
      'msp_area',
      'msp_discipline',
      'msp_from',
      'msp_to',
      'mobile',
      'email',
      'class_x_pass',
      'exempted_text',
      'nco_registration_no',
      'languages_text',
      'community',
      'religion',
      'employed_text',
      'organisation',
      'criminal_text',
      'fee_application',
      'fee_bank',
      'fee_processing',
      'fee_total',
      'addresses',
      'education_rows',
      'legacy_declarations',
      'cls',
      'railway_station',
    ]) {
      expect(names, name).toContain(name);
    }
    for (const name of names) expect(name).not.toMatch(/aadhaar|password|token|key|secret/);

    const standard = findTemplate('application_pdf', 'application_pdf_standard');
    if (standard === undefined) throw new Error('no standard template');
    for (const language of ['en', 'bn'] as const) {
      expect(checkTemplate({ kind: 'application_pdf', ...standard.texts[language] })).toEqual([]);
    }
    expect(
      checkTemplate({ kind: 'application_pdf', html: '<p>{{checksum_key}}</p>', css: '' }).map(
        (problem) => problem.code,
      ),
    ).toEqual(['unknown_field']);
    const images = seedImages();
    expect(() =>
      renderTemplate(
        { kind: 'application_pdf', ...standard.texts.en },
        {
          ...documentModelOf(viewA1(), 'en'),
          photo: images.photo.print,
          signature: images.signature.print,
        },
      ),
    ).not.toThrow();
  });

  it('TC-R1-76-20 each value of the legacy HTML is escaped', () => {
    const name = 'D\'SOUZA <B> & "C"';
    const address = F1.profile.address;
    if (address === null) throw new Error('F1 has an address');
    const html = htmlOf({
      ...F1,
      place: '<i>Testpur</i>',
      values: { ...F1.values, govt_organisation: 'A & B "Ltd"' },
      profile: {
        ...F1.profile,
        personal: { ...F1.profile.personal, name },
        address: {
          ...address,
          permanent: { ...address.permanent, railwayStation: '<script>x</script>' },
        },
      },
    });
    expect(count(html, 'D&#39;SOUZA &lt;B&gt; &amp; &quot;C&quot;')).toBe(3);
    expect(html).toContain('Place : <b>&lt;i&gt;Testpur&lt;/i&gt;</b>');
    expect(html).toContain('NEAREST RAILWAY STATION : <b>&lt;script&gt;x&lt;/script&gt;</b>');
    expect(html).toContain('Organization Name : <b>A &amp; B &quot;Ltd&quot;</b>');
    expect(html.match(/<script/g)).toBeNull();
    expect(html.match(/<B>/)).toBeNull();
    expect(html.match(/<i>Testpur/)).toBeNull();
    expect(count(html, '<span>DC990731HC</span>')).toBe(2 * WATERMARK_TILES);
    expect(count(html, '<span>')).toBe(2 * WATERMARK_TILES);
    expect(count(html, H_ESCAPE)).toBe(4);
  });

  it('TC-R1-76-27 a fee-0 form has no fee line (R1-151) and no transaction box', () => {
    const html = htmlOf(F1);
    for (const label of [
      'Application Fees',
      'Bank Charge',
      'Processing Charge',
      'Total Fees paid',
    ]) {
      expect(html).not.toContain(label);
    }
    for (const part of ['Transaction ID', 'Transaction Date', 'Rupees']) {
      expect(html).not.toContain(part);
    }
    const pending = htmlOfView({ ...legacyView(F1), paymentState: 'pending', fee: null });
    expect(pending).toContain('Application Fees : <b></b>');
    expect(pending).toContain('Total Fees paid : <b></b>');
    for (const part of ['Transaction ID', 'Transaction Date', 'Rupees']) {
      expect(pending).not.toContain(part);
    }
  });

  it('TC-R1-76-28 item (v) is struck only for a candidate who is not employed', () => {
    const f2 = bodyOf(htmlOf(F2));
    expect(f2).toContain(
      `<p class="decl struck">(v) ${t('en', 'declaration.constable2024_v2.e')}</p>`,
    );
    expect(count(f2, 'class="decl plain"')).toBe(4);
    expect(count(f2, 'struck')).toBe(1);
    const f1 = bodyOf(htmlOf(F1));
    expect(count(f1, 'class="decl plain"')).toBe(5);
    expect(count(f1, 'struck')).toBe(0);
    const numbers = [...f1.matchAll(/<p class="decl plain">(\([ivx]+\)) /g)].map(
      (match) => match[1],
    );
    expect(numbers).toEqual(['(i)', '(ii)', '(iii)', '(iv)', '(v)']);
  });

  it('TC-R1-76-29 the address boxes of the HTML', () => {
    const html = htmlOf(F1);
    const mailing = html.indexOf('NEAREST RAILWAY STATION : <b>Sample Junction</b>');
    const permanent = html.indexOf('NEAREST RAILWAY STATION : <b>Testpur Halt</b>');
    expect(mailing).toBeGreaterThan(-1);
    expect(permanent).toBeGreaterThan(mailing);
    expect(html).toContain('PO : <b>Samplegunj</b>');
    expect(html).toContain('PIN : <b>711001</b>');
    expect(html.indexOf('Complete Mailing Address')).toBeLessThan(
      html.indexOf('Permanent Address'),
    );

    const address = F1.profile.address;
    if (address === null) throw new Error('F1 has an address');
    const empty = htmlOf({
      ...F1,
      profile: {
        ...F1.profile,
        address: { ...address, permanent: { ...address.permanent, railwayStation: '' } },
      },
    });
    expect(empty).toContain('NEAREST RAILWAY STATION : <b></b>');
  });

  it('TC-R1-76-07 the barcode of the HTML decodes and has the fixed widths', () => {
    const html = htmlOf(F1);
    const boxes = [...html.matchAll(/<div class="bc">(.*?)<\/div>/g)].map((match) =>
      [...(match[1] ?? '').matchAll(/<i class="([^"]*)"><\/i>/g)].map((bar) => bar[1] ?? ''),
    );
    expect(boxes.map((classes) => decodeCode39(classes).text)).toEqual([
      '*TV26000001FC990731A*',
      '*TV26000001FC990731B*',
    ]);

    // The elements have whole CSS pixels, and the box is scaled in x (Chromium puts the edges of
    // a box on whole pixels: R1-76, Task 10). The drawn sizes are the sizes of P5.
    const css = LEGACY_APPLICATION_PDF.texts.en.css;
    expect(css).toContain('.bc .n { width: 3px; }');
    expect(css).toContain('.bc .w { width: 8px; }');
    expect(css).toContain('.bc .q { width: 30px; }');
    // Lead review: the spaces are white, so the watermark does not show between the bars.
    expect(css).toContain('.bc .s { background: #fff; }');
    expect(css).toContain('transform: scaleX(0.2375); transform-origin: right center;');
    const scale = Number(/transform: scaleX\(([0-9.]+)\)/.exec(css)?.[1]);
    // 1 literal pattern for each class (no RegExp from a value: Semgrep detect-non-literal-regexp).
    const WIDTH_PATTERNS = {
      n: /\.bc \.n \{ width: ([0-9]+)px; \}/,
      w: /\.bc \.w \{ width: ([0-9]+)px; \}/,
      q: /\.bc \.q \{ width: ([0-9]+)px; \}/,
    } as const;
    const width = (cls: keyof typeof WIDTH_PATTERNS): number =>
      Number(WIDTH_PATTERNS[cls].exec(css)?.[1]);
    // The drawn width in mm: 1 CSS px is 25.4 / 96 mm.
    const drawn = (cls: keyof typeof WIDTH_PATTERNS): number => (width(cls) * scale * 25.4) / 96;
    expect(drawn('n')).toBeCloseTo(0.19, 2);
    expect(drawn('w')).toBeCloseTo(0.5, 2);
    const ratio = width('w') / width('n');
    expect(ratio).toBeGreaterThanOrEqual(2.5);
    expect(ratio).toBeLessThanOrEqual(3);
    expect(ratio.toFixed(2)).toBe('2.67');
    // The quiet zone is 10 narrow elements.
    expect(width('q') / width('n')).toBeCloseTo(10, 6);
    // A text of 25 characters (27 with the start and the stop character) is 80 mm or less.
    const bars = 27 * (6 * width('n') + 3 * width('w')) + 26 * width('n') + 2 * width('q');
    expect((bars * scale * 25.4) / 96).toBeLessThanOrEqual(80.5);
  });

  it('TC-R1-76-32 the legacy HTML has no key and the 2 images as data URLs', () => {
    const html = htmlOf(F1);
    expect(html).not.toContain(K1);
    expect(count(html, 'data:image/jpeg;base64,')).toBe(2);
    const images = seedImages();
    const photo = html.indexOf(Buffer.from(images.photo.print).toString('base64'));
    const signature = html.indexOf(Buffer.from(images.signature.print).toString('base64'));
    expect(photo).toBeGreaterThan(-1);
    expect(signature).toBeGreaterThan(photo);
    expect(html).toContain('<title>Application form</title>');
  });
});
