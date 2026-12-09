// Owner decision O4 (2026-12-08, PR #36): the service claim of a civic volunteer (C), a Home Guard
// (H) or an NVF member (V) uses the legacy whole-years rule. The service is its whole years only;
// the age after service is the age in whole years on the reference date minus those years.
// Owner rule O4 "normal band wins" (2026-12-09): a birth date inside the normal band of the
// category and gender meets the age rule whatever the service claim; a service band only extends
// the upper age limit. So the service checks of TC-93 use birth dates outside the normal band.
import { describe, expect, it } from 'vitest';
import { evaluateCandidate, loadDriveConfig } from '../../src/index.js';
import type { CandidateResult } from '../../src/index.js';
import type { RuleConfig } from '@prb/rules';
import { driveBytes, drivePath } from '../support/files.js';
import { DRIVE_CODE, baseValues } from './tables/base.js';
import type { Exam, Values } from './tables/base.js';

function rulesOf(exam: Exam): RuleConfig {
  const code = DRIVE_CODE[exam];
  const loaded = loadDriveConfig(driveBytes(code), drivePath(code));
  if (!loaded.ok) {
    throw new Error(`the committed file of ${code} does not load`);
  }
  return loaded.rules;
}

function run(exam: Exam, values: Values): CandidateResult {
  return evaluateCandidate(rulesOf(exam), 'test', { ...baseValues(exam), ...values });
}

function ruleOf(result: CandidateResult, ruleId: string) {
  return result.rules.find((rule) => rule.ruleId === ruleId);
}

describe('TC-R1-10-93 the engine ignores the months and the days of the service (O4)', () => {
  // Each birth date is outside the normal band (exam 32 G: 30 years; exam 34 A: 33 years; reference
  // 2024-01-01) and inside the service band. Exam 32 has no V option, and its H bands end where its
  // normal bands end, so exam 32 is tested with C.
  const cases: [string, Exam, Values][] = [
    [
      'exam 32, C, G, M',
      32,
      { service_group: 'C', category: 'G', gender: 'M', birth_date: '1990-01-01' },
    ],
    [
      'exam 34, C, A, F',
      34,
      { service_group: 'C', category: 'A', gender: 'F', birth_date: '1989-06-15' },
    ],
    [
      'exam 34, H, A, F',
      34,
      { service_group: 'H', category: 'A', gender: 'F', birth_date: '1989-06-15' },
    ],
    [
      'exam 34, V, A, F',
      34,
      { service_group: 'V', category: 'A', gender: 'F', birth_date: '1989-06-15' },
    ],
  ];

  it.each(cases)('%s: service 3/11/29 and 3/0/0 give eligible', (_n, exam, v) => {
    const person = { ...v, domicile_state: '36' };
    const long = run(exam, { ...person, service_years: 3, service_months: 11, service_days: 29 });
    const whole = run(exam, { ...person, service_years: 3, service_months: 0, service_days: 0 });
    for (const result of [long, whole]) {
      expect(result.overall).toBe('eligible');
      expect(ruleOf(result, 'min_service')).toStrictEqual({
        ruleId: 'min_service',
        outcome: 'meets',
        limits: { years: 3, months: 0, days: 0 },
      });
      expect(ruleOf(result, 'min_age_after_service')).toStrictEqual({
        ruleId: 'min_age_after_service',
        outcome: 'meets',
        limits: { minYears: 18, bornOnOrBefore: '2003-01-01' },
      });
    }
    expect(long.rules).toStrictEqual(whole.rules);
  });

  it.each(cases)(
    '%s: service 2/11/29 is 2 whole years: min_service does not meet',
    (_n, exam, v) => {
      const result = run(exam, {
        ...v,
        domicile_state: '36',
        service_years: 2,
        service_months: 11,
        service_days: 29,
      });
      expect(result.overall).toBe('not_eligible');
      expect(result.failedRules).toStrictEqual(['min_service']);
    },
  );
});

describe('TC-R1-10-94 inside the normal band the service claim does not change the result', () => {
  // For each category and gender, the first and the last birth date of the normal band (the band
  // of service group N). A candidate with a service claim of 0 years and the same birth date gets
  // the normal band: the age rule meets and no service rule applies (owner rule O4, 2026-12-09).
  const groups: [Exam, string[]][] = [
    [32, ['E', 'H', 'C']],
    [34, ['E', 'H', 'C', 'V']],
  ];

  it.each(groups)('exam %i, service groups %j', (exam, serviceGroups) => {
    let checked = 0;
    for (const category of ['G', 'A', 'B', 'O', 'C', 'T']) {
      for (const gender of ['M', 'F', 'T']) {
        const person = { category, gender, domicile_state: '36' };
        const normal = run(exam, { ...person, service_group: 'N', birth_date: '2000-01-01' });
        const limits = normal.limits as { bornOnOrAfter: string; bornOnOrBefore: string };
        for (const birth of [limits.bornOnOrAfter, limits.bornOnOrBefore]) {
          for (const group of serviceGroups) {
            const label = `${group} ${category} ${gender} ${birth}`;
            const result = run(exam, {
              ...person,
              service_group: group,
              birth_date: birth,
              service_years: 0,
              service_months: 0,
              service_days: 0,
            });
            expect(result.ageResult, label).toBe('meets');
            const ruleIds = result.rules.map((rule) => rule.ruleId);
            expect(ruleIds, label).not.toContain('min_service');
            expect(ruleIds, label).not.toContain('min_age_after_service');
            if (group === 'E') {
              expect(result.bandId, label).toBe('ex');
            } else {
              // E (ex-servicemen) has its own band of 40 years without service rules.
              expect(result.bandId, label).toBe(normal.bandId);
              expect(result.limits, label).toStrictEqual(normal.limits);
            }
            checked += 1;
          }
        }
      }
    }
    // 6 categories x 3 genders x 2 birth dates x the service groups: 108 (exam 32), 144 (exam 34).
    expect(checked).toBe(exam === 32 ? 108 : 144);
  });
});

describe('TC-R1-10-96 the normal band wins over a service band (owner rule O4, 2026-12-09)', () => {
  // Reference 2024-01-01 for both drives. Expected values typed from the owner's cases.
  it('exam 32, H, G, M, age 25, service 2: eligible in the normal band g_mf', () => {
    const result = run(32, {
      service_group: 'H',
      category: 'G',
      gender: 'M',
      domicile_state: '36',
      birth_date: '1998-06-15',
      service_years: 2,
      service_months: 0,
      service_days: 0,
    });
    expect(result.overall).toBe('eligible');
    expect(result.ageResult).toBe('meets');
    expect(result.bandId).toBe('g_mf');
    expect(result.limits).toStrictEqual({
      bornOnOrAfter: '1994-01-01',
      bornOnOrBefore: '2006-01-01',
    });
    expect(result.rules.map((rule) => rule.ruleId)).not.toContain('min_service');
    expect(result.failedRules).toStrictEqual([]);
  });

  const exam34C = (years: number): Values => ({
    service_group: 'C',
    category: 'G',
    gender: 'M',
    domicile_state: '36',
    birth_date: '1990-06-15',
    service_years: years,
    service_months: 0,
    service_days: 0,
  });

  it('exam 34, C, G, M, age 33, service 2: outside the normal band 30, not eligible', () => {
    const result = run(34, exam34C(2));
    expect(result.overall).toBe('not_eligible');
    expect(result.ageResult).toBe('meets');
    expect(result.bandId).toBe('cv_g');
    expect(result.limits).toStrictEqual({
      bornOnOrAfter: '1989-01-01',
      bornOnOrBefore: '2006-01-01',
    });
    expect(result.failedRules).toStrictEqual(['min_service']);
  });

  it('exam 34, C, G, M, age 33, service 4: eligible in the OA band cv_g (35)', () => {
    const result = run(34, exam34C(4));
    expect(result.overall).toBe('eligible');
    expect(result.bandId).toBe('cv_g');
    expect(ruleOf(result, 'min_service')?.outcome).toBe('meets');
    expect(ruleOf(result, 'min_age_after_service')).toStrictEqual({
      ruleId: 'min_age_after_service',
      outcome: 'meets',
      limits: { minYears: 18, bornOnOrBefore: '2002-01-01' },
    });
    expect(result.failedRules).toStrictEqual([]);
  });

  it('exam 34, C, A, F, service 3/11/29, born 2003-01-01: eligible in the normal band abo_mf', () => {
    const result = run(34, {
      service_group: 'C',
      category: 'A',
      gender: 'F',
      domicile_state: '36',
      birth_date: '2003-01-01',
      service_years: 3,
      service_months: 11,
      service_days: 29,
    });
    expect(result.overall).toBe('eligible');
    expect(result.bandId).toBe('abo_mf');
    expect(result.rules.map((rule) => rule.ruleId)).not.toContain('min_service');
  });
});
