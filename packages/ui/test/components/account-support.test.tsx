// @vitest-environment jsdom
// The small changes of the UI parts for the account screens (R1-44 Task 2).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OtpInput, TextField } from '../../src/form/index.js';
import { Button } from '../../src/primitives/index.js';
import { toAsciiDigits } from '../../src/text/index.js';

afterEach(cleanup);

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

describe('OtpInput for the account screens', () => {
  it('TC-R1-44-12 (ui) a paste of Bengali digits fills the 6 boxes with ASCII digits', () => {
    for (const data of ['১২৩৪৫৬', ' 123 456 ', '123456']) {
      const { onComplete } = setup();
      paste(box(1), data);
      expect(values()).toEqual(['1', '2', '3', '4', '5', '6']);
      expect(onComplete).toHaveBeenCalledTimes(1);
      expect(onComplete).toHaveBeenCalledWith('123456');
      cleanup();
    }
  });

  it('TC-R1-44-12 (ui) a typed Bengali digit goes into the box as an ASCII digit', () => {
    setup();
    box(1).focus();
    fireEvent.input(box(1), { target: { value: '৪' } });
    expect(box(1).value).toBe('4');
    expect(document.activeElement).toBe(box(2));
  });

  it('TC-R1-44-12 (ui) a paste of 12a456 keeps the 5 digits (owner repair 2 of R1-38)', () => {
    const { onComplete } = setup();
    paste(box(1), '12a456');
    expect(values()).toEqual(['1', '2', '4', '5', '6', '']);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('TC-R1-44-57 (ui) the hint replaces the line Sent to', () => {
    const hint = 'If the details match an account, we sent an OTP.';
    render(<OtpInput sentTo="" hint={hint} />);
    const ids = (box(1).getAttribute('aria-describedby') ?? '').split(' ');
    const described = ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
    expect(described).toContain(hint);
    expect(screen.queryByText(/Sent to/)).toBeNull();
  });
});

describe('TextField for the account screens', () => {
  it('TC-R1-44-17 (ui) TextField gives spellcheck="false"', () => {
    render(<TextField id="e" label="Email ID" type="email" required spellCheck={false} />);
    expect(screen.getByRole('textbox').getAttribute('spellcheck')).toBe('false');
    cleanup();
    render(<TextField id="e" label="Email ID" type="email" required />);
    expect(screen.getByRole('textbox').hasAttribute('spellcheck')).toBe(false);
  });
});

describe('Button for the account screens', () => {
  it('TC-R1-44-13 (ui) an inactive button has aria-disabled, its description and no action', () => {
    const onClick = vi.fn();
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => {
      event.preventDefault();
    });
    render(
      <form onSubmit={onSubmit}>
        <p id="why">No tries left.</p>
        <Button variant="primary" type="submit" inactive describedBy="why" onClick={onClick}>
          Verify
        </Button>
      </form>,
    );
    const button = screen.getByRole('button', { name: 'Verify' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('aria-describedby')).toBe('why');
    expect(button.hasAttribute('disabled')).toBe(false);
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('TC-R1-44-38 (ui) a disabled button has the native attribute', () => {
    render(
      <Button variant="primary" type="submit" disabled>
        Continue
      </Button>,
    );
    expect(screen.getByRole('button', { name: 'Continue' }).hasAttribute('disabled')).toBe(true);
  });
});

describe('toAsciiDigits', () => {
  it('TC-R1-44-12 (ui) changes each Bengali digit to the ASCII digit', () => {
    expect(toAsciiDigits('৯৮৭৬৫০০০১১')).toBe('9876500011');
    expect(toAsciiDigits('98765 ০০০১১')).toBe('98765 00011');
    expect(toAsciiDigits('abc')).toBe('abc');
  });
});
