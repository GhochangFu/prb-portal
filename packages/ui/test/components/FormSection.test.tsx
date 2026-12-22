// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { formFixtures } from '../../src/fixtures/form.js';
import { FormSection } from '../../src/form/index.js';
import { all, isAfter, one, renderDom, text } from '../support/form-dom.js';

const PROPS = {
  title: 'Communication and other details',
  status: 'Draft saved at 5:42 pm',
  backHref: '/apply/s1',
  backLabel: 'Back to personal details',
  primaryLabel: 'Save and continue',
} as const;

describe('FormSection', () => {
  it('TC-R1-38-53 one panel with a head, a body and a foot, and 1 primary button', () => {
    const { root } = renderDom(
      <FormSection {...PROPS}>
        <p className="child">The fields</p>
      </FormSection>,
    );
    const section = one(root, 'section.rb-panel');
    const head = one(section, '.rb-panel-head');
    expect(head.className).toBe('rb-panel-head rb-panel-head-row');
    const h2 = one(head, 'h2');
    expect(text(h2)).toBe('Communication and other details');
    expect(text(h2)).not.toMatch(/\d/);
    expect(section.getAttribute('aria-labelledby')).toBe(h2.id);
    expect(h2.id).not.toBe('');
    const status = one(head, '[role="status"]');
    expect(status.className).toBe('rb-saved');
    expect(text(status)).toBe('Draft saved at 5:42 pm');

    const stitch = one(section, 'hr.rb-stitch');
    expect(isAfter(head, stitch)).toBe(true);
    const body = one(section, '.rb-panel-body');
    expect(isAfter(stitch, body)).toBe(true);
    const note = body.firstElementChild;
    expect(note?.className).toBe('rb-small rb-muted rb-req-note');
    expect(text(note)).toBe('Fields marked * are required.');
    expect(text(one(body, '.child'))).toBe('The fields');

    const foot = one(section, '.rb-panel-foot');
    const back = foot.firstElementChild;
    expect(back?.tagName).toBe('A');
    expect(back?.getAttribute('href')).toBe('/apply/s1');
    expect(back?.className).toBe('rb-btn rb-btn-tertiary rb-back');
    expect(text(back)).toBe('Back to personal details');
    const primaries = all(section, '.rb-btn-primary');
    expect(primaries).toHaveLength(1);
    expect(primaries[0]?.parentElement).toBe(foot);
    expect(primaries[0]?.tagName).toBe('BUTTON');
    expect(primaries[0]?.getAttribute('type')).toBe('submit');
    expect(text(primaries[0] ?? null)).toBe('Save and continue');
  });

  it('TC-R1-38-53 (b) the lead, the id and the Bengali note; no status, no foot', () => {
    const { root } = renderDom(
      <FormSection title="যোগাযোগ" lang="bn" id="s2" lead="আপনার ঠিকানা লিখুন।" />,
    );
    const section = one(root, 'section');
    expect(section.id).toBe('s2');
    expect(text(one(root, '.rb-panel-head p'))).toBe('আপনার ঠিকানা লিখুন।');
    expect(all(root, '[role="status"]')).toHaveLength(0);
    expect(text(one(root, '.rb-req-note'))).toBe('* চিহ্ন দেওয়া ঘরগুলি পূরণ করা আবশ্যক।');
    expect(all(root, '.rb-panel-foot')).toHaveLength(0);
    expect(all(root, '.rb-btn-primary')).toHaveLength(0);
  });

  it('TC-R1-38-53 (fixture) the 10 form fixtures; form-section and form-fields', () => {
    expect(Object.keys(formFixtures).sort()).toEqual(
      [
        'choice-group',
        'date-of-birth',
        'error-summary',
        'field-types',
        'file-upload',
        'form-fields',
        'form-section',
        'otp-input',
        'select-field',
        'text-field',
      ].sort(),
    );
    for (const lang of ['en', 'bn'] as const) {
      for (const [name, fixture] of Object.entries(formFixtures)) {
        const { html } = renderDom(fixture.render({ lang, params: {} }));
        expect(html, name).not.toContain(' style="');
      }
      const section = formFixtures['form-section'];
      if (section === undefined) throw new Error('no fixture form-section');
      expect(
        all(renderDom(section.render({ lang, params: {} })).root, '.rb-btn-primary'),
      ).toHaveLength(1);

      const fields = formFixtures['form-fields'];
      if (fields === undefined) throw new Error('no fixture form-fields');
      const { root } = renderDom(fields.render({ lang, params: {} }));
      const outside = (selector: string, parent: string) =>
        all(root, selector).filter((e) => e.closest(parent) === null);
      const groups = (type: string) =>
        all(root, 'fieldset').filter((f) => f.querySelector(`input[type="${type}"]`) !== null);
      expect(outside('input.rb-input', '.rb-dob')).toHaveLength(1);
      expect(all(root, 'select.rb-select')).toHaveLength(1);
      expect(groups('radio')).toHaveLength(1);
      expect(groups('checkbox')).toHaveLength(1);
      expect(all(root, '.rb-dob')).toHaveLength(1);
      expect(all(root, '.rb-otp')).toHaveLength(1);
      const buttons = outside('.rb-btn', '.rb-otp-meta');
      expect(buttons).toHaveLength(2);
      expect(buttons.filter((b) => b.classList.contains('rb-btn-sm'))).toHaveLength(1);
    }
  });
});
