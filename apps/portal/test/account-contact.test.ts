// @vitest-environment jsdom
// The change of the mobile number or the email ID (components/account/ContactChangeFlow.tsx) in
// React. The calls to C and the router are mocks.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiResult } from '../lib/account-api.types.js';

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
const api = vi.hoisted(() => ({
  requestContactOtp: vi.fn(),
  verifyContactOtp: vi.fn(),
  changeContact: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('../lib/account-api.client', () => api);

const { ContactChangeFlow } = await import('../components/account/ContactChangeFlow.js');

const SENT = { ok: true, value: { expiresInSeconds: 600, resendAfterSeconds: 60 } } as const;
const VERIFIED_OLD = { ok: true, value: { verificationToken: 'old-token-1' } } as const;
const VERIFIED_NEW = { ok: true, value: { verificationToken: 'new-token-1' } } as const;
const CHANGED = { ok: true, value: null } as const;

function failure(status: number, code: string, retryAfter: string | null = null): ApiResult<never> {
  return { ok: false, kind: 'code', status, code, retryAfter } as ApiResult<never>;
}

interface Flow {
  container: HTMLElement;
}

function flow(channel: 'sms' | 'email', current: string): Flow {
  const { container } = render(
    createElement(ContactChangeFlow, { lang: 'en', channel, current, maxTries: 5 }),
  );
  return { container };
}

function buttonNamed(f: Flow, name: string): HTMLButtonElement | undefined {
  return [...f.container.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent.trim() === name,
  );
}

async function click(f: Flow, name: string): Promise<void> {
  const button = buttonNamed(f, name);
  if (button === undefined) throw new Error(`no button ${name}`);
  await act(async () => {
    if (button.type === 'submit' && button.form !== null) fireEvent.submit(button.form);
    else button.click();
    await Promise.resolve();
    await Promise.resolve();
  });
}

function field(f: Flow): HTMLInputElement {
  const input = f.container.querySelector<HTMLInputElement>('#new-value');
  if (input === null) throw new Error('no field new-value');
  return input;
}

async function continueWith(f: Flow, value: string): Promise<void> {
  fireEvent.input(field(f), { target: { value } });
  await click(f, 'Continue');
}

async function typeCode(f: Flow, code: string): Promise<void> {
  const boxes = [...f.container.querySelectorAll<HTMLInputElement>('input[name="otp"]')];
  boxes.forEach((box, index) => {
    fireEvent.input(box, { target: { value: code[index] ?? '' } });
  });
  await click(f, 'Verify');
}

function headings(f: Flow): string[] {
  return [...f.container.querySelectorAll('h2')].map((h) => h.textContent);
}

// The value form, step 1 and step 2 with their codes, then the confirm step.
async function toConfirm(f: Flow, value: string): Promise<void> {
  await continueWith(f, value);
  await click(f, 'Send OTP');
  await typeCode(f, '111111');
  await click(f, 'Send OTP');
  await typeCode(f, '222222');
}

beforeEach(() => {
  router.refresh.mockReset();
  for (const fn of Object.values(api)) fn.mockReset();
  api.requestContactOtp.mockResolvedValue(SENT);
  api.verifyContactOtp.mockImplementation((input: { target: string }) =>
    Promise.resolve(input.target === 'old' ? VERIFIED_OLD : VERIFIED_NEW),
  );
  api.changeContact.mockResolvedValue(CHANGED);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the contact change flow', () => {
  it('TC-R1-44-16 (contact) each form posts and has no query', async () => {
    const f = flow('sms', '9876500001');
    const forms = (): HTMLFormElement[] => [...f.container.querySelectorAll('form')];
    const check = (): void => {
      expect(forms().length).toBeGreaterThan(0);
      for (const form of forms()) {
        expect(form.getAttribute('method')).toBe('post');
        expect(form.getAttribute('action')).toBe('/account/change-mobile');
      }
    };
    check();
    await continueWith(f, '9876500021');
    await click(f, 'Send OTP');
    check();
    await typeCode(f, '111111');
    await click(f, 'Send OTP');
    check();
    await typeCode(f, '222222');
    check();
  });

  it('TC-R1-44-17 (contact) the fields have labels and autocomplete values', () => {
    const mobile = flow('sms', '9876500001');
    const input = field(mobile);
    expect(mobile.container.querySelector('label[for="new-value"]')?.textContent).toContain(
      'New mobile number',
    );
    expect(input.getAttribute('type')).toBe('tel');
    expect(input.getAttribute('inputmode')).toBe('numeric');
    expect(input.getAttribute('autocomplete')).toBe('tel-national');
    expect(input.required).toBe(true);
    expect(mobile.container.querySelector('.rb-input-affix')?.textContent).toBe('+91');
    cleanup();

    const email = flow('email', 'ananya@example.test');
    const box = field(email);
    expect(email.container.querySelector('label[for="new-value"]')?.textContent).toContain(
      'New email ID',
    );
    expect(box.getAttribute('type')).toBe('email');
    expect(box.getAttribute('autocomplete')).toBe('email');
    expect(box.getAttribute('spellcheck')).toBe('false');
    expect(box.required).toBe(true);
  });

  it('TC-R1-163-03 (contact) the codes of an email change have the line about the Updates tab, those of a mobile change do not', async () => {
    const line =
      'Did the code not come? Look in the "Updates" tab and the spam folder of your e-mail.';
    const email = flow('email', 'ananya@example.test');
    await continueWith(email, 'ananya.new@example.test');
    await click(email, 'Send OTP');
    expect(email.container.textContent.split(line)).toHaveLength(2);
    await typeCode(email, '111111');
    await click(email, 'Send OTP');
    expect(email.container.textContent.split(line)).toHaveLength(2);
    cleanup();

    const mobile = flow('sms', '9876500001');
    await continueWith(mobile, '9876500021');
    await click(mobile, 'Send OTP');
    expect(mobile.container.querySelectorAll('input[name="otp"]')).toHaveLength(6);
    expect(mobile.container.textContent).not.toContain(line);
  });

  it('TC-R1-44-67 (flow) the browser refuses a bad value and the current value', async () => {
    const mobile = flow('sms', '9876500001');
    expect(mobile.container.textContent).toContain('+91 98765 00001');
    await continueWith(mobile, '98765 00001');
    expect(mobile.container.textContent).toContain(
      'The new mobile number is the same as your current number. Enter a different number.',
    );
    await continueWith(mobile, '1234');
    expect(mobile.container.textContent).toContain(
      'Enter your mobile number as 10 digits, like 9876543210',
    );
    await continueWith(mobile, '');
    expect(mobile.container.textContent).toContain(
      'Enter your mobile number as 10 digits, like 9876543210',
    );
    cleanup();

    const email = flow('email', 'ananya@example.test');
    await continueWith(email, 'ANANYA@example.test');
    expect(email.container.textContent).toContain(
      'The new email ID is the same as your current email ID. Enter a different email ID.',
    );
    expect(api.requestContactOtp).not.toHaveBeenCalled();
    expect(api.verifyContactOtp).not.toHaveBeenCalled();
    expect(api.changeContact).not.toHaveBeenCalled();
  });

  it('TC-R1-44-65 (flow) the 5 calls have the bodies of R1-06 and step 2 comes after step 1', async () => {
    const f = flow('sms', '9876500001');
    await continueWith(f, '98765 00021');
    expect(headings(f)).toContain('Step 1 of 2: verify your current mobile number');
    await click(f, 'Send OTP');
    expect(f.container.textContent).toContain('Sent to +91 98XXXXX001');
    expect(headings(f)).not.toContain('Step 2 of 2: verify your new mobile number');
    expect(buttonNamed(f, 'Change mobile number')).toBeUndefined();

    await typeCode(f, '111111');
    expect(headings(f)).toContain('Step 2 of 2: verify your new mobile number');
    expect(document.activeElement?.textContent).toBe('Step 2 of 2: verify your new mobile number');
    await click(f, 'Send OTP');
    expect(f.container.textContent).toContain('Sent to +91 98XXXXX021');
    await typeCode(f, '222222');
    expect(headings(f)).toContain('Confirm the change');
    await click(f, 'Change mobile number');

    expect(api.requestContactOtp.mock.calls).toEqual([
      [{ channel: 'sms', target: 'old', newValue: '9876500021' }],
      [{ channel: 'sms', target: 'new', newValue: '9876500021', oldToken: 'old-token-1' }],
    ]);
    expect(api.requestContactOtp.mock.calls[0]?.[0]).not.toHaveProperty('oldToken');
    expect(api.verifyContactOtp.mock.calls).toEqual([
      [{ channel: 'sms', target: 'old', newValue: '9876500021', code: '111111' }],
      [{ channel: 'sms', target: 'new', newValue: '9876500021', code: '222222' }],
    ]);
    expect(api.changeContact.mock.calls).toEqual([
      [
        {
          channel: 'sms',
          newValue: '9876500021',
          oldToken: 'old-token-1',
          newToken: 'new-token-1',
        },
      ],
    ]);
    const status = [...f.container.querySelectorAll('[role="status"]')].map((e) => e.textContent);
    expect(status).toContain('Your mobile number is changed.');
    const back = [...f.container.querySelectorAll('a')].find(
      (a) => a.textContent === 'Back to your profile',
    );
    expect(back?.getAttribute('href')).toBe('/profile');
  });

  it('TC-R1-44-65 after the change the page shows the new value as the current value', async () => {
    const mobile = flow('sms', '9876500001');
    await toConfirm(mobile, '9876500021');
    await click(mobile, 'Change mobile number');
    expect(mobile.container.textContent).toContain('Current mobile number: +91 98765 00021');
    expect(mobile.container.textContent).not.toContain('+91 98765 00001');
    expect(router.refresh).toHaveBeenCalledTimes(1);
    cleanup();

    router.refresh.mockReset();
    const email = flow('email', 'ananya@example.test');
    await toConfirm(email, 'ananya.new@example.test');
    await click(email, 'Change email ID');
    expect(email.container.textContent).toContain('Current email ID: ananya.new@example.test');
    expect(email.container.textContent).not.toContain('ananya@example.test');
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-44-69 (flow) a taken value goes back to the first step with an empty field', async () => {
    api.changeContact.mockResolvedValue(failure(409, 'account_exists'));
    const f = flow('sms', '9876500001');
    await toConfirm(f, '9876500002');
    await click(f, 'Change mobile number');
    expect(f.container.textContent).toContain(
      'Another account uses this mobile number. Enter a different number.',
    );
    expect(field(f).value).toBe('');
    expect(headings(f)).not.toContain('Confirm the change');

    // The tokens are dropped: a new value starts a new step 1.
    api.changeContact.mockResolvedValue(CHANGED);
    await toConfirm(f, '9876500021');
    await click(f, 'Change mobile number');
    expect(api.changeContact).toHaveBeenLastCalledWith({
      channel: 'sms',
      newValue: '9876500021',
      oldToken: 'old-token-1',
      newToken: 'new-token-1',
    });
    expect(api.requestContactOtp).toHaveBeenCalledTimes(4);
  });

  it('TC-R1-44-71 (flow) an invalid verification goes back to the first step and reads the value again', async () => {
    api.changeContact.mockResolvedValue(failure(422, 'verification_invalid'));
    const f = flow('sms', '9876500001');
    await toConfirm(f, '9876500021');
    await click(f, 'Change mobile number');
    expect(f.container.textContent).toContain(
      'Your code check is no longer valid. Get a new code and try again.',
    );
    expect(field(f).value).toBe('');
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-44-71 (flow) an expired token of step 1 at the step 2 send goes back to the first step', async () => {
    const f = flow('sms', '9876500001');
    await continueWith(f, '9876500021');
    await click(f, 'Send OTP');
    await typeCode(f, '111111');
    expect(headings(f)).toContain('Step 2 of 2: verify your new mobile number');
    api.requestContactOtp.mockResolvedValue(failure(422, 'verification_invalid'));
    await click(f, 'Send OTP');
    expect(f.container.textContent).toContain(
      'Your code check is no longer valid. Get a new code and try again.',
    );
    expect(field(f).value).toBe('');
    expect(headings(f)).not.toContain('Step 2 of 2: verify your new mobile number');
    expect(router.refresh).toHaveBeenCalledTimes(1);

    // The old token is dropped: a new value starts a new step 1 and step 2 gets the new token.
    api.requestContactOtp.mockResolvedValue(SENT);
    api.verifyContactOtp.mockImplementation((input: { target: string }) =>
      Promise.resolve(
        input.target === 'old'
          ? { ok: true, value: { verificationToken: 'old-token-2' } }
          : VERIFIED_NEW,
      ),
    );
    await continueWith(f, '9876500022');
    await click(f, 'Send OTP');
    expect(api.requestContactOtp).toHaveBeenLastCalledWith({
      channel: 'sms',
      target: 'old',
      newValue: '9876500022',
    });
    await typeCode(f, '111111');
    await click(f, 'Send OTP');
    expect(api.requestContactOtp).toHaveBeenLastCalledWith({
      channel: 'sms',
      target: 'new',
      newValue: '9876500022',
      oldToken: 'old-token-2',
    });
  });

  it('TC-R1-44-71 (flow) an invalid verification at the step 2 verify goes back to the first step', async () => {
    const f = flow('email', 'ananya@example.test');
    await continueWith(f, 'ananya.new@example.test');
    await click(f, 'Send OTP');
    await typeCode(f, '111111');
    await click(f, 'Send OTP');
    api.verifyContactOtp.mockResolvedValue(failure(422, 'verification_invalid'));
    await typeCode(f, '222222');
    expect(f.container.textContent).toContain(
      'Your code check is no longer valid. Get a new code and try again.',
    );
    expect(field(f).value).toBe('');
    expect(headings(f)).not.toContain('Step 2 of 2: verify your new email ID');
  });

  it('TC-R1-44-78 (flow) a server error at the change drops the tokens, goes back to the first step and reads the value again', async () => {
    // The server may have saved the change before the error (or the time-out): a retry with the
    // used tokens would get a wrong error, so the page starts again and shows the current value.
    api.changeContact.mockResolvedValue({ ok: false, kind: 'unavailable' });
    const f = flow('sms', '9876500001');
    await toConfirm(f, '9876500021');
    await click(f, 'Change mobile number');
    expect(f.container.textContent).toContain(
      'We do not know if the change is saved. Check the current value above before you try again.',
    );
    expect(f.container.textContent).not.toContain('Try again in a few minutes.');
    expect(field(f).value).toBe('');
    expect(headings(f)).not.toContain('Confirm the change');
    expect(router.refresh).toHaveBeenCalledTimes(1);

    // The used tokens are not sent again: a new change needs 2 new codes.
    api.changeContact.mockResolvedValue(CHANGED);
    await toConfirm(f, '9876500022');
    expect(api.requestContactOtp).toHaveBeenCalledTimes(4);
  });

  it('TC-R1-44-70 (flow) the send limit shows with the wait', async () => {
    const f = flow('sms', '9876500001');
    await continueWith(f, '9876500024');
    await click(f, 'Send OTP');
    await typeCode(f, '111111');
    api.requestContactOtp.mockResolvedValue(failure(429, 'too_many_requests', '18720'));
    await click(f, 'Send OTP');
    expect(f.container.textContent).toContain(
      'You asked for too many codes. Try again in 5 hours 12 minutes.',
    );
  });

  it('TC-R1-44-72 (flow) a double submit sends 1 change', async () => {
    let finish: (value: ApiResult<null>) => void = () => undefined;
    api.changeContact.mockImplementation(
      () =>
        new Promise<ApiResult<null>>((resolve) => {
          finish = resolve;
        }),
    );
    const f = flow('email', 'ananya@example.test');
    await toConfirm(f, 'ananya.new@example.test');
    const button = buttonNamed(f, 'Change email ID');
    if (button?.form == null) throw new Error('no change form');
    const form = button.form;
    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
      await Promise.resolve();
    });
    expect(api.changeContact).toHaveBeenCalledTimes(1);
    expect(buttonNamed(f, 'Changing…')?.getAttribute('aria-busy')).toBe('true');
    await act(async () => {
      finish(CHANGED);
      await Promise.resolve();
    });
    expect(f.container.textContent).toContain('Your email ID is changed.');
    expect(api.changeContact).toHaveBeenCalledWith({
      channel: 'email',
      newValue: 'ananya.new@example.test',
      oldToken: 'old-token-1',
      newToken: 'new-token-1',
    });
  });

  it('TC-R1-44-47 (flow) a 401 goes to the log-in page with a fixed return path', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    api.requestContactOtp.mockResolvedValue(failure(401, 'unauthorized'));
    const f = flow('sms', '9876500001');
    await continueWith(f, '9876500021');
    await click(f, 'Send OTP');
    expect(assign).toHaveBeenCalledTimes(1);
    const url = String(assign.mock.calls[0]?.[0]);
    expect(url).toBe('/log-in?returnTo=%2Faccount%2Fchange-mobile&notice=session-ended');
    expect(url).not.toContain('9876500021');
  });

  it('TC-R1-44-47 (flow) a 401 of the change goes to the log-in page too', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    api.changeContact.mockResolvedValue(failure(401, 'unauthorized'));
    const f = flow('email', 'ananya@example.test');
    await toConfirm(f, 'ananya.new@example.test');
    await click(f, 'Change email ID');
    expect(assign).toHaveBeenCalledWith(
      '/log-in?returnTo=%2Faccount%2Fchange-email&notice=session-ended',
    );
  });
});
