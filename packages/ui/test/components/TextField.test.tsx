// @vitest-environment jsdom
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { formFixtures } from '../../src/fixtures/form.js';
import { TextField } from '../../src/form/index.js';
import { all, isAfter, one, renderDom, text } from '../support/form-dom.js';

const MOBILE = {
  id: 'mobile',
  label: 'Mobile number',
  hint: 'We send the OTP to this number.',
  prefix: '+91',
  required: true,
  autoComplete: 'tel-national',
  inputMode: 'numeric',
  maxLength: 10,
} as const;

describe('TextField', () => {
  it('TC-R1-38-45 (a) a required field with a hint and a prefix', () => {
    const { root } = renderDom(<TextField {...MOBILE} />);
    const label = one(root, 'label[for="mobile"]');
    expect(label.className).toBe('rb-label');
    expect(label.innerHTML).toBe('Mobile number<span class="rb-req" aria-hidden="true">*</span>');
    expect(text(one(root, '#mobile-hint'))).toBe('We send the OTP to this number.');
    const input = one(root, 'input#mobile', HTMLInputElement);
    expect(input.hasAttribute('required')).toBe(true);
    expect(input.getAttribute('aria-describedby')).toBe('mobile-hint');
    expect(input.getAttribute('autocomplete')).toBe('tel-national');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.getAttribute('maxlength')).toBe('10');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    const group = input.parentElement;
    expect(group?.classList.contains('rb-input-group')).toBe(true);
    const affix = input.previousElementSibling;
    expect(affix?.className).toBe('rb-input-affix');
    expect(text(affix)).toBe('+91');
    expect(all(root, '.rb-error-msg')).toHaveLength(0);
    expect(all(root, '.rb-optional')).toHaveLength(0);
  });

  it('TC-R1-38-45 (b) the error comes after the input and is in aria-describedby', () => {
    const { root } = renderDom(
      <TextField {...MOBILE} error="Enter your mobile number as 10 digits" />,
    );
    const input = one(root, 'input#mobile');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('mobile-hint mobile-error');
    const error = one(root, '#mobile-error');
    expect(error.tagName).toBe('P');
    expect(error.className).toBe('rb-error-msg');
    expect(text(error)).toBe('Enter your mobile number as 10 digits');
    expect(isAfter(input, error)).toBe(true);
    expect(one(error, 'svg', SVGElement).getAttribute('aria-hidden')).toBe('true');
    expect(one(root, '.rb-field').classList.contains('rb-field-error')).toBe(true);
  });

  it('TC-R1-38-45 (c) a Bengali label stays as it is and ends with the optional text', () => {
    const { root } = renderDom(<TextField id="mobile" label="মোবাইল নম্বর" lang="bn" />);
    const label = one(root, 'label[for="mobile"]');
    expect(label.firstChild?.textContent).toBe('মোবাইল নম্বর ');
    expect(text(one(label, '.rb-optional'))).toBe('(ঐচ্ছিক)');
    expect(text(label)).toBe('মোবাইল নম্বর (ঐচ্ছিক)');
    expect(all(root, '.rb-req')).toHaveLength(0);
    expect(one(root, 'input#mobile').hasAttribute('required')).toBe(false);
  });

  it('TC-R1-38-45 (d) width, suffix, type, name, value and read-only go to the input', () => {
    const { root } = renderDom(
      <TextField
        id="height"
        label="Height"
        suffix="cm"
        width="xs"
        name="height"
        type="tel"
        defaultValue="160"
        readOnly
      />,
    );
    const input = one(root, 'input#height', HTMLInputElement);
    expect(input.className).toBe('rb-input');
    expect(input.getAttribute('name')).toBe('height');
    expect(input.getAttribute('type')).toBe('tel');
    expect(input.getAttribute('value')).toBe('160');
    expect(input.hasAttribute('readonly')).toBe(true);
    expect(input.hasAttribute('aria-describedby')).toBe(false);
    const group = one(root, '.rb-input-group');
    expect(group.className).toBe('rb-input-group rb-w-xs');
    expect(text(input.nextElementSibling)).toBe('cm');

    const plain = renderDom(<TextField id="pin" label="PIN code" width="sm" />).root;
    expect(one(plain, 'input#pin').className).toBe('rb-input rb-w-sm');
    expect(one(plain, 'input#pin').getAttribute('type')).toBe('text');
  });

  it('TC-R1-97-99 TextField describes the box with 1 more element', () => {
    const describedBy = (element: ReactElement): string | null =>
      one(renderDom(element).root, 'input#pw').getAttribute('aria-describedby');
    const base = { id: 'pw', label: 'Password', type: 'password' } as const;
    for (const showPassword of [undefined, true]) {
      const props = { ...base, showPassword };
      // The order is hint, the other element, error, success. `one` reads the server markup.
      expect(
        describedBy(<TextField {...props} hint="Hint" error="Error" describedBy="rule" />),
      ).toBe('pw-hint rule pw-error');
      expect(describedBy(<TextField {...props} hint="Hint" describedBy="rule" />)).toBe(
        'pw-hint rule',
      );
      expect(describedBy(<TextField {...props} describedBy="rule" />)).toBe('rule');
      expect(describedBy(<TextField {...props} success="Good" describedBy="rule" />)).toBe(
        'rule pw-success',
      );
      // No new element and no other class: only the attribute is different.
      const withRule = renderToStaticMarkup(<TextField {...props} describedBy="rule" />);
      const without = renderToStaticMarkup(<TextField {...props} />);
      expect(withRule.replace(' aria-describedby="rule"', '')).toBe(without);
      expect(without).not.toContain('aria-describedby');
    }
  });

  it('TC-R1-107-59 (inputLang) the content can have another language than the label', () => {
    for (const more of [{}, { success: undefined }] as const) {
      const { root } = renderDom(
        <TextField id="name-bn" label="Bengali name" inputLang="bn" required {...more} />,
      );
      expect(one(root, 'input#name-bn').getAttribute('lang')).toBe('bn');
      expect(all(root, '[lang]')).toHaveLength(1);
    }
    const { root } = renderDom(<TextField id="name-en" label="English name" />);
    expect(one(root, 'input#name-en').hasAttribute('lang')).toBe(false);
  });

  it('TC-R1-38-45 (fixture) text-field shows the 3 cases in English and Bengali', () => {
    for (const lang of ['en', 'bn'] as const) {
      const fixture = formFixtures['text-field'];
      if (fixture === undefined) throw new Error('no fixture text-field');
      const { html, root } = renderDom(fixture.render({ lang, params: {} }));
      expect(html).not.toContain(' style="');
      expect(all(root, 'input.rb-input').length).toBeGreaterThanOrEqual(3);
      expect(all(root, '.rb-error-msg').length).toBeGreaterThanOrEqual(1);
    }
  });
});
