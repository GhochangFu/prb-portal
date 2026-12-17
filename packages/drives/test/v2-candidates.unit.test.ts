// R1-61 Task 6 (P15): the test candidates of the `v2` files. The `v2` set is the `v1` set with
// the new required values, plus the `lf-` candidates for the errors of TC-R1-61-72 to -74.
import { describe, expect, it } from 'vitest';
import { reportText } from '../src/index.js';
import { candidateFileText } from './acceptance/build-candidates.js';
import type { CandidateSource } from './acceptance/build-candidates.js';
import { committedCandidates, reportOf } from './acceptance/committed.js';
import { driveBytes, driveText } from './support/files.js';

type Values = CandidateSource['values'];

const CONSTABLE = ['kp_cons_2024', 'wbp_cons_2024'];
const CODES = ['kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'];

/** The keys of `expected` that do not change from `v1` to `v2` (TC-R1-61-76). */
const SAME_KEYS = [
  'overall',
  'ageResult',
  'bandId',
  'limits',
  'failedRules',
  'fee',
  'requiredDocuments',
];

/** The values that `v2` adds to a `v1` candidate (typed from TC-R1-61-76). */
function added(code: string, values: Values): Values {
  const more: Values = { govt_employed: false, criminal_case: false };
  if (CONSTABLE.includes(code) && values.msp === true) {
    more.msp_area = 'national';
    more.msp_discipline = 'kabaddi';
  }
  if (CONSTABLE.includes(code) && values.nco === true) {
    more.nco_registration_no = 'REG123';
  }
  return more;
}

/** A v1 list of visible or required fields with the 2 new fields that a v1 candidate shows. */
function withNewFields(list: unknown): unknown {
  if (!Array.isArray(list)) {
    return list;
  }
  const copy = [...(list as string[])];
  copy.splice(copy.indexOf('ews') + 1, 0, 'govt_employed', 'criminal_case');
  return copy;
}

const A201 = 'অ'.repeat(201);

/** The `lf-` candidates of each drive and their exact field errors (TC-R1-61-72 to -74). */
const LF: Record<string, [string, Values, unknown[]][]> = {
  constable: [
    [
      'lf-msp-01',
      { msp: true, msp_from: '2021-01-01', msp_to: '2024-01-01' },
      [
        { path: 'values.msp_area', code: 'required' },
        { path: 'values.msp_discipline', code: 'required' },
      ],
    ],
    [
      'lf-msp-02',
      {
        msp: true,
        msp_from: '2021-01-01',
        msp_to: '2024-01-01',
        msp_area: 'chess',
        msp_discipline: 'kabaddi',
      },
      [{ path: 'values.msp_area', code: 'not_in_list' }],
    ],
    [
      'lf-nco-01',
      { nco: true, nco_registration_no: 'A'.repeat(31) },
      [{ path: 'values.nco_registration_no', code: 'too_long', params: { max: 30 } }],
    ],
    ['lf-nco-02', { nco: true }, [{ path: 'values.nco_registration_no', code: 'required' }]],
  ],
  all: [
    [
      'lf-gov-01',
      { govt_employed: true, govt_organisation: A201 },
      [{ path: 'values.govt_organisation', code: 'too_long', params: { max: 200 } }],
    ],
    ['lf-gov-02', {}, [{ path: 'values.govt_employed', code: 'required' }]],
    ['lf-cri-01', {}, [{ path: 'values.criminal_case', code: 'required' }]],
    ['lf-cri-02', { criminal_case: 'yes' }, [{ path: 'values.criminal_case', code: 'wrong_type' }]],
  ],
};

/** The key that an `lf-` candidate leaves out of its values. */
const LEFT_OUT: Record<string, string> = {
  'lf-gov-02': 'govt_employed',
  'lf-cri-01': 'criminal_case',
};

function lfOf(code: string): [string, Values, unknown[]][] {
  return [...(CONSTABLE.includes(code) ? (LF.constable ?? []) : []), ...(LF.all ?? [])];
}

function byId(list: CandidateSource[]): Map<string, CandidateSource> {
  return new Map(list.map((candidate) => [candidate.id, candidate]));
}

describe('TC-R1-61-76 the test candidates of v2', () => {
  it.each(CODES)('TC-R1-61-76 %s: each v1 candidate is in v2 with the new values', (code) => {
    const old = committedCandidates(code, 1);
    const fresh = byId(committedCandidates(code, 2));
    expect(old.length).toBeGreaterThan(100);
    for (const candidate of old) {
      const next = fresh.get(candidate.id);
      expect(next, candidate.id).toBeDefined();
      if (next === undefined) {
        continue;
      }
      expect(next.values, candidate.id).toStrictEqual({
        ...candidate.values,
        ...added(code, candidate.values),
      });
      expect(next.note, candidate.id).toBe(candidate.note);
      expect(next.legacy, candidate.id).toStrictEqual(candidate.legacy);
      expect(next.openPoint, candidate.id).toBe(candidate.openPoint);
      for (const key of SAME_KEYS) {
        expect(next.expected[key], `${candidate.id} ${key}`).toStrictEqual(candidate.expected[key]);
      }
      for (const key of ['visibleFields', 'requiredFields']) {
        expect(next.expected[key], `${candidate.id} ${key}`).toStrictEqual(
          withNewFields(candidate.expected[key]),
        );
      }
    }
  });

  it.each(CODES)('TC-R1-61-76 %s: the lf- candidates have their exact field errors', (code) => {
    const fresh = committedCandidates(code, 2);
    const old = new Set(committedCandidates(code, 1).map((candidate) => candidate.id));
    const extra = fresh.filter((candidate) => !old.has(candidate.id));
    const cases = lfOf(code);
    expect(extra.map((candidate) => candidate.id)).toStrictEqual(cases.map(([id]) => id));
    for (const [id, change, fieldErrors] of cases) {
      const candidate = extra.find((entry) => entry.id === id) as CandidateSource;
      expect(candidate.expected.fieldErrors, id).toStrictEqual(fieldErrors);
      expect(candidate.expected.overall, id).toBe('eligible');
      for (const [key, value] of Object.entries(change)) {
        expect(candidate.values[key], `${id} ${key}`).toBe(value);
      }
      const left = LEFT_OUT[id];
      if (left !== undefined) {
        expect(candidate.values, id).not.toHaveProperty(left);
      }
    }
  });

  it.each(CODES)('TC-R1-61-76 %s: the run of the v2 set passes', (code) => {
    const report = reportOf(code, driveBytes(code, 'v2.candidates.json'), 2);
    expect(report.status).toBe('passed');
    expect(report.version).toBe(2);
    expect(report.mismatches).toStrictEqual([]);
    expect(report.gaps).toStrictEqual([]);
    expect(report.failed).toBe(0);
    expect(reportText(report)).toBe(driveText(code, 'v2.report.json'));
  });

  it.each(CODES)('TC-R1-61-76 %s: the committed candidate files are the built files', (code) => {
    expect(driveText(code, 'v2.candidates.json')).toBe(candidateFileText(code, 2));
    expect(driveText(code, 'v1.candidates.json')).toBe(candidateFileText(code, 1));
    expect(driveText(code, 'v1.candidates.json')).toBe(candidateFileText(code));
  });
});
