import { row, withNormal } from './p6.js';
import type { BandTable } from './p6.js';

/**
 * The P6S tables of the test-case file (Tables 63, 64, 70, 71), typed by hand. The A side has the
 * service 5/0/0, the B side 3/0/0 (pattern P6S). Domicile 36 in each row. Each row also has the
 * normal band of its category and gender (Tables 61 and 68): owner rule O4 "normal band wins"
 * (2026-12-09), a birth date inside it meets the age check with that band, without service rules.
 */
export const P6S_TABLES: readonly BandTable[] = [
  {
    table: 63,
    exam: 32,
    values: { service_group: 'H' },
    rows: [
      withNormal(
        row('63-01', 'G', 'M', '36', 'hg_g_mf', '1994-01-01', '2006-01-01'),
        'g_mf',
        '1994-01-01',
        '2006-01-01',
      ),
      withNormal(
        row('63-02', 'G', 'T', '36', 'hg_g_t', '1991-01-01', '2006-01-01'),
        'g_t',
        '1991-01-01',
        '2006-01-01',
      ),
      withNormal(
        row('63-03', 'B', 'F', '36', 'hg_abo', '1991-01-01', '2006-01-01'),
        'abo',
        '1991-01-01',
        '2006-01-01',
      ),
      withNormal(
        row('63-04', 'T', 'M', '36', 'hg_ct', '1989-01-01', '2006-01-01'),
        'ct',
        '1989-01-01',
        '2006-01-01',
      ),
    ],
  },
  {
    table: 64,
    exam: 32,
    values: { service_group: 'C' },
    rows: [
      withNormal(
        row('64-01', 'G', 'M', '36', 'cv', '1989-01-01', '2006-01-01'),
        'g_mf',
        '1994-01-01',
        '2006-01-01',
      ),
      withNormal(
        row('64-02', 'O', 'F', '36', 'cv', '1989-01-01', '2006-01-01'),
        'abo',
        '1991-01-01',
        '2006-01-01',
      ),
      withNormal(
        row('64-03', 'C', 'T', '36', 'cv', '1989-01-01', '2006-01-01'),
        'ct',
        '1989-01-01',
        '2006-01-01',
      ),
    ],
  },
  {
    table: 70,
    exam: 34,
    values: {},
    rows: [
      withNormal(
        row('70-01', 'G', 'M', '36', 'ex_hv', '1984-01-01', '2006-01-01', 'H'),
        'g_mf',
        '1994-01-01',
        '2006-01-01',
      ),
      withNormal(
        row('70-02', 'A', 'F', '36', 'ex_hv', '1984-01-01', '2006-01-01', 'V'),
        'abo_mf',
        '1991-01-01',
        '2006-01-01',
      ),
      withNormal(
        row('70-03', 'T', 'T', '36', 'ex_hv', '1984-01-01', '2006-01-01', 'H'),
        'ct_t',
        '1986-01-01',
        '2006-01-01',
      ),
      withNormal(
        row('70-04', 'C', 'M', '36', 'ex_hv', '1984-01-01', '2006-01-01', 'V'),
        'ct_mf',
        '1989-01-01',
        '2006-01-01',
      ),
    ],
  },
  {
    table: 71,
    exam: 34,
    values: { service_group: 'C' },
    rows: [
      withNormal(
        row('71-01', 'G', 'M', '36', 'cv_g', '1989-01-01', '2006-01-01'),
        'g_mf',
        '1994-01-01',
        '2006-01-01',
      ),
      withNormal(
        row('71-02', 'G', 'T', '36', 'cv_g', '1989-01-01', '2006-01-01'),
        'g_t',
        '1991-01-01',
        '2006-01-01',
      ),
      withNormal(
        row('71-03', 'A', 'F', '36', 'cv_abo', '1986-01-01', '2006-01-01'),
        'abo_mf',
        '1991-01-01',
        '2006-01-01',
      ),
      withNormal(
        row('71-04', 'O', 'T', '36', 'cv_abo', '1986-01-01', '2006-01-01'),
        'abo_t',
        '1988-01-01',
        '2006-01-01',
      ),
      withNormal(
        row('71-05', 'C', 'M', '36', 'cv_ct', '1984-01-01', '2006-01-01'),
        'ct_mf',
        '1989-01-01',
        '2006-01-01',
      ),
      withNormal(
        row('71-06', 'T', 'T', '36', 'cv_ct', '1984-01-01', '2006-01-01'),
        'ct_t',
        '1986-01-01',
        '2006-01-01',
      ),
    ],
  },
];

/**
 * The limit `bornOnOrBefore` of the rule `min_age_after_service` (reference 2024-01-01, 18 years
 * plus the service): 5/0/0 → 2001-01-01, 3/0/0 → 2003-01-01 (TC-R1-10-63).
 */
export const AGE_AFTER_SERVICE_LIMIT = { a: '2001-01-01', b: '2003-01-01' } as const;
