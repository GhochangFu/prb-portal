// The "Needed because" text of a document (R1-60, lead decision L4): the portal makes it from the
// `requiredIf` condition of the drive file with the field and option labels of the form of the view.
// A condition that it cannot write readably gives the generic text; it never shows a field ID, an
// option code or JSON.
import { t } from '@prb/ui';
import { describe, expect, it } from 'vitest';
import { NEEDED_MAX_LENGTH, neededBecauseOf } from '../components/apply/upload/needed-because.js';
import { draftView } from './apply-fixtures.js';

const form = draftView('wbp_cons_2024').form;

const B = { op: 'in', field: 'category', values: ['C', 'T', 'O'] };
const C = { op: 'is_true', field: 'msp' };
const D = { op: 'eq', field: 'service_group', value: 'E' };
const GENERIC = 'Needed for some answers in this form';

function labelOf(id: string, lang: 'en' | 'bn'): string {
  const field = form.fields.find((item) => item.id === id);
  if (field === undefined) throw new Error(`no field ${id}`);
  return field.label[lang];
}

describe('neededBecauseOf', () => {
  it('TC-R1-60-35 the text of each condition type', () => {
    const en = (condition: unknown) => neededBecauseOf(condition, form, 'en');
    // (a) to (l) of the test case. The option labels are in the order of the options of the form
    // (OBC comes before SC and ST in the form of wbp_cons_2024), not of the condition.
    expect(en(null)).toBe('Needed for every applicant');
    expect(en(B)).toBe('Category is OBC, SC or ST');
    expect(en({ op: 'in', field: 'category', values: ['O', 'T', 'C'] })).toBe(
      'Category is OBC, SC or ST',
    );
    expect(en(C)).toBe('Military service is Yes');
    expect(en(D)).toBe('Service group is Ex-serviceman');
    expect(en({ op: 'ne', field: 'service_group', value: 'N' })).toBe('Service group is not None');
    expect(en({ op: 'gte', field: 'service_years', value: 5 })).toBe('Service: years is 5 or more');
    expect(en({ op: 'lt', field: 'service_years', value: 2 })).toBe(
      'Service: years is less than 2',
    );
    expect(en({ op: 'not_in', field: 'category', values: ['G'] })).toBe('Category is not General');
    expect(en({ op: 'is_set', field: 'msp_from' })).toBe(
      `${labelOf('msp_from', 'en')} is answered`,
    );
    expect(en({ op: 'all', of: [C, D] })).toBe(
      'Military service is Yes and Service group is Ex-serviceman',
    );
    expect(en({ op: 'any', of: [B, D] })).toBe(
      'Category is OBC, SC or ST, or Service group is Ex-serviceman',
    );
    expect(en({ op: 'not', of: C })).toBe('Military service is No');
    // A date value is a readable date, with the words of a date (R1-153).
    expect(en({ op: 'gte', field: 'msp_from', value: '2020-01-15' })).toBe(
      `${labelOf('msp_from', 'en')} is on or after 15 January 2020`,
    );
    // `not` of a leaf is the opposite leaf.
    expect(en({ op: 'not', of: D })).toBe('Service group is not Ex-serviceman');
    expect(en({ op: 'not', of: { op: 'gte', field: 'service_years', value: 5 } })).toBe(
      'Service: years is less than 5',
    );
    expect(en({ op: 'not', of: { op: 'not_in', field: 'category', values: ['G'] } })).toBe(
      'Category is General',
    );
    expect(en({ op: 'eq', field: 'ews', value: false })).toBe('Economically weaker section is No');
    expect(en({ op: 'gt', field: 'service_years', value: 1 })).toBe(
      'Service: years is more than 1',
    );
    expect(en({ op: 'lte', field: 'service_years', value: 9 })).toBe('Service: years is 9 or less');
  });

  it('TC-R1-60-36 the generic text and Bengali', () => {
    const en = (condition: unknown) => neededBecauseOf(condition, form, 'en');
    // (a), (b), (c)
    const unreadable = [
      { op: 'eq', field: 'zz_unknown', value: 'Z' },
      { op: 'in', field: 'category', values: ['C', 'Z'] },
      { op: 'all', of: [C, { op: 'eq', field: 'zz_unknown', value: 1 }] },
    ];
    // Inputs of a bad shape.
    const bad = [
      'x',
      [],
      { op: 'eq' },
      { op: 'zz', field: 'category' },
      { op: 'in', field: 'category', values: 'C' },
      { op: 'all', of: [] },
      { op: 'not', of: { op: 'all', of: [C, D] } },
      { op: 'not', of: { op: 'is_set', field: 'msp_from' } },
      { op: 'eq', field: 'category', value: 3 },
      { op: 'gte', field: 'service_years', value: 'five' },
      { op: 'eq', field: 'msp', value: 'Y' },
      { op: 'is_true', field: 'category' },
      { op: 'lt', field: 'msp_from', value: '2020-02-30' },
      // An `all` with an `any` inside, or the reverse (lead review): "A, or B and C" could read as
      // "A or (B and C)", so the text is the generic one.
      { op: 'all', of: [{ op: 'any', of: [B, D] }, C] },
      { op: 'any', of: [{ op: 'all', of: [B, C] }, D] },
      { op: 'all', of: [C, { op: 'all', of: [{ op: 'any', of: [B, D] }] }] },
    ];
    for (const condition of [...unreadable, ...bad]) {
      const text = en(condition);
      expect(text).toBe(GENERIC);
    }
    // (d) an `all` 4 levels deep: longer than 160 characters gives the generic text.
    const long = {
      op: 'all',
      of: [
        {
          op: 'all',
          of: [
            { op: 'all', of: [{ op: 'all', of: [B, D] }, C] },
            { op: 'gte', field: 'service_years', value: 5 },
          ],
        },
        {
          op: 'any',
          of: [
            { op: 'is_set', field: 'msp_from' },
            { op: 'ne', field: 'service_group', value: 'N' },
          ],
        },
      ],
    };
    const short = {
      op: 'all',
      of: [{ op: 'all', of: [{ op: 'all', of: [{ op: 'all', of: [C] }] }] }],
    };
    expect(en(long)).toBe(GENERIC);
    expect(en(short)).toBe('Military service is Yes');
    expect(NEEDED_MAX_LENGTH).toBe(160);
    for (const condition of [...unreadable, ...bad, long, short, B, C, D]) {
      const text = en(condition);
      expect(text.length).toBeLessThanOrEqual(NEEDED_MAX_LENGTH);
      expect(text).not.toContain('zz_unknown');
      expect(text).not.toContain('"Z"');
      expect(text).not.toContain('{');
      expect(text).not.toContain('op');
    }
    // (e) Bengali: the bn labels of the form and the bn joiners.
    const is = (field: string, value: string) => t('bn', 'upload.needed.is', { field, value });
    const bn = (condition: unknown) => neededBecauseOf(condition, form, 'bn');
    expect(bn(B)).toBe(
      is(
        'শ্রেণি',
        t('bn', 'upload.needed.listOr', { list: 'ওবিসি, তফসিলি জাতি', last: 'তফসিলি উপজাতি' }),
      ),
    );
    expect(bn(C)).toBe(is(labelOf('msp', 'bn'), t('bn', 'apply.yes')));
    expect(bn(D)).toBe(is(labelOf('service_group', 'bn'), 'প্রাক্তন সেনাকর্মী'));
    expect(bn({ op: 'gte', field: 'service_years', value: 5 })).toBe(
      t('bn', 'upload.needed.gte', { field: labelOf('service_years', 'bn'), value: '৫' }),
    );
    expect(bn({ op: 'all', of: [C, D] })).toBe(
      t('bn', 'upload.needed.and', { a: bn(C), b: bn(D) }),
    );
    expect(bn({ op: 'any', of: [B, D] })).toBe(t('bn', 'upload.needed.or', { a: bn(B), b: bn(D) }));
    expect(bn(null)).toBe(t('bn', 'upload.needed.all'));
    expect(bn(unreadable[0])).toBe(t('bn', 'upload.needed.generic'));
    for (const condition of [B, C, D, { op: 'any', of: [B, D] }, null, unreadable[0]]) {
      expect(bn(condition)).not.toMatch(/[A-Za-z]/);
    }
  });
});
