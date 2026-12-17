// R1-76 (planner decision P3): the optional top-level key `formTitle` of a drive file, and the
// template code `application_pdf_legacy` that `templates.applicationPdf` can name.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APPLICATION_PDF_TEMPLATE_CODES, DEFAULT_APPLICATION_PDF_TEMPLATE } from '../src/limits.js';
import { loadDriveConfig, loadDriveConfigText } from '../src/loader.js';
import type { DriveConfigResult } from '../src/types.js';
import { setAt } from './support/edit.js';
import type { JsonObject } from './support/edit.js';
import { DRIVES_ROOT, driveText } from './support/files.js';

const FIXTURES = new URL('./fixtures/', import.meta.url);
const PATH = 'drives/test_min/v1.json';

/** The content hash of `drives/wbp_cons_2024/v1.json` before R1-76 (the value of its report). */
const WBP_CONS_2024_HASH = '4378fcb9bb43e52a2fade97fc0b680aadb20920c32aff46f762bc423fb92e889';

/** FT1: the form title of the test drive. */
const FT1 = 'APPLICATION FORM FOR THE POST OF CONSTABLES/LADY CONSTABLES IN KP 2026';

function fixtureText(): string {
  return readFileSync(new URL('minimal.json', FIXTURES), 'utf8');
}

function loadWith(change: (config: JsonObject) => void): DriveConfigResult {
  const config = JSON.parse(fixtureText()) as JsonObject;
  change(config);
  return loadDriveConfig(new TextEncoder().encode(JSON.stringify(config, null, 2)), PATH);
}

function errorsOf(result: DriveConfigResult): unknown[] {
  return result.ok ? [] : result.errors.map((e) => ({ path: e.path, code: e.code }));
}

/** The files `drives/<code>/v<n>.json` of the repository, as [code, file name]. */
function driveFiles(): [string, string][] {
  const files: [string, string][] = [];
  for (const entry of readdirSync(DRIVES_ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const name of readdirSync(new URL(`${entry.name}/`, DRIVES_ROOT))) {
      if (/^v[0-9]+\.json$/.test(name)) files.push([entry.name, name]);
    }
  }
  return files;
}

describe('R1-76 the drive-file key formTitle', () => {
  it('TC-R1-76-31 a file with no key formTitle loads and keeps its hash', () => {
    const fixture = loadDriveConfig(new TextEncoder().encode(fixtureText()), PATH);
    if (!fixture.ok) throw new Error(JSON.stringify(fixture.errors));
    expect('formTitle' in fixture.facts).toBe(false);
    expect(fixture.canonicalText).not.toContain('formTitle');
    expect(fixture.contentHash).toBe(
      readFileSync(new URL('minimal.sha256', FIXTURES), 'utf8').slice(0, 64),
    );
    const again = loadDriveConfigText(fixture.canonicalText);
    if (!again.ok) throw new Error(JSON.stringify(again.errors));
    expect(again.contentHash).toBe(fixture.contentHash);

    const committed = loadDriveConfigText(driveText('wbp_cons_2024'));
    if (!committed.ok) throw new Error(JSON.stringify(committed.errors));
    expect(committed.contentHash).toBe(WBP_CONS_2024_HASH);

    const files = driveFiles();
    expect(files.length).toBeGreaterThanOrEqual(7);
    for (const [code, name] of files) {
      const result = loadDriveConfigText(driveText(code, name));
      if (!result.ok) throw new Error(`${code}/${name}: ${JSON.stringify(result.errors)}`);
      const report = JSON.parse(driveText(code, name.replace('.json', '.report.json'))) as {
        contentHash: string;
      };
      expect(result.contentHash, `${code}/${name}`).toBe(report.contentHash);
      expect('formTitle' in result.facts, `${code}/${name}`).toBe(false);
    }
  });

  it('TC-R1-76-31 formTitle.en is the title of the legacy form', () => {
    const named = loadWith((c) => {
      setAt(c, 'formTitle', { en: FT1 });
    });
    expect(errorsOf(named)).toEqual([]);
    if (!named.ok) throw new Error('no facts');
    expect(named.facts.formTitle).toEqual({ en: FT1 });
    // The key is a part of the canonical text, so the hash changes.
    expect(named.canonicalText).toContain(`"formTitle":{"en":"${FT1}"}`);
    const again = loadDriveConfigText(named.canonicalText);
    if (!again.ok) throw new Error(JSON.stringify(again.errors));
    expect(again.facts.formTitle).toEqual({ en: FT1 });
    expect(again.contentHash).toBe(named.contentHash);
  });

  it('TC-R1-76-31 the limits and the wrong forms of formTitle', () => {
    const atLimit = loadWith((c) => {
      setAt(c, 'formTitle', { en: 'A'.repeat(200) });
    });
    expect(errorsOf(atLimit)).toEqual([]);
    // 200 Bengali letters of 1 code point each.
    const bengali = loadWith((c) => {
      setAt(c, 'formTitle', { en: 'ক'.repeat(200) });
    });
    expect(errorsOf(bengali)).toEqual([]);
    // 200 code points of 2 UTF-16 units each.
    const astral = loadWith((c) => {
      setAt(c, 'formTitle', { en: '\u{1D400}'.repeat(200) });
    });
    expect(errorsOf(astral)).toEqual([]);

    const cases: [unknown, unknown[]][] = [
      [{ en: 'A'.repeat(201) }, [{ path: 'formTitle.en', code: 'too_long' }]],
      [{ en: '\u{1D400}'.repeat(201) }, [{ path: 'formTitle.en', code: 'too_long' }]],
      [{ en: '' }, [{ path: 'formTitle.en', code: 'invalid_value' }]],
      [{ en: ' X ' }, [{ path: 'formTitle.en', code: 'invalid_value' }]],
      [{ en: 1 }, [{ path: 'formTitle.en', code: 'invalid_value' }]],
      [{ en: null }, [{ path: 'formTitle.en', code: 'invalid_value' }]],
      [{ en: FT1, bn: 'x' }, [{ path: 'formTitle.bn', code: 'unknown_key' }]],
      [{}, [{ path: 'formTitle.en', code: 'missing' }]],
      ['x', [{ path: 'formTitle', code: 'invalid_value' }]],
      [[], [{ path: 'formTitle', code: 'invalid_value' }]],
      [null, [{ path: 'formTitle', code: 'invalid_value' }]],
    ];
    for (const [value, expected] of cases) {
      const result = loadWith((c) => {
        setAt(c, 'formTitle', value as JsonObject);
      });
      expect(errorsOf(result), JSON.stringify(value)).toEqual(expected);
    }
    const tooLong = loadWith((c) => {
      setAt(c, 'formTitle', { en: 'A'.repeat(201) });
    });
    expect(tooLong.ok ? [] : tooLong.errors.map((e) => e.params)).toEqual([{ max: 200 }]);
  });
});

describe('R1-76 the template code application_pdf_legacy', () => {
  it('TC-R1-76-17 templates.applicationPdf can name application_pdf_legacy', () => {
    expect([...APPLICATION_PDF_TEMPLATE_CODES]).toEqual([
      'application_pdf_standard',
      'application_pdf_legacy',
    ]);
    expect(DEFAULT_APPLICATION_PDF_TEMPLATE).toBe('application_pdf_standard');
    const named = loadWith((c) => {
      setAt(c, 'templates', { applicationPdf: 'application_pdf_legacy' });
      setAt(c, 'formTitle', { en: FT1 });
    });
    expect(errorsOf(named)).toEqual([]);
    expect(named.ok && named.facts.templates).toEqual({ applicationPdf: 'application_pdf_legacy' });
    expect(named.ok && named.facts.formTitle).toEqual({ en: FT1 });
  });
});
