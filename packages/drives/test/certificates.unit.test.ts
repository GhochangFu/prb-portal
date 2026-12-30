// R1-153 part 1: the test drive `cert_test` says with data only which certificate is necessary, by
// its issue date, and the day of a drive in India.
import { describe, expect, it } from 'vitest';
import {
  compareDriveConfigs,
  describeConfigChanges,
  evaluateCandidate,
  latestDayOf,
  loadDriveConfig,
  recheckApplications,
} from '../src/index.js';
import {
  certBytes,
  certDrive,
  certValues,
  detailsOf,
  type JsonMap,
} from './support/certificates.js';
import { driveBytes, drivePath } from './support/files.js';

const { facts, rules } = certDrive();
const run = (values: JsonMap, day = '2026-12-30') => evaluateCandidate(rules, 'c', values, day);

describe('TC-R1-153-07 latestDayOf', () => {
  it.each([
    ['1 ms before midnight in India', '2026-12-29T18:29:59.999Z', '2026-12-29'],
    ['midnight in India', '2026-12-29T18:30:00.000Z', '2026-12-30'],
    ['the last date to apply', '2027-01-31T18:29:59.000Z', '2027-01-31'],
    ['after the last date to apply', '2027-02-06T06:00:00.000Z', '2027-01-31'],
  ])('%s', (_name, at, day) => {
    expect(latestDayOf(facts, new Date(at))).toBe(day);
  });
});

describe('the OBC certificates of the test drive', () => {
  it.each([
    ['2025-12-31', true],
    ['2026-01-01', false],
  ])('TC-R1-153-08 an original of %s: the renewed one is necessary: %s', (date, needed) => {
    const result = run(certValues('O', detailsOf('obc', date)));
    expect(result.requiredDocuments.includes('obc_renewed_certificate')).toBe(needed);
    expect(result.requiredDocuments).toContain('obc_certificate');
    const renewed = ['obc_renewed_no', 'obc_renewed_date', 'obc_renewed_authority'];
    expect(renewed.filter((id) => result.visibleFields.includes(id))).toEqual(
      needed ? renewed : [],
    );
    expect(result.overall).toBe(needed ? 'unknown' : 'eligible');
  });

  it.each([
    ['2025-12-31', 'not_eligible', ['obc_renewed_date']],
    ['2026-01-01', 'eligible', []],
  ])('TC-R1-153-09 a renewed one of %s: %s', (date, overall, failed) => {
    const result = run(
      certValues('O', { ...detailsOf('obc', '2025-12-31'), ...detailsOf('obc_renewed', date) }),
    );
    expect(result.overall).toBe(overall);
    expect(result.failedRules).toEqual(failed);
    expect(result.fieldErrors).toEqual([]);
  });

  it('TC-R1-153-09 no date of the renewed one: the field is missing', () => {
    const result = run(certValues('O', detailsOf('obc', '2025-12-31')));
    expect(result.fieldErrors.map(({ path, code }) => `${path} ${code}`)).toContain(
      'values.obc_renewed_date required',
    );
  });
});

describe('the other certificates of the test drive', () => {
  it.each([
    ['2026-03-31', 'not_eligible', ['ews_date']],
    ['2026-04-01', 'eligible', []],
  ])('TC-R1-153-10 an EWS certificate of %s: %s', (date, overall, failed) => {
    const result = run(certValues('EWS', detailsOf('ews', date)));
    expect(result.overall).toBe(overall);
    expect(result.failedRules).toEqual(failed);
    expect(result.requiredDocuments).toEqual(['madhyamik', 'ews_certificate']);
  });

  it.each([
    ['C', 'sc', ['madhyamik', 'sc_certificate']],
    ['T', 'st', ['madhyamik', 'st_certificate']],
    ['G', null, ['madhyamik']],
  ] as const)('TC-R1-153-11 the category %s has no rule of a date', (category, id, documents) => {
    const result = run(certValues(category, id === null ? {} : detailsOf(id, '1999-01-01')));
    expect(result.overall).toBe('eligible');
    expect(result.requiredDocuments).toEqual(documents);
    expect(result.fieldErrors).toEqual([]);
  });
});

describe('the older drive files and the new keys', () => {
  it.each(['kp_cons_2024', 'kp_si_2023', 'wbp_cons_2024', 'wbp_si_2024'])(
    'TC-R1-153-06 %s gives the same result with a day',
    (code) => {
      const names = code === 'kp_si_2023' ? ['v1'] : ['v1', 'v2'];
      for (const name of names) {
        const config = loadDriveConfig(
          driveBytes(code, `${name}.json`),
          drivePath(code, `${name}.json`),
        );
        if (!config.ok) throw new Error('not loaded');
        const file = JSON.parse(
          new TextDecoder().decode(driveBytes(code, `${name}.candidates.json`)),
        ) as { candidates: { id: string; values: JsonMap }[] };
        expect(file.candidates.length).toBeGreaterThan(0);
        for (const { id, values } of file.candidates) {
          expect(evaluateCandidate(config.rules, id, values, '1990-01-01')).toStrictEqual(
            evaluateCandidate(config.rules, id, values),
          );
        }
      }
    },
  );

  it('TC-R1-153-22 the re-check of a submitted application uses the day of its submit', () => {
    const load = (version: number) => {
      const result = loadDriveConfig(
        certBytes((config) => {
          config.version = version;
          const parts = config.rules as JsonMap & { eligibility: { rules: { check: JsonMap }[] } };
          parts.version = `cert_test.v${String(version)}`;
          // The new version moves the first day of the EWS certificate.
          const rule = parts.eligibility.rules[1];
          if (version === 2 && rule !== undefined) rule.check.value = '2027-01-01';
        }),
        `cert_test/v${String(version)}.json`,
      );
      if (!result.ok) throw new Error(JSON.stringify(result.errors));
      return result;
    };
    const application = {
      applicationId: '1',
      status: 'submitted' as const,
      configVersion: 1,
      channel: 'online' as const,
      values: certValues('EWS', detailsOf('ews', '2026-12-31')),
    };
    const listOf = (day?: string) => {
      const result = recheckApplications(load(1), load(2), [
        { ...application, ...(day === undefined ? {} : { day }) },
      ]);
      if (!result.ok) throw new Error('refused');
      return result;
    };
    // The day of the submit: the date counts, so the new rule refuses it. No present day is read.
    expect(listOf('2026-12-31').notEligible.map((item) => item.failedRules)).toEqual([
      ['ews_date'],
    ]);
    // Another day gives another result: the re-check gives its day to the engine.
    expect(listOf('2026-12-30').notEligible).toEqual([]);
  });

  it('TC-R1-153-24 the compare shows each new key in its part', () => {
    const load = (edit?: (config: JsonMap) => void) =>
      loadDriveConfig(certBytes(edit), 'cert_test/v1.json');
    const edited = load((config) => {
      const parts = config.rules as {
        documents: JsonMap[];
        form: { fields: JsonMap[] };
        eligibility: { rules: { check: JsonMap }[] };
      };
      const ews = parts.documents.find((item) => item.id === 'ews_certificate');
      const date = parts.form.fields.find((item) => item.id === 'ews_date');
      const rule = parts.eligibility.rules[1];
      if (ews === undefined || date === undefined || rule === undefined) throw new Error('fixture');
      ews.caption = { en: 'Another caption', bn: 'Another caption' };
      Reflect.deleteProperty(date, 'notFuture');
      rule.check.value = '2027-01-01';
    });
    const result = compareDriveConfigs(load(), edited);
    if (!result.ok) throw new Error('refused');
    expect(result.changes.map((change) => change.path.replace(/\[\d+\]/g, '[]'))).toEqual([
      'rules.documents[].caption.bn',
      'rules.documents[].caption.en',
      'rules.eligibility.rules[].check.value',
      'rules.form.fields[].notFuture',
    ]);
    const view = describeConfigChanges(load(), edited);
    if (!view.ok) throw new Error('refused');
    expect(view.sections.form.length).toBe(3);
    expect(view.sections.eligibility.length).toBe(1);
  });
});
