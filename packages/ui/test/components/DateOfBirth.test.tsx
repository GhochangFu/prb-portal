// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { formFixtures } from '../../src/fixtures/form.js';
import { DateOfBirth } from '../../src/form/index.js';
import { all, isAfter, one, renderDom, text } from '../support/form-dom.js';

const AGE = 'Your age on 1 January 2027: 23 years 4 months 18 days';
const PARTS = [
  ['day', 'Day', 'bday-day'],
  ['month', 'Month', 'bday-month'],
  ['year', 'Year', 'bday-year'],
] as const;

describe('DateOfBirth', () => {
  it('TC-R1-38-48 (a) 3 number fields, no calendar picker, the age under the fields', () => {
    const { root } = renderDom(<DateOfBirth id="dob" legend="Date of birth" ageText={AGE} />);
    const fieldset = one(root, 'fieldset.rb-fieldset');
    expect(one(fieldset, 'legend').firstChild?.textContent?.trim()).toBe('Date of birth');
    expect(all(root, 'input[type="date"]')).toHaveLength(0);
    const inputs = all(root, '.rb-dob input');
    expect(inputs).toHaveLength(3);
    for (const [n, [part, label, autocomplete]] of PARTS.entries()) {
      const input = inputs[n];
      expect(input?.id).toBe(`dob-${part}`);
      expect(text(one(root, `label[for="dob-${part}"]`))).toBe(label);
      expect(input?.getAttribute('type')).toBe('text');
      expect(input?.getAttribute('inputmode')).toBe('numeric');
      expect(input?.getAttribute('autocomplete')).toBe(autocomplete);
      expect(input?.hasAttribute('aria-invalid')).toBe(false);
    }
    const age = one(root, '.rb-age');
    expect(text(age)).toBe(AGE);
    expect(isAfter(one(root, '.rb-dob'), age)).toBe(true);
    expect(all(root, '.rb-error-msg')).toHaveLength(0);
  });

  it('TC-R1-38-48 (b) 1 error under the 3 fields; only the wrong part is invalid', () => {
    const { root } = renderDom(
      <DateOfBirth
        id="dob"
        legend="Date of birth"
        ageText={AGE}
        error="You must be between 18 and 30 on 1 January 2027"
        invalidPart="month"
      />,
    );
    expect(all(root, '.rb-error-msg')).toHaveLength(1);
    const error = one(root, '.rb-error-msg');
    expect(text(error)).toBe('You must be between 18 and 30 on 1 January 2027');
    expect(isAfter(one(root, '.rb-dob'), error)).toBe(true);
    expect(one(root, '#dob-day').hasAttribute('aria-invalid')).toBe(false);
    expect(one(root, '#dob-month').getAttribute('aria-invalid')).toBe('true');
    expect(one(root, '#dob-year').hasAttribute('aria-invalid')).toBe(false);
    expect(one(root, 'fieldset').getAttribute('aria-describedby')).toBe('dob-error');
    expect(error.id).toBe('dob-error');
  });

  it('TC-R1-38-48 (c) an error with no part marks the 3 parts; Bengali sub-labels; values', () => {
    const { root } = renderDom(
      <DateOfBirth
        id="dob"
        legend="জন্ম তারিখ"
        lang="bn"
        name="dob"
        required
        error="তারিখ লিখুন"
        defaultValue={{ day: '14', month: '08', year: '2003' }}
      />,
    );
    const inputs = all(root, '.rb-dob input');
    expect(inputs.every((i) => i.getAttribute('aria-invalid') === 'true')).toBe(true);
    expect(inputs.every((i) => i.hasAttribute('required'))).toBe(true);
    expect(inputs.map((i) => i.getAttribute('name'))).toEqual(['dob-day', 'dob-month', 'dob-year']);
    expect(inputs.map((i) => i.getAttribute('value'))).toEqual(['14', '08', '2003']);
    expect(all(root, '.rb-dob label').map((l) => text(l))).toEqual(['দিন', 'মাস', 'বছর']);
    expect(one(root, 'legend').innerHTML).toBe(
      'জন্ম তারিখ<span class="rb-req" aria-hidden="true">*</span>',
    );
    expect(all(root, '.rb-age')).toHaveLength(0);
  });

  it('TC-R1-14-64 (gate) a hint shows under the legend and the fieldset is described by it, hint first', () => {
    const { root } = renderDom(
      <DateOfBirth
        id="msp_from"
        legend="Military service from"
        hint="The first day of the service."
        error="Enter a real date"
      />,
    );
    const hint = one(root, '.rb-hint');
    expect(text(hint)).toBe('The first day of the service.');
    expect(hint.id).toBe('msp_from-hint');
    expect(isAfter(one(root, 'legend'), hint)).toBe(true);
    expect(isAfter(hint, one(root, '.rb-dob'))).toBe(true);
    expect(one(root, 'fieldset').getAttribute('aria-describedby')).toBe(
      'msp_from-hint msp_from-error',
    );
    const plain = renderDom(<DateOfBirth id="d" legend="Date" hint="A hint" />).root;
    expect(one(plain, 'fieldset').getAttribute('aria-describedby')).toBe('d-hint');
    const none = renderDom(<DateOfBirth id="d" legend="Date" />).root;
    expect(all(none, '.rb-hint')).toHaveLength(0);
    expect(one(none, 'fieldset').hasAttribute('aria-describedby')).toBe(false);
  });

  it('TC-R1-14-64 (gate) autoComplete off: a date that is not a birth date has no bday token', () => {
    const off = renderDom(<DateOfBirth id="d" legend="Date" autoComplete="off" />).root;
    expect(all(off, '.rb-dob input').map((input) => input.getAttribute('autocomplete'))).toEqual([
      'off',
      'off',
      'off',
    ]);
    const birth = renderDom(<DateOfBirth id="d" legend="Date" autoComplete="bday" />).root;
    expect(all(birth, '.rb-dob input').map((input) => input.getAttribute('autocomplete'))).toEqual([
      'bday-day',
      'bday-month',
      'bday-year',
    ]);
  });

  it('TC-R1-38-48 (fixture) date-of-birth has no date input', () => {
    for (const lang of ['en', 'bn'] as const) {
      const fixture = formFixtures['date-of-birth'];
      if (fixture === undefined) throw new Error('no fixture date-of-birth');
      const { html, root } = renderDom(fixture.render({ lang, params: {} }));
      expect(html).not.toContain(' style="');
      expect(all(root, 'input[type="date"]')).toHaveLength(0);
      expect(all(root, '.rb-dob input').length).toBeGreaterThanOrEqual(3);
    }
  });

  it('TC-R1-96-46 a locked date: 3 read-only boxes, 1 lock at the end of the year', () => {
    const { root } = renderDom(<DateOfBirth id="dob" legend="Date of birth" icon readOnly />);
    const inputs = all(root, '.rb-dob input');
    expect(inputs.map((input) => input.hasAttribute('readonly'))).toEqual([true, true, true]);
    const marks = all(root, '.rb-ctl-mark');
    expect(marks).toHaveLength(1);
    const lock = one(root, '.rb-ctl-trail > #dob-year + .rb-ctl-mark').querySelector('svg');
    expect(lock?.getAttribute('aria-hidden')).toBe('true');
    // With readOnly={false} the box is the same element, with no lock: a typed value stays.
    const open = renderDom(<DateOfBirth id="dob" legend="Date of birth" icon readOnly={false} />);
    expect(all(open.root, '.rb-ctl > #dob-year')).toHaveLength(1);
    expect(all(open.root, '.rb-ctl-mark, input[readonly]')).toHaveLength(0);
  });
});
