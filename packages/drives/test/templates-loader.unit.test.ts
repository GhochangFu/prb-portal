// R1-17 (lead decision L4): the optional top-level key `templates` of a drive file. The value of
// `templates.applicationPdf` is a code of the template library (planner decision P3).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadDriveConfig, loadDriveConfigText } from '../src/loader.js';
import type { DriveConfigResult } from '../src/types.js';
import { setAt } from './support/edit.js';
import type { JsonObject } from './support/edit.js';
import { driveText } from './support/files.js';

const FIXTURES = new URL('./fixtures/', import.meta.url);
const PATH = 'drives/test_min/v1.json';

/** The content hash of `drives/wbp_cons_2024/v1.json` before R1-17 (the value of its report). */
const WBP_CONS_2024_HASH = '4378fcb9bb43e52a2fade97fc0b680aadb20920c32aff46f762bc423fb92e889';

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

describe('R1-17 the drive-file key templates', () => {
  it('TC-R1-17-11 a file with no key templates loads and keeps its hash', () => {
    const fixture = loadDriveConfig(new TextEncoder().encode(fixtureText()), PATH);
    if (!fixture.ok) throw new Error(JSON.stringify(fixture.errors));
    expect(fixture.facts.templates).toBeUndefined();
    expect('templates' in fixture.facts).toBe(false);
    const again = loadDriveConfigText(fixture.canonicalText);
    if (!again.ok) throw new Error(JSON.stringify(again.errors));
    expect(again.canonicalText).toBe(fixture.canonicalText);
    expect(again.contentHash).toBe(fixture.contentHash);
    expect(fixture.contentHash).toBe(
      readFileSync(new URL('minimal.sha256', FIXTURES), 'utf8').slice(0, 64),
    );

    const committed = loadDriveConfigText(driveText('wbp_cons_2024'));
    if (!committed.ok) throw new Error(JSON.stringify(committed.errors));
    expect(committed.contentHash).toBe(WBP_CONS_2024_HASH);
    expect(committed.facts.templates).toBeUndefined();
  });

  it('TC-R1-17-11 templates.applicationPdf names a library code', () => {
    const named = loadWith((c) => {
      setAt(c, 'templates', { applicationPdf: 'application_pdf_standard' });
    });
    expect(errorsOf(named)).toEqual([]);
    expect(named.ok && named.facts.templates).toEqual({
      applicationPdf: 'application_pdf_standard',
    });
    // The key is a part of the canonical text, so the hash changes.
    expect(named.ok && named.canonicalText).toContain(
      '"templates":{"applicationPdf":"application_pdf_standard"}',
    );

    const empty = loadWith((c) => {
      setAt(c, 'templates', {});
    });
    expect(errorsOf(empty)).toEqual([]);
    expect(empty.ok && empty.facts.templates).toEqual({});
  });

  it('TC-R1-17-11 an unknown code is a check error', () => {
    const result = loadWith((c) => {
      setAt(c, 'templates', { applicationPdf: 'x_unknown' });
    });
    expect(errorsOf(result)).toEqual([
      { path: 'templates.applicationPdf', code: 'unknown_template' },
    ]);
  });

  it('TC-R1-17-11 a wrong form is a check error', () => {
    const pdfCases: [unknown, string][] = [
      [1, 'invalid_value'],
      [null, 'invalid_value'],
      ['', 'unknown_template'],
      [{}, 'invalid_value'],
    ];
    for (const [value, code] of pdfCases) {
      const result = loadWith((c) => {
        setAt(c, 'templates', { applicationPdf: value });
      });
      expect(errorsOf(result), JSON.stringify(value)).toEqual([
        { path: 'templates.applicationPdf', code },
      ]);
    }
    for (const value of [[], 'x', null]) {
      const result = loadWith((c) => {
        setAt(c, 'templates', value);
      });
      expect(errorsOf(result), JSON.stringify(value)).toEqual([
        { path: 'templates', code: 'invalid_value' },
      ]);
    }
    const extra = loadWith((c) => {
      setAt(c, 'templates', { applicationPdf: 'application_pdf_standard', admitCard: 'x' });
    });
    expect(errorsOf(extra)).toEqual([{ path: 'templates.admitCard', code: 'unknown_key' }]);
  });

  it('TC-R1-17-50 the drive file has no key shortName', () => {
    const result = loadWith((c) => {
      setAt(c, 'shortName', 'WBP Cons 2024');
    });
    expect(errorsOf(result)).toEqual([{ path: 'shortName', code: 'unknown_key' }]);
  });
});
