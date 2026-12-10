// The values of a section from the form data (R1-14, TC-R1-14-58): only the given fields (the
// visible fields that are not from the profile), each in the type of its field.
import { checkSection, formRulesOf, type FormModel } from '@prb/application/form';
import { describe, expect, it } from 'vitest';
import { readSectionValues } from '../components/apply/formValues.js';
import { driveFile } from './apply-fixtures.js';

type Field = FormModel['fields'][number];

const FORM = driveFile('wbp_cons_2024').rules.form;

function field(id: string): Field {
  const found = FORM.fields.find((item) => item.id === id);
  if (found === undefined) throw new Error(`no field ${id}`);
  return found;
}

const TEXT: Field = {
  id: 'identification_mark',
  section: 'other',
  type: 'text',
  maxLength: 100,
  required: true,
  label: { en: 'Identification mark', bn: 'সনাক্তকরণ চিহ্ন' },
};

function data(entries: Record<string, string>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(entries)) form.append(name, value);
  return form;
}

describe('the values of a section', () => {
  it('TC-R1-14-58 (values) yes_no: true, false, else no key', () => {
    const fields = [field('nco'), field('msp'), field('hs_passed')];
    expect(
      readSectionValues(data({ nco: 'true', msp: 'false', hs_passed: 'x' }), fields),
    ).toStrictEqual({ nco: true, msp: false });
    expect(readSectionValues(data({}), fields)).toStrictEqual({});
  });

  it('TC-R1-14-58 (values) pick_list: the text; an empty text gives no key', () => {
    const fields = [field('service_group'), field('gender')];
    expect(readSectionValues(data({ service_group: 'H', gender: '' }), fields)).toStrictEqual({
      service_group: 'H',
    });
  });

  it('TC-R1-14-58 (values) number: the number of the ASCII or Bengali digits, else the text', () => {
    const fields = [
      field('service_years'),
      field('service_months'),
      field('service_days'),
      field('class_x_year'),
      field('hs_year'),
      field('graduation_year'),
    ];
    expect(
      readSectionValues(
        data({
          service_years: '৩',
          service_months: '-1',
          service_days: '',
          class_x_year: '3.5',
          hs_year: '3a',
          graduation_year: '২০১৬',
        }),
        fields,
      ),
    ).toStrictEqual({
      service_years: 3,
      service_months: -1,
      class_x_year: 3.5,
      hs_year: '3a',
      graduation_year: 2016,
    });
    expect(readSectionValues(data({ service_years: '0' }), fields)).toStrictEqual({
      service_years: 0,
    });
  });

  it('TC-R1-14-58 (values) date: the 3 parts give YYYY-MM-DD; 3 empty parts give no key', () => {
    const fields = [field('msp_from'), field('msp_to')];
    expect(
      readSectionValues(
        data({
          'msp_from-day': '1',
          'msp_from-month': '6',
          'msp_from-year': '2021',
          'msp_to-day': '',
          'msp_to-month': '',
          'msp_to-year': '',
        }),
        fields,
      ),
    ).toStrictEqual({ msp_from: '2021-06-01' });
    expect(
      readSectionValues(
        data({ 'msp_from-day': '০১', 'msp_from-month': '০৬', 'msp_from-year': '২০২১' }),
        fields,
      ),
    ).toStrictEqual({ msp_from: '2021-06-01' });
  });

  it('TC-R1-14-58 (values) a date with a missing part gives a text that the check refuses', () => {
    const fields = [field('msp_from')];
    const values = readSectionValues(
      data({ 'msp_from-day': '', 'msp_from-month': '06', 'msp_from-year': '2021' }),
      fields,
    );
    expect(typeof values.msp_from).toBe('string');
    const check = checkSection(
      formRulesOf(FORM),
      'service',
      { service_group: 'N', nco: false, msp: true, msp_to: '2023-06-01', ...values },
      {},
      { values: {}, fromProfile: [], allowedOptions: {} },
    );
    expect(check.issues.map((item) => [item.fieldId, item.code])).toStrictEqual([
      ['msp_from', 'wrong_type'],
    ]);
  });

  it('TC-R1-14-58 (values) text: the text; an empty text gives no key', () => {
    expect(readSectionValues(data({ identification_mark: 'A mole' }), [TEXT])).toStrictEqual({
      identification_mark: 'A mole',
    });
    expect(readSectionValues(data({ identification_mark: '' }), [TEXT])).toStrictEqual({});
  });

  it('TC-R1-14-58 (values) a name that is not a given field gives no key', () => {
    expect(
      readSectionValues(data({ service_years: '3', category: 'G', other: 'x' }), [
        field('service_group'),
      ]),
    ).toStrictEqual({});
  });
});
