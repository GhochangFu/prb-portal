// The application inputs of the re-check tests (R1-29, section "Shared values" of the test cases).
import type { RecheckApplication } from '../../src/index.js';

/**
 * The values of the candidate `c32-sample` of exam 32 (`sample32()` of
 * `packages/drive-config/test/support/trees.ts`): base values, M, G, West Bengal, born 1999-06-15.
 */
export function sample32(): Record<string, unknown> {
  return {
    ews: false,
    service_group: 'N',
    service_years: 0,
    service_months: 0,
    service_days: 0,
    nco: false,
    msp: false,
    class_x_year: 2015,
    hs_passed: true,
    hs_year: 2017,
    gender: 'M',
    category: 'G',
    domicile_state: '36',
    birth_date: '1999-06-15',
  };
}

/** The values of `sample32()` without the key `category`. */
function withoutCategory(): Record<string, unknown> {
  return Object.fromEntries(Object.entries(sample32()).filter(([key]) => key !== 'category'));
}

function app(
  applicationId: string,
  status: RecheckApplication['status'],
  channel: RecheckApplication['channel'],
  values: Record<string, unknown>,
): RecheckApplication {
  return { applicationId, status, configVersion: 1, channel, values };
}

/** `APPS`: the applications `A-0001` to `A-0006` (a new copy for each call). */
export function apps(): RecheckApplication[] {
  return [
    app('A-0001', 'submitted', 'online', {
      ...sample32(),
      name_en: 'Sk. Rahaman',
      name_bn: 'শেখ রহমান',
    }),
    app('A-0002', 'submitted', 'online', { ...sample32(), category: 'C', gender: 'F' }),
    // The engine allows a maximum of N years when the birth date is on or after the reference date
    // (2024-01-01) minus N years. Thus maxYears 30 of `g_mf` allows 1994-01-01 and later, and
    // maxYears 29 allows 1995-01-01 and later.
    // 29 years and 6 months on 2024-01-01: eligible with `K1`, not eligible with `K2A`. (The
    // test-case file has 1993-06-15, which is not eligible with `K1` too.)
    app('A-0003', 'submitted', 'online', { ...sample32(), birth_date: '1994-06-15' }),
    // Exactly 29 years on 2024-01-01: the last allowed birth date with maxYears 29. (The test-case
    // file has 1994-01-02, which is not eligible with maxYears 29.)
    app('A-0004', 'draft', 'online', { ...sample32(), birth_date: '1995-01-01' }),
    // Exactly 30 years on 2024-01-01: the last allowed birth date with maxYears 30.
    app('A-0005', 'submitted', 'esahaj', { ...sample32(), gender: 'F', birth_date: '1994-01-01' }),
    app('A-0006', 'draft', 'online', withoutCategory()),
  ];
}

/** `A-0007`: not eligible with `K1` (born 1980-01-01). A new copy for each call. */
export function a0007(): RecheckApplication {
  return app('A-0007', 'draft', 'online', { ...sample32(), birth_date: '1980-01-01' });
}
