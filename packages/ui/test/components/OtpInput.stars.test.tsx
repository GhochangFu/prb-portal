// @vitest-environment jsdom
// R1-151 point 1: the 6 digits of an OTP are hidden, and 1 button shows and hides them.
import { cleanup, fireEvent, render } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OtpInput } from '../../src/form/index.js';
import type { OtpInputProps } from '../../src/form/index.js';

afterEach(cleanup);

const CODE = ['4', '8', '2', '9', '1', '3'];
const SHOW = { en: 'Show OTP', bn: 'ওটিপি দেখান' } as const;

/** The parts of the OTP field `n` of the page. */
function field(container: HTMLElement, n = 0) {
  const group = container.querySelectorAll('fieldset')[n];
  if (group === undefined) throw new Error(`no field ${String(n)}`);
  const row = group.querySelector<HTMLElement>('.rb-otp');
  const button = group.querySelector<HTMLButtonElement>('button.rb-otp-show');
  if (row === null || button === null) throw new Error('no boxes or no button');
  const boxes = [...row.querySelectorAll('input')];
  return {
    group,
    row,
    button,
    boxes,
    box: (index: number): HTMLInputElement => boxes[index - 1] as HTMLInputElement,
    values: () => boxes.map((box) => box.value),
    /** The CSS hides the digits of a row with no `data-shown` (OtpInput.stars-style.test.ts). */
    shown: () => row.hasAttribute('data-shown'),
  };
}

function setup(props: Partial<OtpInputProps> = {}) {
  const onComplete = vi.fn();
  const element = (more: Partial<OtpInputProps> = {}) => (
    <OtpInput sentTo="+91 98XXXXX210" name="otp" onComplete={onComplete} {...props} {...more} />
  );
  const view = render(element());
  return {
    onComplete,
    again: (more: Partial<OtpInputProps>) => {
      view.rerender(element(more));
    },
    container: view.container,
    ...field(view.container),
  };
}

function paste(target: HTMLInputElement, data: string): void {
  fireEvent.paste(target, { clipboardData: { getData: () => data } });
}

describe('the OTP as stars', () => {
  it('TC-R1-151-01 the digits are hidden at the start, with 1 button in the language of the page', () => {
    for (const lang of ['en', 'bn'] as const) {
      const { shown, button, group, row } = setup({ lang });
      expect(shown(), lang).toBe(false);
      expect(group.querySelectorAll('button.rb-otp-show')).toHaveLength(1);
      expect(button.type).toBe('button');
      expect(button.textContent).toBe(SHOW[lang]);
      expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
      expect(button.getAttribute('aria-pressed')).toBe('false');
      expect(button.hidden).toBe(false);
      expect(row.contains(button)).toBe(false);
      cleanup();
    }
    expect(SHOW.bn).not.toMatch(/[A-Za-z]/);
  });

  it('TC-R1-151-02 the button shows and hides all 6 digits and tells its state', () => {
    const { button, box, shown, values } = setup();
    paste(box(1), '482913');
    for (const on of [true, false, true]) {
      fireEvent.click(button);
      expect(shown()).toBe(on);
      expect(button.getAttribute('aria-pressed')).toBe(String(on));
      expect(button.textContent).toBe('Show OTP');
      expect(values()).toEqual(CODE);
    }
  });

  it('TC-R1-151-03 the button does not submit the form, and the 6 values do not depend on it', () => {
    const onSubmit = vi.fn((event: React.SyntheticEvent<HTMLFormElement>) => {
      event.preventDefault();
      return new FormData(event.currentTarget).getAll('otp');
    });
    const onComplete = vi.fn();
    const { container } = render(
      <form onSubmit={onSubmit}>
        <OtpInput sentTo="x" name="otp" onComplete={onComplete} />
        <button type="submit" id="send">
          Send
        </button>
      </form>,
    );
    const { button, box } = field(container);
    const send = container.querySelector('#send') as HTMLElement;
    paste(box(1), '482913');
    fireEvent.click(send);
    fireEvent.click(button);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledTimes(1);
    fireEvent.click(send);
    expect(onSubmit.mock.results.map(({ value }) => value as unknown)).toEqual([CODE, CODE]);
  });

  it('TC-R1-151-04 a new code hides the digits again, another render does not', () => {
    const { button, shown, again } = setup({ resendAfter: 60, resendToken: 1 });
    for (const token of [2, 3]) {
      fireEvent.click(button);
      again({ resendAfter: 60, resendToken: token - 1 });
      expect(shown()).toBe(true);
      again({ resendAfter: 60, resendToken: token - 1, error: 'Wrong OTP' });
      expect(shown()).toBe(true);
      again({ resendAfter: 60, resendToken: token });
      expect(shown()).toBe(false);
      expect(button.getAttribute('aria-pressed')).toBe('false');
    }
  });

  for (const on of [false, true]) {
    const state = on ? 'shown' : 'hidden';

    it(`TC-R1-151-05 the keyboard works as before (${state})`, () => {
      const { button, box, values, onComplete } = setup();
      if (on) fireEvent.click(button);
      box(1).focus();
      fireEvent.input(box(1), { target: { value: 'a' } });
      expect(values()[0]).toBe('');
      expect(document.activeElement).toBe(box(1));
      for (const [index, digit] of CODE.entries()) {
        fireEvent.input(box(index + 1), { target: { value: digit } });
        expect(document.activeElement).toBe(box(Math.min(index + 2, 6)));
      }
      expect(onComplete).toHaveBeenCalledExactlyOnceWith('482913');
      fireEvent.input(box(1), { target: { value: '45' }, data: '5' });
      expect(values()).toEqual(['5', '8', '2', '9', '1', '3']);
      fireEvent.input(box(3), { target: { value: '' } });
      box(3).focus();
      fireEvent.keyDown(box(3), { key: 'Backspace' });
      expect(document.activeElement).toBe(box(2));
    });

    it(`TC-R1-151-06 a paste and the fill from an SMS work as before (${state})`, () => {
      const { button, box, values } = setup();
      if (on) fireEvent.click(button);
      const clear = (): void => {
        for (let n = 1; n <= 6; n += 1) box(n).value = '';
      };
      for (const text of ['482913', '482 913', '4829137', '৪৮২৯১৩']) {
        paste(box(1), text);
        expect(values(), text).toEqual(CODE);
        clear();
      }
      paste(box(1), '48291');
      expect(values()).toEqual(['4', '8', '2', '9', '1', '']);
      expect(document.activeElement).toBe(box(6));
      paste(box(1), 'abc');
      expect(values()).toEqual(['4', '8', '2', '9', '1', '']);
      clear();
      fireEvent.input(box(1), { target: { value: '482913' } });
      expect(values()).toEqual(CODE);
    });

    it(`TC-R1-151-07 the attributes of the boxes: an SMS fills them, no password manager does (${state})`, () => {
      const { button, boxes } = setup();
      if (on) fireEvent.click(button);
      expect(boxes.map((box) => box.getAttribute('autocomplete'))).toEqual([
        'one-time-code',
        ...Array<string>(5).fill('off'),
      ]);
      expect(boxes.map((box) => box.maxLength)).toEqual([6, 1, 1, 1, 1, 1]);
      expect(boxes.map((box) => box.type)).toEqual(Array<string>(6).fill('text'));
      expect(
        boxes.every(
          (box) => box.inputMode === 'numeric' || box.getAttribute('inputmode') === 'numeric',
        ),
      ).toBe(true);
      expect(boxes.map((box) => box.getAttribute('aria-label'))).toEqual(
        [1, 2, 3, 4, 5, 6].map((n) => `Digit ${String(n)} of 6`),
      );
    });
  }

  it('TC-R1-151-08 the code is never in the markup', () => {
    const server = renderToString(<OtpInput sentTo="x" name="otp" />);
    expect(server).not.toContain('value=');
    // Before the scripts run, the button can do nothing: it is hidden.
    expect(server).toMatch(/<button[^>]*rb-otp-show[^>]*hidden=""/);
    const { button, box, container } = setup();
    const check = (): void => {
      expect(container.innerHTML).not.toContain('value=');
      expect(container.innerHTML).not.toContain('482913');
      expect(container.textContent).not.toMatch(/4\s*8\s*2\s*9\s*1\s*3/);
    };
    paste(box(1), '482913');
    check();
    fireEvent.click(button);
    check();
    fireEvent.click(button);
    check();
  });

  it('TC-R1-151-09 2 fields on 1 page have 2 buttons that work alone', () => {
    const page = (token: number) => (
      <form>
        <OtpInput sentTo="" legend="OTP from the SMS" resendToken={token} resend={false} />
        <OtpInput sentTo="" legend="OTP from the e-mail" resendToken={token} />
      </form>
    );
    const view = render(page(1));
    const [sms, email] = [field(view.container, 0), field(view.container, 1)];
    fireEvent.click(sms.button);
    expect([sms.shown(), email.shown()]).toEqual([true, false]);
    fireEvent.click(email.button);
    expect([sms.shown(), email.shown()]).toEqual([true, true]);
    const described = [sms, email].map(({ button }) => {
      const id = button.getAttribute('aria-describedby') ?? '';
      return document.getElementById(id)?.textContent;
    });
    expect(described).toEqual(['OTP from the SMS', 'OTP from the e-mail']);
    view.rerender(page(2));
    expect([sms.shown(), email.shown()]).toEqual([false, false]);
  });

  it('TC-R1-151-10 an error stays an error of the boxes, not of the button', () => {
    const { boxes, button } = setup({ id: 'otp-1', error: 'The OTP is wrong.' });
    expect(boxes.every((box) => box.getAttribute('aria-invalid') === 'true')).toBe(true);
    expect(boxes[0]?.id).toBe('otp-1');
    const ids = (boxes[0]?.getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toContain(
      'The OTP is wrong.',
    );
    expect(button.hasAttribute('aria-invalid')).toBe(false);
  });
});
