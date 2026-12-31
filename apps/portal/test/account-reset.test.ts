// @vitest-environment jsdom
// The password reset screen (components/account/ResetFlow.tsx) in React. The calls to C are
// mocks; the flow runs with the real OTP step (useOtp, OtpPanel).
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { loadSiteSettings } from '@prb/ui';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OtpSent, Verified } from '../lib/account-api.client.js';
import type { ApiResult } from '../lib/account-api.types.js';

const api = vi.hoisted(() => ({
  requestResetOtp: vi.fn(),
  verifyResetOtp: vi.fn(),
  completeReset: vi.fn(),
  requestChallenge: vi.fn(),
}));

vi.mock('../lib/account-api.client', () => api);

const { ResetFlow } = await import('../components/account/ResetFlow.js');

const { accountErrorMessage } = await import('../components/account/messages.js');

const SENT: ApiResult<OtpSent> = {
  ok: true,
  value: { expiresInSeconds: 600, resendAfterSeconds: 60 },
};
const VERIFIED: ApiResult<Verified> = { ok: true, value: { verificationToken: 'token-1' } };
const DONE: ApiResult<null> = { ok: true, value: null };

function failure(status: number, code: string): ApiResult<never> {
  return { ok: false, kind: 'code', status, code, retryAfter: null } as ApiResult<never>;
}

beforeEach(() => {
  api.requestResetOtp.mockResolvedValue(SENT);
  api.verifyResetOtp.mockResolvedValue(VERIFIED);
  api.completeReset.mockResolvedValue(DONE);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function open(lang: 'en' | 'bn' = 'en'): HTMLElement {
  return render(createElement(ResetFlow, { lang, maxTries: 5, helpline: '' })).container;
}

function input(container: HTMLElement, id: string): HTMLInputElement {
  const found = container.querySelector<HTMLInputElement>(`#${id}`);
  if (found === null) throw new Error(`no #${id}`);
  return found;
}

function buttonNamed(container: HTMLElement, text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
    b.textContent.includes(text),
  );
  if (found === undefined) throw new Error(`no button ${text}`);
  return found;
}

function formOf(element: Element): HTMLFormElement {
  const found = element.closest('form');
  if (found === null) throw new Error('no form');
  return found;
}

function boxes(container: HTMLElement): HTMLInputElement[] {
  return [...container.querySelectorAll<HTMLInputElement>('input[name="otp"]')];
}

function describedText(element: Element): string {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
}

function typeBirthDate(container: HTMLElement): void {
  for (const [part, value] of [
    ['day', '14'],
    ['month', '08'],
    ['year', '2003'],
  ] as const) {
    fireEvent.change(input(container, `dob-${part}`), { target: { value } });
  }
}

async function sendCode(container: HTMLElement, login = '9876500001'): Promise<void> {
  fireEvent.change(input(container, 'login'), { target: { value: login } });
  typeBirthDate(container);
  await act(async () => {
    fireEvent.submit(formOf(input(container, 'login')));
    await Promise.resolve();
  });
  await waitFor(() => {
    expect(boxes(container)).toHaveLength(6);
  });
}

async function verifyCode(container: HTMLElement): Promise<void> {
  boxes(container).forEach((box, index) => {
    fireEvent.input(box, { target: { value: String(index + 1) } });
  });
  const first = boxes(container)[0];
  if (first === undefined) throw new Error('no box');
  await act(async () => {
    fireEvent.submit(formOf(first));
    await Promise.resolve();
  });
  await waitFor(() => {
    expect(container.querySelector('#password')).not.toBeNull();
  });
}

async function submitPassword(container: HTMLElement, password: string): Promise<void> {
  fireEvent.change(input(container, 'password'), { target: { value: password } });
  fireEvent.change(input(container, 'confirm'), { target: { value: password } });
  await act(async () => {
    fireEvent.submit(formOf(input(container, 'password')));
    await Promise.resolve();
  });
}

function expectPostWithNoQuery(form: HTMLFormElement): void {
  expect(form.getAttribute('method')).toBe('post');
  expect(form.getAttribute('action') ?? '').not.toContain('?');
}

describe('the password reset screen', () => {
  it('TC-R1-44-16 (reset) each form posts and has no query', async () => {
    const container = open();
    expectPostWithNoQuery(formOf(input(container, 'login')));
    await sendCode(container);
    const first = boxes(container)[0];
    if (first === undefined) throw new Error('no box');
    expectPostWithNoQuery(formOf(first));
    await verifyCode(container);
    expectPostWithNoQuery(formOf(input(container, 'password')));
    expect(container.querySelectorAll('input[type="hidden"]')).toHaveLength(0);
  });

  it('TC-R1-44-17 (reset) the fields have labels and autocomplete values', async () => {
    const container = open();
    const login = input(container, 'login');
    expect(login.getAttribute('autocomplete')).toBe('username');
    expect(login.required).toBe(true);
    expect(login.getAttribute('spellcheck')).toBe('false');
    expect(login.maxLength).toBe(30);
    const loginLabel = container.querySelector('label[for="login"]');
    expect(loginLabel?.textContent).toContain('Mobile number or registration number');
    expect(loginLabel?.querySelector('[aria-hidden="true"]')?.textContent).toBe('*');

    await sendCode(container);
    await verifyCode(container);
    for (const [id, label] of [
      ['password', 'New password'],
      ['confirm', 'Confirm new password'],
    ] as const) {
      const field = input(container, id);
      expect(field.type).toBe('password');
      expect(field.getAttribute('autocomplete')).toBe('new-password');
      expect(field.required).toBe(true);
      expect(field.maxLength).toBe(512);
      const fieldLabel = container.querySelector(`label[for="${id}"]`);
      expect(fieldLabel?.textContent).toContain(label);
      expect(fieldLabel?.querySelector('[aria-hidden="true"]')?.textContent).toBe('*');
    }
    const password = input(container, 'password');
    const rules = 'Do not use your name, mobile number or date of birth.';
    expect(describedText(password)).toContain(rules);
    const hint = [...container.querySelectorAll('.rb-hint')].find((e) =>
      e.textContent.startsWith(rules),
    );
    expect(hint).toBeDefined();
    expect(
      (hint as Element).compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('TC-R1-97-86 (reset) the live rule is below the new password box and in its description', async () => {
    const container = open();
    await sendCode(container);
    await verifyCode(container);
    const line = document.getElementById('password-rule');
    expect(line?.textContent).toBe('At least 10 characters Not met yet');
    expect(line?.previousElementSibling).toBe(input(container, 'password').closest('.rb-field'));
    expect(input(container, 'password').getAttribute('aria-describedby')).toBe(
      'password-hint password-rule',
    );
    expect(input(container, 'confirm').getAttribute('aria-describedby')).toBeNull();
    // The live rule is the only text with the length.
    expect(document.getElementById('password-hint')?.textContent).toBe(
      'Do not use your name, mobile number or date of birth. Do not use a password from another website.',
    );
    fireEvent.input(input(container, 'password'), { target: { value: 'Abcdefgh12' } });
    expect(line?.textContent).toBe('At least 10 characters Met');
  });

  it('TC-R1-97-84 (reset) after a refused password the rule is not met and follows the new box', async () => {
    api.completeReset.mockResolvedValueOnce(failure(422, 'password_personal_data'));
    const container = open();
    await sendCode(container);
    await verifyCode(container);
    fireEvent.input(input(container, 'password'), { target: { value: 'Mondal-14082003' } });
    await submitPassword(container, 'Mondal-14082003');
    await waitFor(() => {
      expect(input(container, 'password').value).toBe('');
    });
    const text = (): string | undefined =>
      document.getElementById('password-rule')?.textContent ?? undefined;
    expect(text()).toBe('At least 10 characters Not met yet');
    fireEvent.input(input(container, 'password'), { target: { value: 'Monsoon-Window-88' } });
    expect(text()).toBe('At least 10 characters Met');
  });

  it('TC-R1-44-57 (flow) the code step shows no recipient', async () => {
    const container = open();
    await sendCode(container, '9876500099');
    expect(api.requestResetOtp).toHaveBeenCalledWith({ login: '9876500099' });
    const text = container.textContent;
    expect(text).toContain(
      'If the details match an account, we sent a 6-digit code to the mobile number of that account.',
    );
    expect(boxes(container)).toHaveLength(6);
    expect(buttonNamed(container, 'Resend OTP').textContent).toContain('Resend OTP in 1:00');
    expect(text).not.toContain('Sent to');
    expect(text).not.toContain('XXXXX');
    for (const words of ['no account', 'not registered', 'not found']) {
      expect(text.toLowerCase()).not.toContain(words);
    }
    expect(input(container, 'login').readOnly).toBe(true);
  });

  it.each([
    ['en', 'There is a limit of codes for 1 day.', 'WBPRB helpdesk'],
    ['bn', 'কোড পাঠানোর একটি সীমা আছে।', 'WBPRB হেল্পডেস্কে'],
  ] as const)(
    'TC-R1-122-17 (%s) the code step shows the limit of the day and the contact after each send',
    async (lang, limit, helpdesk) => {
      const { helpline, email } = loadSiteSettings();
      const lines: (string | null)[] = [];
      for (const login of ['9876500001', '9876500099']) {
        const container = open(lang);
        expect(container.textContent).not.toContain(limit);
        await sendCode(container, login);
        const line = [...container.querySelectorAll('p')].find((p) =>
          p.textContent.includes(limit),
        );
        expect(line?.textContent).toContain(`${helpdesk} (${helpline}, ${email})`);
        lines.push(line?.textContent ?? null);
        cleanup();
      }
      expect(lines[1]).toBe(lines[0]);
    },
  );

  it('TC-R1-116-32 (page) the old password after a staff unlock is an error of the password field', async () => {
    api.completeReset.mockResolvedValueOnce(failure(422, 'password_same'));
    const container = open();
    await sendCode(container);
    await verifyCode(container);
    await submitPassword(container, 'Monsoon-Window-88');
    await waitFor(() => {
      expect(input(container, 'password').getAttribute('aria-invalid')).toBe('true');
    });
    expect(describedText(input(container, 'password'))).toContain(
      accountErrorMessage('en', 'resetComplete', {
        ok: false,
        kind: 'code',
        status: 422,
        code: 'password_same',
        retryAfter: null,
      }),
    );
    expect(input(container, 'password').value).toBe('');
    expect(input(container, 'confirm').value).toBe('');
  });

  it('TC-R1-44-59 (flow) a refused password keeps the token and the step', async () => {
    api.completeReset
      .mockResolvedValueOnce(failure(422, 'password_personal_data'))
      .mockResolvedValueOnce(DONE);
    const container = open();
    await sendCode(container);
    await verifyCode(container);
    await submitPassword(container, 'Mondal-14082003');
    await waitFor(() => {
      expect(describedText(input(container, 'password'))).toContain(
        'Do not use your name, mobile number or date of birth in the password.',
      );
    });
    expect(input(container, 'password').value).toBe('');
    expect(input(container, 'confirm').value).toBe('');
    expect(boxes(container)).toHaveLength(0);

    await submitPassword(container, 'Monsoon-Window-88');
    await waitFor(() => {
      expect(container.textContent).toContain(
        'Your password is changed. Log in with the new password.',
      );
    });
    expect(api.completeReset).toHaveBeenCalledTimes(2);
    const tokens = api.completeReset.mock.calls.map(
      (call) => (call[0] as { verificationToken: string }).verificationToken,
    );
    expect(tokens).toEqual(['token-1', 'token-1']);
    expect(api.completeReset).toHaveBeenLastCalledWith({
      login: '9876500001',
      dateOfBirth: '2003-08-14',
      verificationToken: 'token-1',
      newPassword: 'Monsoon-Window-88',
    });
    const logIn = [...container.querySelectorAll('a')].find((a) => a.textContent === 'Log in');
    expect(logIn?.getAttribute('href')).toBe('/log-in');
    expect(container.querySelector('#password')).toBeNull();
  });

  it('TC-R1-44-60 (flow) verification_invalid goes back to the code step', async () => {
    api.completeReset.mockResolvedValueOnce(failure(422, 'verification_invalid'));
    const container = open();
    await sendCode(container);
    await verifyCode(container);
    await submitPassword(container, 'Monsoon-Window-88');
    await waitFor(() => {
      expect(container.textContent).toContain(
        'These details do not match an account, or your code check is no longer valid. Check the number and the date of birth, wait 1 minute, get a new code and try again.',
      );
    });
    expect(container.querySelector('#password')).toBeNull();
    expect(container.querySelector('#confirm')).toBeNull();
    expect(boxes(container)).toHaveLength(0);
    const login = input(container, 'login');
    expect(login.value).toBe('9876500001');
    expect(login.readOnly).toBe(false);
  });

  it('TC-R1-44-61 (flow) a double submit sends 1 complete', async () => {
    let finish: (result: ApiResult<null>) => void = () => undefined;
    api.completeReset.mockImplementationOnce(
      () =>
        new Promise<ApiResult<null>>((resolve) => {
          finish = resolve;
        }),
    );
    const container = open();
    await sendCode(container);
    await verifyCode(container);
    await submitPassword(container, 'Monsoon-Window-88');
    await act(async () => {
      fireEvent.submit(formOf(input(container, 'password')));
      await Promise.resolve();
    });
    expect(api.completeReset).toHaveBeenCalledTimes(1);
    const button = buttonNamed(container, 'Resetting password…');
    expect(button.getAttribute('aria-busy')).toBe('true');
    await act(async () => {
      finish(DONE);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(container.textContent).toContain(
        'Your password is changed. Log in with the new password.',
      );
    });
    expect(api.completeReset).toHaveBeenCalledTimes(1);
  });
});

describe('the password reset screen: the date of birth (R1-159)', () => {
  it('TC-R1-159-04 the date of birth is required before the code goes out', async () => {
    const container = open();
    fireEvent.change(input(container, 'login'), { target: { value: '9876500001' } });
    await act(async () => {
      fireEvent.submit(formOf(input(container, 'login')));
      await Promise.resolve();
    });
    expect(api.requestResetOtp).not.toHaveBeenCalled();
    expect(input(container, 'dob-day').getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById('dob-error')?.textContent).toContain('Enter your date of birth');
    expect(input(container, 'login').getAttribute('aria-invalid')).toBeNull();
  });

  it('TC-R1-159-05 the 2 calls send the date of birth, and the code request does not', async () => {
    const container = open();
    await sendCode(container);
    expect(api.requestResetOtp).toHaveBeenCalledWith({ login: '9876500001' });
    expect(input(container, 'dob-year').readOnly).toBe(true);
    await verifyCode(container);
    expect(api.verifyResetOtp).toHaveBeenCalledWith({
      login: '9876500001',
      dateOfBirth: '2003-08-14',
      code: '123456',
    });
  });

  it('TC-R1-159-06 a refused date of birth keeps the details and lets the candidate change them', async () => {
    api.verifyResetOtp.mockResolvedValueOnce(failure(422, 'verification_invalid'));
    const container = open();
    await sendCode(container);
    boxes(container).forEach((box, index) => {
      fireEvent.input(box, { target: { value: String(index + 1) } });
    });
    await act(async () => {
      fireEvent.submit(formOf(boxes(container)[0] as HTMLInputElement));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        'These details do not match an account, or your code check is no longer valid. Check the number and the date of birth, wait 1 minute, get a new code and try again.',
      );
    });
    expect(boxes(container)).toHaveLength(0);
    expect(container.querySelector('#password')).toBeNull();
    expect(input(container, 'login').value).toBe('9876500001');
    expect(input(container, 'dob-day').value).toBe('14');
    expect(input(container, 'dob-day').readOnly).toBe(false);
  });
});

describe('the password reset screen: the other paths', () => {
  it('TC-R1-44-56 (flow) an empty log-in shows the field error and sends no request', async () => {
    const container = open();
    await act(async () => {
      fireEvent.submit(formOf(input(container, 'login')));
      await Promise.resolve();
    });
    expect(api.requestResetOtp).not.toHaveBeenCalled();
    const login = input(container, 'login');
    expect(login.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(login)).toContain('Enter your mobile number or registration number');
  });

  it('TC-R1-44-56 (flow) Change these details unlocks the log-in field and drops the code', async () => {
    const container = open();
    await sendCode(container);
    expect(input(container, 'login').readOnly).toBe(true);
    await act(async () => {
      buttonNamed(container, 'Change these details').click();
      await Promise.resolve();
    });
    expect(boxes(container)).toHaveLength(0);
    const login = input(container, 'login');
    expect(login.readOnly).toBe(false);
    expect(login.value).toBe('9876500001');
  });

  it('TC-R1-44-59 (flow) a local password check sends no complete', async () => {
    const container = open();
    await sendCode(container);
    await verifyCode(container);
    fireEvent.change(input(container, 'password'), { target: { value: 'Monsoon-Window-88' } });
    fireEvent.change(input(container, 'confirm'), { target: { value: 'Monsoon-Window-89' } });
    await act(async () => {
      fireEvent.submit(formOf(input(container, 'password')));
      await Promise.resolve();
    });
    expect(api.completeReset).not.toHaveBeenCalled();
    expect(input(container, 'confirm').getAttribute('aria-invalid')).toBe('true');
    expect(container.textContent).toContain('Type the same password in both fields.');
  });

  it('TC-R1-44-01 (flow) another error of the complete shows the server text and keeps the step', async () => {
    api.completeReset.mockResolvedValueOnce({ ok: false, kind: 'unavailable' });
    const container = open();
    await sendCode(container);
    await verifyCode(container);
    await submitPassword(container, 'Monsoon-Window-88');
    await waitFor(() => {
      expect(container.textContent).toContain(
        'We could not complete this now. Try again in a few minutes.',
      );
    });
    expect(container.querySelector('#password')).not.toBeNull();
  });
});
