// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { formFixtures } from '../../src/fixtures/form.js';
import { SelectField } from '../../src/form/index.js';
import { all, isAfter, one, renderDom, text } from '../support/form-dom.js';

const DISTRICTS = [
  'Alipurduar',
  'Bankura',
  'Birbhum',
  'Cooch Behar',
  'Dakshin Dinajpur',
  'Darjeeling',
  'Hooghly',
  'Howrah',
  'Jalpaiguri',
  'Jhargram',
  'Kalimpong',
  'Kolkata',
  'Malda',
  'Murshidabad',
  'Nadia',
  'North 24 Parganas',
  'Paschim Bardhaman',
  'Paschim Medinipur',
  'Purba Bardhaman',
  'Purba Medinipur',
  'Purulia',
  'South 24 Parganas',
  'Uttar Dinajpur',
];

const OPTIONS = DISTRICTS.map((d) => ({ value: d.toLowerCase().replace(/ /g, '-'), label: d }));

const DISTRICT = {
  id: 'district',
  label: 'District',
  required: true,
  placeholder: 'Select district',
  options: OPTIONS,
} as const;

describe('SelectField', () => {
  it('TC-R1-38-46 (a) a native select with the empty first option selected', () => {
    expect(OPTIONS).toHaveLength(23);
    const { root } = renderDom(<SelectField {...DISTRICT} />);
    expect(text(one(root, 'label[for="district"]'))).toBe('District*');
    const select = one<HTMLSelectElement>(root, 'select#district');
    expect(select.className).toBe('rb-select');
    expect(select.hasAttribute('required')).toBe(true);
    expect(select.hasAttribute('aria-invalid')).toBe(false);
    const options = all<HTMLOptionElement>(select, 'option');
    expect(options).toHaveLength(24);
    const first = options[0];
    expect(text(first ?? null)).toBe('Select district');
    expect(first?.getAttribute('value')).toBe('');
    expect(first?.hasAttribute('selected')).toBe(true);
    expect(options.slice(1).map((o) => o.textContent)).toEqual(DISTRICTS);
    expect(options.slice(1).map((o) => o.getAttribute('value'))).toEqual(
      OPTIONS.map((o) => o.value),
    );
    expect(options.slice(1).some((o) => o.hasAttribute('selected'))).toBe(false);
  });

  it('TC-R1-38-46 (b) the error is under the select and in aria-describedby', () => {
    const { root } = renderDom(<SelectField {...DISTRICT} error="Select your district" />);
    const select = one(root, 'select#district');
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(select.getAttribute('aria-describedby')).toBe('district-error');
    const error = one(root, '#district-error');
    expect(error.className).toBe('rb-error-msg');
    expect(text(error)).toBe('Select your district');
    expect(isAfter(select, error)).toBe(true);
    expect(one(root, '.rb-field').classList.contains('rb-field-error')).toBe(true);
  });

  it('TC-R1-38-46 (c) a given value is selected; a hint comes first in aria-describedby', () => {
    const { root } = renderDom(
      <SelectField
        id="district"
        label="District"
        hint="The district of your permanent address"
        error="Select your district"
        name="district"
        options={OPTIONS}
        defaultValue="nadia"
      />,
    );
    const select = one(root, 'select#district');
    expect(select.getAttribute('name')).toBe('district');
    expect(select.getAttribute('aria-describedby')).toBe('district-hint district-error');
    expect(one(root, 'option[value="nadia"]').hasAttribute('selected')).toBe(true);
    expect(all(root, 'option[value=""]')).toHaveLength(0);
    expect(text(one(root, 'label .rb-optional'))).toBe('(optional)');
  });

  it('TC-R1-38-46 (fixture) select-field renders in English and Bengali', () => {
    for (const lang of ['en', 'bn'] as const) {
      const fixture = formFixtures['select-field'];
      if (fixture === undefined) throw new Error('no fixture select-field');
      const { html, root } = renderDom(fixture.render({ lang, params: {} }));
      expect(html).not.toContain(' style="');
      expect(all(root, 'select.rb-select').length).toBeGreaterThanOrEqual(2);
    }
  });
});
