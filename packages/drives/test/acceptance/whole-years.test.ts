// Owner decision O4 (2026-12-08, PR #36): the service claim of a civic volunteer (C), a Home Guard
// (H) or an NVF member (V) uses the legacy whole-years rule. The service is its whole years only;
// the age after service is the age in whole years on the reference date minus those years.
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
  const cases: [string, Exam, Values][] = [
    ['exam 32, H, G, M', 32, { service_group: 'H', category: 'G', gender: 'M' }],
    ['exam 34, C, A, F', 34, { service_group: 'C', category: 'A', gender: 'F' }],
    ['exam 34, H, A, F', 34, { service_group: 'H', category: 'A', gender: 'F' }],
    ['exam 34, V, A, F', 34, { service_group: 'V', category: 'A', gender: 'F' }],
  ];

  it.each(cases)('%s: service 3/11/29 and 3/0/0, born 2003-01-01, give eligible', (_n, exam, v) => {
    const person = { ...v, domicile_state: '36', birth_date: '2003-01-01' };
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
        birth_date: '2003-01-01',
        service_years: 2,
        service_months: 11,
        service_days: 29,
      });
      expect(result.overall).toBe('not_eligible');
      expect(result.failedRules).toStrictEqual(['min_service']);
    },
  );
});

describe('TC-R1-10-94 inside the normal band the service claim does not change the age result', () => {
  // For each category and gender, the first and the last birth date of the normal band (the band
  // of service group N). A candidate with a service claim and the same birth date meets the age
  // rule; its band is the band of the service group (doc 07 §5; the owner decision of 2026-12-08).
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
            const result = run(exam, {
              ...person,
              service_group: group,
              birth_date: birth,
              service_years: 0,
              service_months: 0,
              service_days: 0,
            });
            expect(result.ageResult, `${group} ${category} ${gender} ${birth}`).toBe('meets');
            expect(result.bandId, `${group} ${category} ${gender}`).not.toBe(normal.bandId);
            checked += 1;
          }
        }
      }
    }
    expect(checked).toBe(6 * 3 * 2 * serviceGroups.length);
  });
});
