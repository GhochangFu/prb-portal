// @vitest-environment jsdom
// The OTP step of the account screens: the hook components/account/useOtp.ts and the code form
// components/account/OtpPanel.tsx, in React with a host page. The calls to C and O are mocks.
import { act, cleanup, fireEvent, render, renderHook } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OtpSent, Verified } from '../lib/account-api.client.js';
import type { ApiResult } from '../lib/account-api.types.js';

const { useOtp } = await import('../components/account/useOtp.js');
const { OtpPanel } = await import('../components/account/OtpPanel.js');
const { useBusy } = await import('../lib/use-busy.js');

type Send = () => Promise<ApiResult<OtpSent>>;
type Verify = (code: string) => Promise<ApiResult<Verified>>;

const SENT: ApiResult<OtpSent> = {
  ok: true,
  value: { expiresInSeconds: 600, resendAfterSeconds: 60 },
};
const WRONG: ApiResult<Verified> = {
  ok: false,
  kind: 'code',
  status: 422,
  code: 'otp_invalid',
  retryAfter: null,
};

function Host(props: { send: Send; verify: Verify; onVerified: (token: string) => void }) {
  const control = useOtp({
    lang: 'en',
    channel: 'sms',
    maxTries: 5,
    send: props.send,
    verify: props.verify,
    sendContext: 'otpRequest',
    verifyContext: 'otpVerifySms',
    onVerified: props.onVerified,
  });
  return createElement(
    'div',
    null,
    createElement(
      'button',
      {
        type: 'button',
        id: 'first-send',
        onClick: () => {
          void control.send();
        },
      },
      'Send OTP',
    ),
    createElement(OtpPanel, {
      lang: 'en',
      control,
      idPrefix: 'mobile',
      action: '/sign-up',
      sentTo: '+91 98XXXXX011',
    }) as ReactElement,
  );
}

interface Page {
  send: ReturnType<typeof vi.fn<Send>>;
  verify: ReturnType<typeof vi.fn<Verify>>;
  onVerified: ReturnType<typeof vi.fn<(token: string) => void>>;
  container: HTMLElement;
}

function page(): Page {
  const send = vi.fn<Send>(() => Promise.resolve(SENT));
  const verify = vi.fn<Verify>(() => Promise.resolve(WRONG));
  const onVerified = vi.fn<(token: string) => void>();
  const { container } = render(createElement(Host, { send, verify, onVerified }));
  return { send, verify, onVerified, container };
}

async function firstSend(p: Page): Promise<void> {
  const button = p.container.querySelector<HTMLButtonElement>('#first-send');
  await act(async () => {
    button?.click();
    await Promise.resolve();
  });
}

function form(p: Page): HTMLFormElement {
  const found = p.container.querySelector('form');
  if (found === null) throw new Error('no form');
  return found;
}

function boxes(p: Page): HTMLInputElement[] {
  return [...p.container.querySelectorAll<HTMLInputElement>('input[name="otp"]')];
}

function type(p: Page, code: string): void {
  boxes(p).forEach((box, index) => {
    const digit = code[index];
    if (digit !== undefined) fireEvent.input(box, { target: { value: digit } });
  });
}

async function submit(p: Page): Promise<void> {
  await act(async () => {
    fireEvent.submit(form(p));
    await Promise.resolve();
  });
}

function verifyButton(p: Page): HTMLButtonElement {
  const button = p.container.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (button === null) throw new Error('no Verify button');
  return button;
}

function resendButton(p: Page): HTMLButtonElement {
  const button = [...p.container.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
    b.textContent.startsWith('Resend OTP'),
  );
  if (button === undefined) throw new Error('no Resend button');
  return button;
}

function describedText(element: Element): string {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
}

function statusTexts(p: Page): string[] {
  return [...p.container.querySelectorAll('[role="status"]')].map((e) => e.textContent);
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms);
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the OTP step of the account screens', () => {
  it('TC-R1-44-12 (d) Verify with 5 digits sends no request and shows the error', async () => {
    const p = page();
    expect(p.container.querySelector('form')).toBeNull();
    await firstSend(p);
    type(p, '12345');
    await submit(p);
    expect(p.verify).not.toHaveBeenCalled();
    const first = boxes(p)[0];
    expect(first).toBeDefined();
    expect(describedText(first as HTMLInputElement)).toContain('Enter the 6-digit code');
  });

  it('TC-R1-44-12 (a) to (c) the value that goes to verify is 6 ASCII digits', async () => {
    const p = page();
    await firstSend(p);
    fireEvent.paste(boxes(p)[0] as HTMLInputElement, {
      clipboardData: { getData: () => '১২৩৪৫৬' },
    });
    await submit(p);
    expect(p.verify).toHaveBeenCalledTimes(1);
    expect(p.verify).toHaveBeenCalledWith('123456');
  });

  it('TC-R1-44-13 (b) with no tries left Verify is inactive and has the reason as its description', async () => {
    const p = page();
    await firstSend(p);
    for (let i = 0; i < 5; i += 1) {
      type(p, '111111');
      await submit(p);
    }
    expect(p.verify).toHaveBeenCalledTimes(5);
    const button = verifyButton(p);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(describedText(button)).toContain(
      'You have no tries left for this code. Get a new code.',
    );
    type(p, '111111');
    await submit(p);
    await act(async () => {
      verifyButton(p).click();
      await Promise.resolve();
    });
    expect(p.verify).toHaveBeenCalledTimes(5);

    await advance(60_000);
    expect(resendButton(p).disabled).toBe(false);
    await act(async () => {
      resendButton(p).click();
      await Promise.resolve();
    });
    expect(p.send).toHaveBeenCalledTimes(2);
    expect(boxes(p).map((b) => b.value)).toEqual(['', '', '', '', '', '']);
    expect(p.container.textContent).not.toContain('no tries left');
    expect(verifyButton(p).hasAttribute('aria-disabled')).toBe(false);
  });

  it('TC-R1-44-23 (panel) after a wrong code the boxes are empty and the focus is on box 1', async () => {
    const p = page();
    await firstSend(p);
    type(p, '654321');
    await submit(p);
    expect(boxes(p).map((b) => b.value)).toEqual(['', '', '', '', '', '']);
    for (const box of boxes(p)) expect(box.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(boxes(p)[0]);
    expect(boxes(p)[0]?.id).toBe('mobile-otp');
    expect(p.container.textContent).toContain('Tries left: 4.');
  });

  it('TC-R1-44-24 (panel) no verify request goes for an expired code', async () => {
    const p = page();
    await firstSend(p);
    expect(p.container.textContent).toContain('The code is valid for 10 minutes.');
    await advance(599_000);
    expect(statusTexts(p).join(' ')).not.toContain('This code has expired.');
    await advance(1_000);
    expect(statusTexts(p).join(' ')).toContain('This code has expired. Get a new code.');
    type(p, '123456');
    await submit(p);
    expect(p.verify).not.toHaveBeenCalled();
    expect(verifyButton(p).getAttribute('aria-disabled')).toBe('true');
  });

  it('TC-R1-44-25 (panel) the live region gets 2 texts for each send', async () => {
    const p = page();
    const texts: string[] = [];
    const record = (): void => {
      const text = p.container.querySelector('[aria-live="polite"]')?.textContent ?? '';
      if (text !== '' && texts.at(-1) !== text) texts.push(text);
    };
    const observer = new MutationObserver(record);
    observer.observe(p.container, { subtree: true, childList: true, characterData: true });
    await firstSend(p);
    record();
    expect(resendButton(p).textContent).toBe('Resend OTP in 1:00');
    await advance(18_000);
    expect(resendButton(p).textContent).toBe('Resend OTP in 0:42');
    await advance(42_000);
    record();
    observer.disconnect();
    expect(texts).toEqual(['You can get a new code in 1 minute.', 'You can now get a new code.']);
    expect(resendButton(p).textContent).toBe('Resend OTP');
  });

  it('TC-R1-44-32 (panel) a double submit sends 1 verify', async () => {
    const p = page();
    await firstSend(p);
    p.verify.mockImplementation(() => new Promise<ApiResult<Verified>>(() => undefined));
    type(p, '123456');
    await submit(p);
    await submit(p);
    expect(p.verify).toHaveBeenCalledTimes(1);
    const button = verifyButton(p);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.textContent).toBe('Verifying…');
  });

  it('R1-44 otp panel: a verified code calls onVerified with the token', async () => {
    const p = page();
    await firstSend(p);
    p.verify.mockResolvedValue({ ok: true, value: { verificationToken: 'token-1' } });
    type(p, '123456');
    await submit(p);
    expect(p.onVerified).toHaveBeenCalledWith('token-1');
  });

  it('TC-R1-44-16 (otp form) the code form posts and has no query', async () => {
    const p = page();
    await firstSend(p);
    expect(form(p).getAttribute('method')).toBe('post');
    expect(form(p).getAttribute('action')).not.toContain('?');
  });

  it('TC-R1-44-17 (otp) the code field has the legend, the labels and the autocomplete', async () => {
    const p = page();
    await firstSend(p);
    expect(p.container.querySelector('fieldset legend')?.textContent).toBe('Enter the 6-digit OTP');
    const all = boxes(p);
    expect(all).toHaveLength(6);
    expect(all.map((b) => b.getAttribute('autocomplete'))).toEqual([
      'one-time-code',
      'off',
      'off',
      'off',
      'off',
      'off',
    ]);
    for (const box of all) expect(box.getAttribute('inputmode')).toBe('numeric');
    expect(all.map((b) => b.getAttribute('aria-label'))).toEqual(
      [1, 2, 3, 4, 5, 6].map((n) => `Digit ${n} of 6`),
    );
  });

  it('R1-44 use-busy: run starts 1 task at a time', async () => {
    const { result } = renderHook(() => useBusy());
    let finish: () => void = () => undefined;
    const task = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    act(() => {
      result.current.run(task);
      result.current.run(task);
    });
    expect(task).toHaveBeenCalledTimes(1);
    expect(result.current.busy).toBe(true);
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    expect(result.current.busy).toBe(false);
    act(() => {
      result.current.run(task);
    });
    expect(task).toHaveBeenCalledTimes(2);
  });
});
