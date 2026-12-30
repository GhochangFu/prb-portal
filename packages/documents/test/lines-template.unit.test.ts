// R1-88 (plan Task 3): version 3 of the template application_pdf_legacy prints the lines of the
// drive file. It is version 2 without the 7 drive blocks of R1-76 and with the block of the list
// `pdf_lines`. findTemplate gives it only with the option `lines`.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  LEGACY_APPLICATION_PDF,
  LEGACY_APPLICATION_PDF_V2,
  LEGACY_APPLICATION_PDF_V8,
  LEGACY_LINES_APPLICATION_PDF,
  LEGACY_LINES_APPLICATION_PDF_V6,
  LEGACY_LINES_APPLICATION_PDF_V9,
} from '../src/library/application-pdf-legacy.js';
import { findTemplate, LIBRARY, validateLibrary } from '../src/library/index.js';
import { checkTemplate } from '../src/template/check.js';
import { DOCUMENT_FIELDS, type FieldSpec } from '../src/template/fields.js';
import type { DocumentTemplate } from '../src/template/types.js';

/** The hashes of the texts of versions 1 and 2 on main (Task 1, lines-golden.unit.test.ts). */
const LT_V1 = '80c0fb2f2d8b7122294163a47d2dc7bcb3e90548a656b2f783a47ff145dd0385';
const LT_V2 = 'cd40ce81a8273398bbdced219cd26c0194e9e59b3d7748ce628de4c24babef95';

/** The 3 lines of the block of the lines (edit 8 of the plan). */
const LINES_BLOCK = [
  '  {{#each pdf_lines}}',
  '  <p class="ln">{{label}} : <b>{{value}}</b></p>',
  '  {{/each}}',
];

/** Each field name of a field list, also the names inside a list or a group. */
function namesOf(fields: Readonly<Record<string, FieldSpec>>): string[] {
  return Object.entries(fields).flatMap(([name, spec]) => [
    name,
    ...(spec.fields === undefined ? [] : namesOf(spec.fields)),
  ]);
}

function count(text: string, part: string): number {
  return text.split(part).length - 1;
}

function textHash(template: DocumentTemplate): string {
  const { en, bn } = template.texts;
  return createHash('sha256')
    .update(en.html + '\n' + en.css + '\n' + bn.html + '\n' + bn.css, 'utf8')
    .digest('hex');
}

/** True when each entry of `part` is in `whole`, in the same order. */
function isSubsequence(part: readonly string[], whole: readonly string[]): boolean {
  let at = 0;
  for (const line of part) {
    while (at < whole.length && whole[at] !== line) at += 1;
    if (at === whole.length) return false;
    at += 1;
  }
  return true;
}

describe('R1-88 the template of the lines of the drive file', () => {
  it('TC-R1-88-31 the library has version 3 of the legacy template for the lines; findTemplate gives it only with lines', () => {
    // R1-151: without `lines`, findTemplate gives version 8; with `lines`, version 9.
    // R1-153: 2 more, only for a drive version with details of its documents.
    expect(LIBRARY).toHaveLength(13);
    expect(() => {
      validateLibrary(LIBRARY);
    }).not.toThrow();
    for (const template of [
      LEGACY_APPLICATION_PDF,
      LEGACY_APPLICATION_PDF_V2,
      LEGACY_LINES_APPLICATION_PDF,
    ]) {
      for (const language of ['en', 'bn'] as const) {
        expect(
          checkTemplate({ kind: template.kind, ...template.texts[language] }),
          `${String(template.version)} ${language}`,
        ).toEqual([]);
      }
    }
    expect(findTemplate('application_pdf', 'application_pdf_legacy')).toBe(
      LEGACY_APPLICATION_PDF_V8,
    );
    const lines = findTemplate('application_pdf', 'application_pdf_legacy', LIBRARY, {
      lines: true,
    });
    expect(lines).toBe(LEGACY_LINES_APPLICATION_PDF_V9);
    expect(lines).toMatchObject({
      code: 'application_pdf_legacy',
      version: 9,
      kind: 'application_pdf',
      model: 'legacy_lines',
    });
    expect(findTemplate('application_pdf', 'application_pdf_standard')?.version).toBe(2);
    expect(
      findTemplate('application_pdf', 'application_pdf_standard', LIBRARY, { lines: true }),
    ).toBeUndefined();
    for (const code of ['application_pdf_standard', 'application_pdf_legacy']) {
      expect(findTemplate('application_pdf', code, LIBRARY, { lines: false })).toBe(
        findTemplate('application_pdf', code),
      );
    }
    expect(() => {
      (LEGACY_LINES_APPLICATION_PDF as { version: number }).version = 4;
    }).toThrow(TypeError);
    expect(() => {
      (LEGACY_LINES_APPLICATION_PDF.texts.en as { html: string }).html = '<p>x</p>';
    }).toThrow(TypeError);
    const codes = [...new Set(LIBRARY.map((template) => template.code))].sort();
    expect(codes).toEqual(['application_pdf_legacy', 'application_pdf_standard']);
    expect(codes.some((code) => code.includes('efr'))).toBe(false);
    const names = namesOf(DOCUMENT_FIELDS.application_pdf);
    expect(names).toContain('pdf_lines');
    for (const part of ['aadhaar', 'password', 'token', 'key', 'secret']) {
      expect(
        names.filter((name) => name.includes(part)),
        part,
      ).toEqual([]);
    }
  });

  it('R1-141 version 6 is version 5 without the line Your Community; the religion stays', () => {
    for (const language of ['en', 'bn'] as const) {
      const old = LEGACY_LINES_APPLICATION_PDF.texts[language];
      const now = LEGACY_LINES_APPLICATION_PDF_V6.texts[language];
      expect(now.css, language).toBe(old.css);
      expect(count(old.html, 'Your Community'), language).toBe(1);
      expect(count(now.html, 'Your Community'), language).toBe(0);
      expect(count(now.html, '{{community}}'), language).toBe(0);
      expect(count(now.html, '<p>Religion : <b>{{religion}}</b></p>'), language).toBe(1);
      expect(now.html.length, language).toBe(
        old.html.length - '    <p>Your Community : <b>{{community}}</b></p>\n'.length,
      );
      expect(
        checkTemplate({
          kind: 'application_pdf',
          ...LEGACY_LINES_APPLICATION_PDF_V6.texts[language],
        }),
      ).toEqual([]);
    }
  });

  it('TC-R1-88-14 version 3 is version 2 without the 7 drive blocks and with the block of the lines', () => {
    const v2 = LEGACY_APPLICATION_PDF_V2.texts;
    const v3 = LEGACY_LINES_APPLICATION_PDF.texts;
    for (const part of [
      'ews_text',
      'service_text',
      'service_years',
      'msp_text',
      'msp_area',
      'msp_discipline',
      'msp_from',
      'msp_to',
      'exempted_text',
      'nco_registration_no',
      'employed_text',
      'organisation',
      'criminal_text',
      'class="svc"',
    ]) {
      expect(count(v3.en.html, part), part).toBe(0);
    }
    expect(count(v3.en.html, '{{#each pdf_lines}}')).toBe(1);
    const block = v3.en.html.indexOf('{{#each pdf_lines}}');
    const tableEnd = v3.en.html.indexOf('</table>', v3.en.html.indexOf('class="edu"'));
    expect(tableEnd).toBeGreaterThan(-1);
    expect(block).toBeGreaterThan(tableEnd);
    expect(block).toBeLessThan(v3.en.html.indexOf('Able to Speak'));

    const a = v2.en.html
      .split('\n')
      .map((line) =>
        line.includes('Category : <b>{{category_text}}</b>')
          ? '    <p>Category : <b>{{category_text}}</b></p>'
          : line,
      );
    const v3Lines = v3.en.html.split('\n');
    const start = v3Lines.indexOf(LINES_BLOCK[0] ?? '');
    expect(v3Lines.slice(start, start + 3)).toEqual(LINES_BLOCK);
    const b = [...v3Lines.slice(0, start), ...v3Lines.slice(start + 3)];
    expect(isSubsequence(b, a)).toBe(true);
    expect(a.length - b.length).toBe(28);

    expect(v3.bn.html).toBe(v3.en.html);
    expect(v3.en.css).toBe(v2.en.css + '.ln { margin: 0.2em 0; }\n');
    expect(v3.bn.css).toBe(v2.bn.css + '.ln { margin: 0.2em 0; }\n');
    expect(textHash(LEGACY_APPLICATION_PDF)).toBe(LT_V1);
    expect(textHash(LEGACY_APPLICATION_PDF_V2)).toBe(LT_V2);
  });
});
