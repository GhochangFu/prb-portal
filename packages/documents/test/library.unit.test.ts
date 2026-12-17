import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APPLICATION_PDF_TEMPLATE_CODES } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { findTemplate, LIBRARY, validateLibrary } from '../src/library/index.js';
import { checkTemplate } from '../src/template/check.js';
import type { DocumentTemplate } from '../src/template/types.js';

const SRC = fileURLToPath(new URL('../src', import.meta.url));

function placeholdersOf(html: string): string[] {
  return [...html.matchAll(/\{\{[^}]*\}\}/g)].map((match) => match[0]);
}

function filesOf(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'test-support' ? [] : filesOf(path);
    return entry.name.endsWith('.ts') ? [path] : [];
  });
}

describe('the library', () => {
  it('TC-R1-17-10 the library has the standard template at version 1', () => {
    expect(LIBRARY).toHaveLength(1);
    const [standard] = LIBRARY as [DocumentTemplate];
    expect(standard.code).toBe('application_pdf_standard');
    expect(standard.version).toBe(1);
    expect(standard.kind).toBe('application_pdf');
    for (const language of ['en', 'bn'] as const) {
      expect(checkTemplate({ kind: standard.kind, ...standard.texts[language] })).toEqual([]);
      expect(standard.texts[language].css).not.toContain('url(');
      expect(standard.texts[language].css).not.toContain('@import');
    }
    expect(placeholdersOf(standard.texts.bn.html)).toEqual(placeholdersOf(standard.texts.en.html));
    // Each row header of the tables is a row header for assistive technology (the a11y review).
    for (const language of ['en', 'bn'] as const) {
      const html = standard.texts[language].html;
      expect(html.match(/<th\b/g)?.length).toBeGreaterThan(0);
      expect(html.match(/<th scope="row">/g)?.length).toBe(html.match(/<th\b/g)?.length);
    }
    expect(standard.texts.en.css).toContain("'Public Sans', 'Noto Sans Bengali', sans-serif");
    expect(standard.texts.bn.css).toContain("'Noto Sans Bengali', 'Public Sans', sans-serif");

    expect(() => {
      validateLibrary(LIBRARY);
    }).not.toThrow();
    expect(() => {
      validateLibrary([standard, { ...standard }]);
    }).toThrow('duplicate_template');
    const bad: DocumentTemplate = {
      ...standard,
      code: 'other',
      texts: { en: { html: '<script></script>', css: '' }, bn: standard.texts.bn },
    };
    expect(() => {
      validateLibrary([standard, bad]);
    }).toThrow('invalid_template');
    for (const broken of [
      { ...standard, code: 'Bad-Code' },
      { ...standard, version: 0 },
      { ...standard, version: 1.5 },
    ]) {
      expect(() => {
        validateLibrary([broken]);
      }).toThrow('invalid_template');
    }
    try {
      validateLibrary([standard, bad]);
    } catch (error) {
      expect(String(error)).toContain('other');
      expect(String(error)).not.toContain('<script');
    }

    expect(() => {
      (standard.texts.en as { html: string }).html = '<p>x</p>';
    }).toThrow(TypeError);
    expect(() => {
      (LIBRARY as DocumentTemplate[]).push(standard);
    }).toThrow(TypeError);

    const v2: DocumentTemplate = { ...standard, version: 2 };
    expect(findTemplate('application_pdf', 'application_pdf_standard', [standard, v2])).toBe(v2);
    expect(findTemplate('application_pdf', 'application_pdf_standard', [v2, standard])).toBe(v2);
    expect(findTemplate('application_pdf', 'application_pdf_standard')).toBe(standard);
    expect(findTemplate('application_pdf', 'x_unknown')).toBeUndefined();

    const codes = LIBRARY.filter((item: { kind: string }) => item.kind === 'application_pdf').map(
      (item) => item.code,
    );
    // Each library code is a code that a drive file can name. R1-76: @prb/drives knows the code
    // application_pdf_legacy before the library has its template (plan Task 5). Plan Task 7 adds
    // the template; then the 2 lists are equal again and this test compares them as before.
    const pending = ['application_pdf_legacy'];
    expect([...new Set(codes), ...pending].sort()).toEqual(
      [...APPLICATION_PDF_TEMPLATE_CODES].sort(),
    );
  });

  it('TC-R1-17-11 one renderer serves all drives', () => {
    const files = filesOf(SRC);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const code of ['wbp_', 'kp_', 'cons_2024', 'si_202']) {
        expect(text, file).not.toContain(code);
      }
    }
  });
});
