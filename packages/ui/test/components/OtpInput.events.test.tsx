// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OtpInput } from '../../src/form/index.js';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function box(n: number): HTMLInputElement {
  const input = screen.getByLabelText(`Digit ${n} of 6`);
  if (!(input instanceof HTMLInputElement)) throw new Error(`box ${n} is not an input`);
  return input;
}

function values(): string[] {
  return [1, 2, 3, 4, 5, 6].map((n) => box(n).value);
}

function paste(target: HTMLInputElement, data: string): void {
  fireEvent.paste(target, { clipboardData: { getData: () => data } });
}

function setup(): { onComplete: ReturnType<typeof vi.fn> } {
  const onComplete = vi.fn();
  render(<OtpInput sentTo="+91 98XXXXX210" onComplete={onComplete} />);
  return { onComplete };
}

describe('OtpInput events', () => {
  it('TC-R1-38-50 (1) a digit in box 1 moves the focus to box 2', () => {
    setup();
    box(1).focus();
    fireEvent.input(box(1), { target: { value: '4' } });
    expect(box(1).value).toBe('4');
    expect(document.activeElement).toBe(box(2));
  });

  it('TC-R1-38-50 (1) a letter does not stay in the box and does not move the focus', () => {
    setup();
    box(1).focus();
    fireEvent.input(box(1), { target: { value: 'a' } });
    expect(box(1).value).toBe('');
    expect(document.activeElement).toBe(box(1));
  });

  it('TC-R1-38-50 (1) the 6th typed digit calls onComplete with the code', () => {
    const { onComplete } = setup();
    for (const [n, digit] of ['4', '8', '2', '9', '1', '3'].entries()) {
      fireEvent.input(box(n + 1), { target: { value: digit } });
    }
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('482913');
  });

  it('TC-R1-38-50 (2) Backspace in the empty box 3 moves the focus to box 2', () => {
    setup();
    box(3).focus();
    fireEvent.keyDown(box(3), { key: 'Backspace' });
    expect(document.activeElement).toBe(box(2));
  });

  it('TC-R1-38-50 (2) Backspace in box 1 or in a full box does not move the focus', () => {
    setup();
    box(1).focus();
    fireEvent.keyDown(box(1), { key: 'Backspace' });
    expect(document.activeElement).toBe(box(1));
    fireEvent.input(box(3), { target: { value: '7' } });
    box(3).focus();
    fireEvent.keyDown(box(3), { key: 'Backspace' });
    expect(document.activeElement).toBe(box(3));
  });

  it('TC-R1-38-50 (3) a paste of 482913 fills the 6 boxes and calls onComplete 1 time', () => {
    const { onComplete } = setup();
    box(1).focus();
    paste(box(1), '482913');
    expect(values()).toEqual(['4', '8', '2', '9', '1', '3']);
    expect(document.activeElement).toBe(box(6));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('482913');
  });

  it('TC-R1-38-50 (3) an autofill of the 6 digits in box 1 is the same as a paste', () => {
    const { onComplete } = setup();
    fireEvent.input(box(1), { target: { value: '482913' } });
    expect(values()).toEqual(['4', '8', '2', '9', '1', '3']);
    expect(document.activeElement).toBe(box(6));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('482913');
  });

  it('TC-R1-38-50 (3b) a digit typed into a filled box 1 replaces only box 1', () => {
    // Box 1 has maxlength 6 for an autofill (lead change L8), so it can hold 2 digits after a
    // typed digit. Only the full code is an autofill; a typed digit changes box 1 only.
    const { onComplete } = setup();
    paste(box(1), '482913');
    box(1).focus();
    fireEvent.input(box(1), { target: { value: '45' }, data: '5' });
    expect(values()).toEqual(['5', '8', '2', '9', '1', '3']);
    expect(document.activeElement).toBe(box(2));
    expect(onComplete).toHaveBeenLastCalledWith('582913');
  });

  it('TC-R1-38-50 (4) a paste of "482 913" is the same as (3)', () => {
    const { onComplete } = setup();
    paste(box(1), '482 913');
    expect(values()).toEqual(['4', '8', '2', '9', '1', '3']);
    expect(document.activeElement).toBe(box(6));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('482913');
  });

  it('TC-R1-38-50 (5) a paste of 7 digits keeps the first 6', () => {
    const { onComplete } = setup();
    paste(box(1), '4829135');
    expect(values()).toEqual(['4', '8', '2', '9', '1', '3']);
    expect(document.activeElement).toBe(box(6));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('482913');
  });

  it('TC-R1-38-50 (6) a paste of 5 digits fills boxes 1 to 5 and focuses box 6', () => {
    const { onComplete } = setup();
    paste(box(1), '48291');
    expect(values()).toEqual(['4', '8', '2', '9', '1', '']);
    expect(document.activeElement).toBe(box(6));
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('TC-R1-38-50 (7) a paste drops each character that is not a digit (owner repair 2)', () => {
    // Owner, 2026-12-08: "Remove each non-digit character, as handleInput does. Then fill the
    // boxes." A copied code often has a line end, spaces or a dash.
    for (const pasted of ['123456\n', ' 123 456 ', '123-456']) {
      const { onComplete } = setup();
      box(1).focus();
      paste(box(1), pasted);
      expect(values(), JSON.stringify(pasted)).toEqual(['1', '2', '3', '4', '5', '6']);
      expect(document.activeElement).toBe(box(6));
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith('123456');
      cleanup();
    }
  });

  it('TC-R1-38-50 (7) a paste of 48a913 keeps the 5 digits in boxes 1 to 5', () => {
    const { onComplete } = setup();
    box(1).focus();
    paste(box(1), '48a913');
    expect(values()).toEqual(['4', '8', '9', '1', '3', '']);
    expect(document.activeElement).toBe(box(6));
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('TC-R1-38-50 (8) a paste with no digit changes nothing', () => {
    const { onComplete } = setup();
    fireEvent.input(box(1), { target: { value: '7' } });
    box(1).focus();
    paste(box(1), '');
    paste(box(1), '   ');
    paste(box(1), 'abc-\n');
    expect(values()).toEqual(['7', '', '', '', '', '']);
    expect(document.activeElement).toBe(box(1));
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('TC-R1-38-51 the resend button counts down from 1:00 and then calls onResend 1 time', () => {
    vi.useFakeTimers();
    const onResend = vi.fn();
    const { rerender } = render(
      <OtpInput sentTo="+91 98XXXXX210" resendAfter={60} resendToken={1} onResend={onResend} />,
    );
    const button = screen.getByRole('button', { name: /^Resend OTP/ });
    expect(button.textContent).toBe('Resend OTP in 1:00');
    expect(button.hasAttribute('disabled')).toBe(true);

    act(() => {
      vi.advanceTimersByTime(18_000);
    });
    expect(button.textContent).toBe('Resend OTP in 0:42');
    act(() => {
      vi.advanceTimersByTime(41_000);
    });
    expect(button.textContent).toBe('Resend OTP in 0:01');
    expect(button.hasAttribute('disabled')).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(button.textContent).toBe('Resend OTP');
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(button.className).toBe('rb-btn rb-btn-tertiary');

    // The countdown is not an identifier: no rb-id (and so not the mono font).
    expect(document.querySelectorAll('.rb-id')).toHaveLength(0);

    fireEvent.click(button);
    fireEvent.click(button);
    expect(onResend).toHaveBeenCalledTimes(1);
    expect(button.getAttribute('aria-busy')).toBe('true');
    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    fireEvent.click(button);
    expect(onResend).toHaveBeenCalledTimes(1);

    // The parent sends a new code: a new token starts the count again.
    rerender(
      <OtpInput sentTo="+91 98XXXXX210" resendAfter={60} resendToken={2} onResend={onResend} />,
    );
    expect(button.textContent).toBe('Resend OTP in 1:00');
    expect(button.hasAttribute('disabled')).toBe(true);
    expect(button.hasAttribute('aria-busy')).toBe(false);
  });

  it('TC-R1-38-51 a new resendAfter ends the busy state and starts the count again', () => {
    vi.useFakeTimers();
    const onResend = vi.fn();
    const { rerender } = render(<OtpInput sentTo="x" resendAfter={0} onResend={onResend} />);
    const button = screen.getByRole('button', { name: /^Resend OTP/ });
    expect(button.textContent).toBe('Resend OTP');
    fireEvent.click(button);
    expect(onResend).toHaveBeenCalledTimes(1);
    expect(button.getAttribute('aria-busy')).toBe('true');
    rerender(<OtpInput sentTo="x" resendAfter={90} onResend={onResend} />);
    expect(button.textContent).toBe('Resend OTP in 1:30');
    expect(button.hasAttribute('aria-busy')).toBe(false);
    act(() => {
      vi.advanceTimersByTime(90_000);
    });
    fireEvent.click(button);
    expect(onResend).toHaveBeenCalledTimes(2);
  });

  it('TC-R1-38-51 a failed resend ends the busy state (owner repair 3)', async () => {
    // Owner, 2026-12-08: if onResend fails and the host changes neither resendAfter nor
    // resendToken, the button must not stay disabled. The rejected promise ends the busy state.
    let reject: (reason: unknown) => void = () => undefined;
    const onResend = vi.fn(
      () =>
        new Promise<void>((_resolve, rejectPromise) => {
          reject = rejectPromise;
        }),
    );
    render(<OtpInput sentTo="x" resendAfter={0} onResend={onResend} />);
    const button = screen.getByRole('button', { name: /^Resend OTP/ });
    fireEvent.click(button);
    expect(button.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(button);
    expect(onResend).toHaveBeenCalledTimes(1);
    await act(async () => {
      reject(new Error('network'));
      await Promise.resolve();
    });
    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(button.hasAttribute('disabled')).toBe(false);
    fireEvent.click(button);
    expect(onResend).toHaveBeenCalledTimes(2);
  });

  it('TC-R1-38-51 a resend that throws ends the busy state', () => {
    const onResend = vi.fn(() => {
      throw new Error('network');
    });
    render(<OtpInput sentTo="x" resendAfter={0} onResend={onResend} />);
    const button = screen.getByRole('button', { name: /^Resend OTP/ });
    // React does not throw an error of a click handler to the caller; the browser reports it.
    const reported: unknown[] = [];
    const onError = (event: ErrorEvent): void => {
      event.preventDefault();
      reported.push(event.error);
    };
    window.addEventListener('error', onError);
    try {
      fireEvent.click(button);
    } finally {
      window.removeEventListener('error', onError);
    }
    expect(reported).toEqual([new Error('network')]);
    expect(button.hasAttribute('aria-busy')).toBe(false);
  });
});
