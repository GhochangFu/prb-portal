// The check and the warnings of a draft (R1-108): the loader and the runner of `record`. No
// database: the area codes come from the masters file of the repository.
import { readFileSync } from 'node:fs';
import { canonicalText, encodeUtf8, runDrive } from '@prb/drives';
import type { AreaCodes, Json, RunnerReport } from '@prb/drives';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkDraft, draftWarnings } from '../src/draft/check.js';
import { acceptedCandidates, changedResults } from '../src/draft/results.js';
import { draftBasic, startTexts } from '../src/draft/tree.js';
import type { DraftCheckResult } from '../src/draft/types.js';
import { DEFAULT_MASTERS_FILE, readAreaCodes } from '../src/files.js';
import { SEAT_DRIVE, seatMatrixEdit } from '../src/test-support/index.js';
import { changed, feesOf, fullFee, objectOf, post, posts, sourceOf } from './support/draft.js';
import type { PostInput, SourceTexts } from './support/draft.js';
import { candidateText, longPdf } from './support/trees.js';
import type { JsonObject } from './support/trees.js';

const CODE = 'kp_cons_2027';
const EFR_FIXTURE = new URL('../../drives/test/fixtures/efr_test/v1.json', import.meta.url);

let r: SourceTexts;
let areaCodes: AreaCodes;
let d1: { config: string; candidates: string };

beforeAll(async () => {
  r = await sourceOf('kp_cons_2024');
  const codes = await readAreaCodes(DEFAULT_MASTERS_FILE);
  if (codes === null) {
    throw new Error('no masters file');
  }
  areaCodes = codes;
  d1 = startTexts(r, { driveCode: CODE, version: 1 });
});

/** The check of D1 with another configuration text. */
function check(config: string, more: Partial<Parameters<typeof checkDraft>[0]> = {}) {
  return checkDraft({
    driveCode: CODE,
    version: 1,
    config,
    candidates: d1.candidates,
    openPoints: r.openPoints,
    areaCodes,
    source: r,
    ...more,
  });
}

/** `runDrive` on the same bytes, as `drive-config check` runs it. */
function reportOf(config: string): RunnerReport {
  return runDrive({
    configPath: `${CODE}/v1.json`,
    config: encodeUtf8(config),
    candidates: encodeUtf8(d1.candidates),
    openPoints: r.openPoints === null ? null : encodeUtf8(r.openPoints),
    areaCodes,
  });
}

/** `path: code` of each error. */
const found = (result: DraftCheckResult) =>
  result.errors.map((error) => `${error.path}: ${error.code}`);
const pathsOf = (result: DraftCheckResult) => result.errors.map((error) => error.path);

function withNames(nameEn: string, nameBn: string, advertisementNo: string) {
  return check(changed(d1.config, { part: 'names', nameEn, nameBn, advertisementNo }, r));
}

function withDates(config: string, opensAt: string, closesAt: string, ageReferenceDate?: string) {
  return changed(
    config,
    {
      part: 'dates',
      opensAt,
      closesAt,
      ageReferenceDate: ageReferenceDate ?? draftBasic(config).ageReferenceDate,
    },
    r,
  );
}

describe('the check of a draft', () => {
  it('TC-R1-108-40 (check) a new draft passes', () => {
    const result = check(d1.config);
    expect(result).toStrictEqual({
      status: 'passed',
      contentHash: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
      errors: [],
      candidates: { total: 195, passed: 195, failed: 0, gaps: 0 },
    });
    expect(result.contentHash).toBe(reportOf(d1.config).contentHash);
  });

  it('TC-R1-108-41 (check) a new date and a new fee change the results', () => {
    const { opensAt, closesAt } = draftBasic(d1.config);
    const copies = [
      [withDates(d1.config, opensAt, closesAt, '2027-01-01'), 146],
      [changed(d1.config, fullFee(draftBasic(d1.config), 16000), r), 150],
    ] as const;
    for (const [config, failed] of copies) {
      const result = check(config);
      expect(result).toMatchObject({ status: 'failed', errors: [] });
      expect(result.candidates).toStrictEqual({
        total: 195,
        passed: 195 - failed,
        failed,
        gaps: 0,
      });
      const report = reportOf(config);
      expect(report.status).toBe('failed');
      expect(result.candidates).toMatchObject({ total: report.total, failed: report.failed });
      expect(result.contentHash).toBe(report.contentHash);
    }
  });

  it('TC-R1-108-42 (check) a PDF text that is too long for the layout', () => {
    const tree = objectOf(d1.config);
    longPdf(tree);
    const config = canonicalText(tree as Json);
    expect(reportOf(config).status).not.toBe('invalid_config');
    const result = check(config);
    expect(result).toMatchObject({
      status: 'invalid_config',
      contentHash: null,
      candidates: { total: 0, passed: 0, failed: 0, gaps: 0 },
    });
    expect(found(result)).toStrictEqual(['pdf: legacy_layout_overflow']);
    expect(result.errors[0]?.source).toBe('config');
  });

  it('TC-R1-108-43 (check) the area codes come from the caller', () => {
    const tree = JSON.parse(readFileSync(EFR_FIXTURE, 'utf8')) as JsonObject;
    const areas = (tree.rules as JsonObject).profileAreas as JsonObject[];
    areas[0] = { ...areas[0], districts: ['1'] };
    const values = {
      birth_date: '2000-06-15',
      gender: 'M',
      category: 'G',
      domicile_state: '36',
      bengali: false,
      hill_area: true,
    };
    const expected = {
      overall: 'eligible',
      ageResult: 'meets',
      bandId: 'all',
      fee: { rowId: 'no_fee', online: 0 },
    };
    const draft = {
      driveCode: 'efr_test',
      candidates: candidateText('efr_test', 1, [{ id: 'c-hill', values, expected }], {
        gapFields: [],
      }),
    };
    const config = canonicalText(tree as Json);
    const without = new Set([...areaCodes.districts].filter((code) => code !== '1'));
    const refused = check(config, { ...draft, areaCodes: { ...areaCodes, districts: without } });
    expect(refused.errors).toStrictEqual([
      {
        source: 'config',
        path: 'rules.profileAreas[0].districts[0]',
        code: 'unknown_code',
        params: { value: '1' },
      },
    ]);
    expect(check(config, draft)).toMatchObject({ status: 'passed', errors: [] });
  });

  it('TC-R1-108-101 (check) an amount with no test is a changed result', () => {
    const esahaj = (config: string, enabled: boolean, chargePaise: number) =>
      changed(config, { ...feesOf(draftBasic(config)), esahaj: { enabled, chargePaise } }, r);
    const input = (config: string) => ({
      driveCode: CODE,
      version: 1,
      config,
      candidates: d1.candidates,
      openPoints: r.openPoints,
      areaCodes,
      source: r,
    });
    const off = esahaj(d1.config, false, 2300);
    const ids = (changedResults(input(off)).changed ?? []).map(({ id }) => id);
    const accepted = acceptedCandidates(input(off), ids);
    if (!accepted.ok) {
      throw new Error(accepted.code);
    }
    const { candidates } = accepted;
    expect(check(off, { candidates }).status).toBe('passed');

    const on = esahaj(off, true, 3000);
    const result = check(on, { candidates });
    expect(result).toStrictEqual({
      status: 'failed',
      contentHash: reportOf(on).contentHash,
      errors: [],
      candidates: { total: 195, passed: 2, failed: 193, gaps: 0 },
    });
  });

  it('a fault in the candidate file and in the open points', () => {
    const candidates = check(d1.config, { candidates: r.candidates });
    expect(candidates).toMatchObject({
      status: 'invalid_file',
      candidates: { total: 0, passed: 0, failed: 0, gaps: 0 },
    });
    expect(candidates.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(candidates.errors.map(({ source, path }) => [source, path])).toStrictEqual([
      ['candidates', 'driveCode'],
    ]);

    const points = check(d1.config, { openPoints: '{"formatVersion":2,"points":[]}' });
    expect(points.status).toBe('invalid_file');
    expect(points.errors.length).toBeGreaterThan(0);
    for (const error of points.errors) {
      expect(error.source).toBe('openPoints');
      expect(error.path).toMatch(/^openPoints(\.|$)/);
    }

    // The key `openPoints` of the candidate file is an error of the candidate file.
    const key = JSON.stringify({ ...objectOf(d1.candidates), openPoints: 1 });
    const both = check(d1.config, { candidates: key });
    expect(both.errors.map(({ source, path }) => [source, path])).toStrictEqual([
      ['candidates', 'openPoints'],
    ]);
  });

  it('the parameters are numbers and short texts only', () => {
    const config = changed(d1.config, posts(post(null, 'a'), post(null, 'a')), r);
    for (const error of [
      ...check(config).errors,
      ...withNames('n'.repeat(201), '', 'x'.repeat(65)).errors,
    ]) {
      for (const value of Object.values(error.params)) {
        expect(['number', 'string']).toContain(typeof value);
        expect(String(value).length).toBeLessThanOrEqual(64);
      }
    }
  });
});

describe('the loader errors of the basic data', () => {
  it('TC-R1-108-28 (check) names and advertisement number', () => {
    expect(withNames('n'.repeat(200), 'ক', 'a'.repeat(64)).errors).toStrictEqual([]);
    expect(withNames('N', 'ক', 'KPC/2027.A_1-2').errors).toStrictEqual([]);
    expect(found(withNames('n'.repeat(201), 'ক', 'A'))).toStrictEqual(['names.en: too_long']);
    expect(found(withNames('N', '', 'A'))).toStrictEqual(['names.bn: missing_label']);
    expect(found(withNames('N', 'ক', 'a'.repeat(65)))).toStrictEqual(['advertisementNo: too_long']);
    for (const no of ['KPC 2027', '']) {
      expect(pathsOf(withNames('N', 'ক', no))).toStrictEqual(['advertisementNo']);
    }
  });

  it('TC-R1-108-29 (check) no not_nfc', () => {
    expect(withNames('N', ' \u09DF ', 'A').errors).toStrictEqual([]);
    const config = changed(
      d1.config,
      posts({ ...post(null, 'si'), nameBn: '\u0995\u09C7\u09BE' }),
      r,
    );
    expect(check(config).errors).toStrictEqual([]);
  });

  it('TC-R1-108-30 (check) the opening and the closing time', () => {
    const opensAt = '2027-03-01T00:00:01+05:30';
    const errorsOf = (closesAt: string) => found(check(withDates(d1.config, opensAt, closesAt)));
    expect(errorsOf(opensAt)).toContain('closesAt: closes_before_opens');
    for (const closesAt of ['2027-03-01T00:00:02+05:30', '2027-03-31T23:59:59+05:30']) {
      const errors = errorsOf(closesAt);
      expect(errors.filter((error) => error.startsWith('closesAt:'))).toStrictEqual([]);
      expect(errors).toContain('editWindow.opensAt: edit_before_close');
      expect(draftBasic(withDates(d1.config, opensAt, closesAt))).toMatchObject({
        opensAt,
        closesAt,
      });
    }
  });

  it('TC-R1-108-31 (check) the edit window', () => {
    const march = withDates(d1.config, '2027-03-01T00:00:01+05:30', '2027-03-31T23:59:59+05:30');
    const errorsOf = (opensAt: string, closesAt: string, maxEdits: number | null) =>
      check(changed(march, { part: 'editWindow', editWindow: { opensAt, closesAt, maxEdits } }, r));
    const open = '2027-04-01T00:00:00+05:30';
    const close = '2027-04-07T23:59:59+05:30';
    expect(found(errorsOf('2027-03-31T23:59:59+05:30', close, 1))).toStrictEqual([
      'editWindow.opensAt: edit_before_close',
    ]);
    expect(errorsOf(open, close, 1).errors).toStrictEqual([]);
    expect(found(errorsOf(open, open, 1))).toStrictEqual([
      'editWindow.closesAt: closes_before_opens',
    ]);
    expect(errorsOf(open, close, 10).errors).toStrictEqual([]);
    for (const maxEdits of [0, 11, null, 1.5]) {
      expect(pathsOf(errorsOf(open, close, maxEdits))).toStrictEqual(['editWindow.maxEdits']);
    }
  });

  it('TC-R1-108-33 (check) the age reference date', () => {
    const { opensAt, closesAt } = draftBasic(d1.config);
    const errorsOf = (date: string) => check(withDates(d1.config, opensAt, closesAt, date));
    for (const date of ['2027-01-01', '2028-02-29']) {
      expect(errorsOf(date).errors).toStrictEqual([]);
    }
    for (const date of ['2027-02-29', '']) {
      const result = errorsOf(date);
      expect(pathsOf(result)).toContain('ageReferenceDate');
      expect(found(result).join()).not.toContain('reference_date_mismatch');
    }
  });

  it('TC-R1-108-34 (check) the posts', () => {
    const errorsOf = (...rows: PostInput[]) => check(changed(d1.config, posts(...rows), r));
    const many = (count: number) =>
      Array.from({ length: count }, (_, index) => post(null, `p${String(index)}`));
    const si = {
      from: null,
      code: 'si',
      nameEn: 'Sub-Inspector',
      nameBn: 'সাব-ইন্সপেক্টর',
      total: 100,
    };
    const good = [
      [si],
      many(50),
      [post(null, 'a'.repeat(32))],
      [post(null, 'si', 0)],
      [post(null, 'si', 1_000_000)],
    ];
    for (const rows of good) {
      expect(errorsOf(...rows).errors).toStrictEqual([]);
    }
    expect(pathsOf(errorsOf(...many(51)))).toStrictEqual(['posts']);
    expect(found(errorsOf(si, si))).toStrictEqual(['posts[1].code: duplicate_code']);
    expect(pathsOf(errorsOf(post(null, ''), post(null, '')))).toEqual(
      expect.arrayContaining(['posts[0].code', 'posts[1].code']),
    );
    for (const code of ['a'.repeat(33), 's-i']) {
      expect(pathsOf(errorsOf(si, post(null, code)))).toStrictEqual(['posts[1].code']);
    }
    for (const total of [1_000_001, -1, 1.5, null]) {
      expect(pathsOf(errorsOf(si, post(null, 'lsi', total)))).toStrictEqual(['posts[1].total']);
    }
    for (const code of ['si', '']) {
      const same = changed(d1.config, posts(post(null, code), post(null, code)), r);
      const fixed = changed(same, posts(post(0, 'si'), post(1, 'lsi')), r);
      expect(check(fixed).errors).toStrictEqual([]);
    }
  });

  it('TC-R1-108-36 (check) a new total of a post with a matrix', async () => {
    const s1 = await sourceOf(SEAT_DRIVE, seatMatrixEdit);
    const start = startTexts(s1, { driveCode: 'kp_si_2027', version: 1 });
    const errorsOf = (...rows: PostInput[]) =>
      check(changed(start.config, posts(...rows), s1), {
        driveCode: 'kp_si_2027',
        candidates: start.candidates,
        source: s1,
      });
    expect(errorsOf(post(0, 'si', 100), post(1, 'wsi', 20)).errors).toStrictEqual([]);
    expect(errorsOf(post(0, 'si', 101), post(1, 'lsi', 20)).errors).toStrictEqual([
      {
        source: 'config',
        path: 'seatMatrix.posts[0].vertical',
        code: 'seat_total_mismatch',
        params: { expected: 101, actual: 100 },
      },
    ]);
  });

  it('TC-R1-108-39 (check) never esahaj_channel_mismatch', () => {
    for (const esahaj of [
      { enabled: true, chargePaise: 2500 },
      { enabled: false, chargePaise: 2300 },
    ]) {
      const change = { ...feesOf(draftBasic(d1.config)), esahaj };
      expect(check(changed(d1.config, change, r)).errors).toStrictEqual([]);
    }
  });
});

describe('the warnings of a draft', () => {
  const now = new Date('2026-12-24T06:00:00.000Z');

  it('TC-R1-108-52 (warnings) new dates, old dates, no source', () => {
    const { closesAt, opensAt } = draftBasic(d1.config);
    const next = withDates(
      d1.config,
      '2027-03-01T00:00:01+05:30',
      '2027-03-31T23:59:59+05:30',
      '2027-01-01',
    );
    const warnings = (config: string, sourceContent = r.content, at = now) =>
      draftWarnings({ config, sourceContent, now: at });
    expect(warnings(next)).toStrictEqual(['edit_window_no_fields', 'source_years']);
    expect(warnings(d1.config)).toStrictEqual(['closes_in_past', 'edit_window_no_fields']);
    for (const text of ['x', '5', '[]']) {
      expect(warnings(next, text)).toStrictEqual(['edit_window_no_fields']);
    }
    // Only 1 of the 2 dates is new.
    expect(warnings(withDates(d1.config, opensAt, closesAt, '2027-01-01'))).toContain(
      'source_years',
    );
    // The closing time itself is not in the past.
    expect(warnings(d1.config, r.content, new Date(closesAt))).not.toContain('closes_in_past');
  });

  it('TC-R1-108-52 (warnings) a window with a field, no window, a wrong time', () => {
    const tree = objectOf(d1.config);
    (tree.editWindow as JsonObject).fields = ['category'];
    tree.closesAt = '2024-02-30T00:00:00+05:30';
    const input = { sourceContent: r.content, now };
    expect(draftWarnings({ ...input, config: JSON.stringify(tree) })).toStrictEqual([]);
    const none = changed(d1.config, { part: 'editWindow', editWindow: null }, r);
    expect(draftWarnings({ ...input, config: none })).toStrictEqual(['closes_in_past']);
  });
});
