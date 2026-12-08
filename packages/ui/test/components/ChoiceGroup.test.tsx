// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { formFixtures } from '../../src/fixtures/form.js';
import { ChoiceGroup } from '../../src/form/index.js';
import { all, isAfter, one, renderDom, text } from '../support/form-dom.js';

const CATEGORIES = ['General (Unreserved)', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'];
const OPTIONS = CATEGORIES.map((c) => ({ value: c, label: c }));

describe('ChoiceGroup', () => {
  it('TC-R1-38-47 (a) a radio group in the order of the Board, with no choice made', () => {
    const { root } = renderDom(
      <ChoiceGroup type="radio" name="category" legend="Category" options={OPTIONS} />,
    );
    const fieldset = one(root, 'fieldset.rb-fieldset');
    const legend = one(fieldset, 'legend.rb-legend');
    expect(legend.firstChild?.textContent?.trim()).toBe('Category');
    const inputs = all<HTMLInputElement>(fieldset, 'input');
    expect(inputs).toHaveLength(6);
    expect(inputs.every((i) => i.getAttribute('type') === 'radio')).toBe(true);
    expect(inputs.every((i) => i.getAttribute('name') === 'category')).toBe(true);
    expect(inputs.map((i) => i.getAttribute('value'))).toEqual(CATEGORIES);
    expect(inputs.filter((i) => i.hasAttribute('checked'))).toHaveLength(0);
    for (const [n, input] of inputs.entries()) {
      const label = input.closest('label');
      expect(label?.className).toBe('rb-choice');
      expect(text(label)).toBe(CATEGORIES[n]);
    }
    expect(fieldset.hasAttribute('aria-describedby')).toBe(false);
    expect(all(root, '.rb-error-msg')).toHaveLength(0);
  });

  it('TC-R1-38-47 (b) a checkbox group', () => {
    const { root } = renderDom(
      <ChoiceGroup type="checkbox" name="category" legend="Category" options={OPTIONS} />,
    );
    const inputs = all(root, 'input');
    expect(inputs).toHaveLength(6);
    expect(inputs.every((i) => i.getAttribute('type') === 'checkbox')).toBe(true);
    expect(inputs.filter((i) => i.hasAttribute('checked'))).toHaveLength(0);
  });

  it('TC-R1-38-47 (c) the error is under the group and each input is invalid', () => {
    const { root } = renderDom(
      <ChoiceGroup
        type="radio"
        name="category"
        legend="Category"
        required
        hint="Choose the category on your certificate."
        error="Select your category"
        options={OPTIONS}
      />,
    );
    const fieldset = one(root, 'fieldset');
    const error = one(root, '#category-error');
    expect(error.className).toBe('rb-error-msg');
    expect(text(error)).toBe('Select your category');
    expect(fieldset.lastElementChild).toBe(error);
    expect(isAfter(one(root, '.rb-choices'), error)).toBe(true);
    expect(fieldset.getAttribute('aria-describedby')).toBe('category-hint category-error');
    const inputs = all(root, 'input');
    expect(inputs.every((i) => i.getAttribute('aria-invalid') === 'true')).toBe(true);
    expect(inputs.every((i) => i.hasAttribute('required'))).toBe(true);
    expect(one(root, 'legend').innerHTML).toBe(
      'Category<span class="rb-req" aria-hidden="true">*</span>',
    );
  });

  it('TC-R1-38-47 (d) inline layout, option hints and given values', () => {
    const { root } = renderDom(
      <ChoiceGroup
        type="checkbox"
        name="special"
        legend="Special categories"
        inline
        required
        options={[
          { value: 'ex', label: 'I am an ex-serviceman', hint: 'Upload your discharge book' },
          { value: 'hg', label: 'I am a Home Guard volunteer' },
        ]}
        defaultValues={['hg']}
      />,
    );
    expect(one(root, '.rb-choices').className).toBe('rb-choices rb-choices-inline');
    const [ex, hg] = all<HTMLInputElement>(root, 'input');
    expect(ex?.hasAttribute('checked')).toBe(false);
    expect(hg?.hasAttribute('checked')).toBe(true);
    // A required checkbox group does not make each box required.
    expect(ex?.hasAttribute('required')).toBe(false);
    const card = ex?.closest('label');
    expect(card?.className).toBe('rb-choice rb-choice-card');
    expect(text(one(card ?? root, 'small'))).toBe('Upload your discharge book');
  });

  it('TC-R1-38-47 (fixture) choice-group never pre-selects a choice', () => {
    for (const lang of ['en', 'bn'] as const) {
      const fixture = formFixtures['choice-group'];
      if (fixture === undefined) throw new Error('no fixture choice-group');
      const { html, root } = renderDom(fixture.render({ lang, params: {} }));
      expect(html).not.toContain(' style="');
      expect(all(root, 'input[type="radio"]').length).toBeGreaterThanOrEqual(6);
      expect(all(root, 'input[type="radio"][checked]')).toHaveLength(0);
    }
  });
});
