// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { formFixtures } from '../../src/fixtures/form.js';
import { OtpInput } from '../../src/form/index.js';
import { all, isAfter, one, renderDom, text } from '../support/form-dom.js';

describe('OtpInput', () => {
  it('TC-R1-38-49 (a) 6 boxes in a fieldset; only box 1 has one-time-code; no value', () => {
    const { html, root } = renderDom(<OtpInput sentTo="+91 98XXXXX210" />);
    const fieldset = one(root, 'fieldset.rb-fieldset');
    expect(text(one(fieldset, 'legend.rb-legend'))).toBe('Enter the 6-digit OTP');
    expect(text(fieldset)).toContain('Sent to +91 98XXXXX210');
    const inputs = all(root, '.rb-otp input');
    expect(inputs).toHaveLength(6);
    expect(all(root, 'input')).toHaveLength(6);
    expect(inputs.map((i) => i.getAttribute('aria-label'))).toEqual([
      'Digit 1 of 6',
      'Digit 2 of 6',
      'Digit 3 of 6',
      'Digit 4 of 6',
      'Digit 5 of 6',
      'Digit 6 of 6',
    ]);
    // Box 1 takes the 6 digits of an autofill (a browser cuts autofill text to maxlength), then
    // fills the boxes; boxes 2 to 6 take 1 digit (lead change L8).
    expect(inputs.map((i) => i.getAttribute('maxlength'))).toEqual(['6', '1', '1', '1', '1', '1']);
    for (const input of inputs) {
      expect(input.getAttribute('inputmode')).toBe('numeric');
      expect(input.hasAttribute('value')).toBe(false);
      expect(input.hasAttribute('aria-invalid')).toBe(false);
    }
    expect(inputs[0]?.getAttribute('autocomplete')).toBe('one-time-code');
    // R1-151: a browser does not fill or keep the other boxes.
    expect(inputs.slice(1).every((i) => i.getAttribute('autocomplete') === 'off')).toBe(true);
    expect(html).not.toContain('value=');
    expect(all(root, '.rb-error-msg')).toHaveLength(0);
  });

  it('TC-R1-38-49 (a) the props have no code, value or defaultValue (type check)', () => {
    const elements = [
      // @ts-expect-error A code never comes from the server (design §16).
      <OtpInput key="1" sentTo="x" code="123456" />,
      // @ts-expect-error A code never comes from the server (design §16).
      <OtpInput key="2" sentTo="x" value="123456" />,
      // @ts-expect-error A code never comes from the server (design §16).
      <OtpInput key="3" sentTo="x" defaultValue="123456" />,
    ];
    expect(elements).toHaveLength(3);
  });

  it('TC-R1-122-12 a long wait shows the hours', () => {
    const button = (seconds: number, lang: 'en' | 'bn') =>
      renderDom(<OtpInput sentTo="x" lang={lang} resendAfter={seconds} />).root.textContent;
    expect(button(3599, 'en')).toMatch(/(?<![\d:])59:59(?![\d:])/);
    expect(button(3600, 'en')).toContain('1:00:00');
    expect(button(50_399, 'en')).toContain('13:59:59');
    expect(button(50_399, 'bn')).toContain('১৩:৫৯:৫৯');
  });

  it('TC-R1-38-49 (b) with an error each box is invalid and the message is under the boxes', () => {
    const message = 'The OTP is wrong. Check the SMS and try again.';
    const { root } = renderDom(<OtpInput sentTo="+91 98XXXXX210" error={message} />);
    const inputs = all(root, '.rb-otp input');
    expect(inputs.every((i) => i.getAttribute('aria-invalid') === 'true')).toBe(true);
    const error = one(root, '.rb-error-msg');
    expect(error.classList.contains('rb-otp-error')).toBe(true);
    expect(text(error)).toBe(message);
    expect(isAfter(one(root, '.rb-otp'), error)).toBe(true);
    const describedBy = inputs[0]?.getAttribute('aria-describedby') ?? '';
    expect(describedBy.split(' ')).toContain(error.id);
  });

  it('TC-R1-38-49 (c) Bengali texts with Bengali digits', () => {
    const { root } = renderDom(<OtpInput sentTo="+91 98XXXXX210" lang="bn" resendAfter={42} />);
    expect(text(one(root, 'legend'))).toBe('৬ সংখ্যার ওটিপি লিখুন');
    expect(all(root, '.rb-otp input')[0]?.getAttribute('aria-label')).toBe(
      '৬টির মধ্যে ১ নম্বর সংখ্যা',
    );
    expect(text(one(root, 'button:not(.rb-otp-show)'))).toBe('০:৪২ পরে আবার ওটিপি পাঠান');
  });

  it('R1-22 P22 o a host can give the legend (2 OTP fields on 1 page have 2 names)', () => {
    const { root } = renderDom(
      <OtpInput
        sentTo=""
        hint="We sent another OTP to your e-mail address."
        legend="OTP from the e-mail"
      />,
    );
    expect(text(one(root, 'legend.rb-legend'))).toBe('OTP from the e-mail');
    expect(text(one(root, 'fieldset.rb-fieldset'))).toContain(
      'We sent another OTP to your e-mail address.',
    );
    // Without a legend the default text stays.
    const plain = renderDom(<OtpInput sentTo="x" />).root;
    expect(text(one(plain, 'legend.rb-legend'))).toBe('Enter the 6-digit OTP');
  });

  it('TC-R1-38-49 (fixture) otp-input shows the error with ?error=1', () => {
    const fixture = formFixtures['otp-input'];
    if (fixture === undefined) throw new Error('no fixture otp-input');
    for (const lang of ['en', 'bn'] as const) {
      const plain = renderDom(fixture.render({ lang, params: {} }));
      expect(plain.html).not.toContain(' style="');
      expect(all(plain.root, '.rb-otp input')).toHaveLength(6);
      expect(all(plain.root, '[aria-invalid]')).toHaveLength(0);
      const withError = renderDom(fixture.render({ lang, params: { error: '1' } }));
      expect(all(withError.root, '.rb-otp input[aria-invalid="true"]')).toHaveLength(6);
      expect(all(withError.root, '.rb-error-msg')).toHaveLength(1);
    }
  });

  // R1-105: 1 form with 2 codes. A new set replaces the 2 codes, so only 1 field has the button, and
  // 1 message is for the 2 fields.
  it('TC-R1-105-87 (OtpInput) resend false gives no resend button; errorId names a shared message', () => {
    const plain = renderDom(<OtpInput sentTo="" hint="x" />);
    expect(all(plain.root, 'button:not(.rb-otp-show)')).toHaveLength(1);
    const { root } = renderDom(
      <OtpInput sentTo="" hint="x" resend={false} errorId="codes-error" />,
    );
    // R1-151: each field keeps its button that shows the digits.
    expect(all(root, 'button:not(.rb-otp-show)')).toHaveLength(0);
    expect(all(root, 'button.rb-otp-show')).toHaveLength(1);
    expect(all(root, '.rb-error-msg')).toHaveLength(0);
    const inputs = all(root, '.rb-otp input');
    for (const input of inputs) expect(input.getAttribute('aria-invalid')).toBe('true');
    const ids = (inputs[0]?.getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe('codes-error');
  });
});
