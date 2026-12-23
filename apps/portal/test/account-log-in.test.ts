// @vitest-environment jsdom
// The log-in form and the log-out form of the account screens (components/account/LogInForm.tsx,
// LogOutForm.tsx). The calls to C are mocks; the bot check solver is a mock.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiResult } from '../lib/account-api.types.js';

const api = vi.hoisted(() => ({
  logIn: vi.fn(),
  logOut: vi.fn(),
  requestChallenge: vi.fn(),
}));
vi.mock('../lib/account-api.client', () => api);
vi.mock('../lib/pow', () => ({ solvePow: () => Promise.resolve('n1') }));

const { LogInForm } = await import('../components/account/LogInForm.js');
const { LogOutForm } = await import('../components/account/LogOutForm.js');

type LogInResult = ApiResult<{ registrationNumber: string }>;

const OK: LogInResult = { ok: true, value: { registrationNumber: 'WBPRB26R0000001' } };
const UNAUTHORIZED: LogInResult = {
  ok: false,
  kind: 'code',
  status: 401,
  code: 'unauthorized',
  retryAfter: null,
};
const BAD_REQUEST: LogInResult = {
  ok: false,
  kind: 'code',
  status: 400,
  code: 'bad_request',
  retryAfter: null,
};
const BOT_CHECK: LogInResult = {
  ok: false,
  kind: 'code',
  status: 428,
  code: 'bot_check_required',
  retryAfter: null,
};
const TARGET = '/account/change-email';
const LOGIN_FAILED =
  'The mobile number, registration number or password is wrong. Check them and try again.';
const BAD_REQUEST_TEXT = 'Check the details that you entered and try again.';

let assign: ReturnType<typeof vi.fn>;

beforeEach(() => {
  api.logIn.mockReset();
  api.logOut.mockReset();
  api.requestChallenge.mockReset();
  api.requestChallenge.mockResolvedValue({
    ok: true,
    value: { challenge: 'c1', difficultyBits: 8, expiresInSeconds: 120 },
  });
  assign = vi.fn();
  vi.stubGlobal('location', { assign, search: '?returnTo=https%3A%2F%2Fevil.example%2F' });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function logInForm(): HTMLElement {
  return render(createElement(LogInForm, { lang: 'en', target: TARGET, helpline: '1800-000-000' }))
    .container;
}

function input(container: HTMLElement, id: string): HTMLInputElement {
  const found = container.querySelector<HTMLInputElement>(`#${id}`);
  if (found === null) throw new Error(`no #${id}`);
  return found;
}

function fill(container: HTMLElement, login: string, password: string): void {
  fireEvent.change(input(container, 'login'), { target: { value: login } });
  fireEvent.change(input(container, 'password'), { target: { value: password } });
}

function form(container: HTMLElement): HTMLFormElement {
  const found = container.querySelector('form');
  if (found === null) throw new Error('no form');
  return found;
}

function submitButton(container: HTMLElement): HTMLButtonElement {
  const found = container.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (found === null) throw new Error('no submit button');
  return found;
}

async function submit(container: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.submit(form(container));
    await Promise.resolve();
  });
}

// Lets the promises of the mocks resolve.
async function settle(): Promise<void> {
  await act(async () => {
    for (let index = 0; index < 10; index += 1) await Promise.resolve();
  });
}

function alertBox(container: HTMLElement): HTMLElement | null {
  return container.querySelector('[role="alert"]');
}

describe('the log-in form', () => {
  it('TC-R1-44-16 (log-in) the 2 forms post and have no query', () => {
    const logIn = logInForm();
    const logInFormElement = form(logIn);
    expect(logInFormElement.getAttribute('method')).toBe('post');
    expect(logInFormElement.getAttribute('action')).toBe('/log-in');
    expect(logInFormElement.querySelector('input[type="hidden"]')).toBeNull();
    cleanup();

    const logOut = render(createElement(LogOutForm, { lang: 'en' })).container;
    const logOutFormElement = form(logOut);
    expect(logOutFormElement.getAttribute('method')).toBe('post');
    expect(logOutFormElement.getAttribute('action')).toBe('/log-out');
    expect(logOutFormElement.getAttribute('action')).not.toContain('?');
  });

  it('TC-R1-44-17 (log-in) the fields have labels and autocomplete values', () => {
    const container = logInForm();
    const login = input(container, 'login');
    const password = input(container, 'password');
    expect(login.getAttribute('autocomplete')).toBe('username');
    expect(login.getAttribute('spellcheck')).toBe('false');
    expect(password.getAttribute('type')).toBe('password');
    expect(password.getAttribute('autocomplete')).toBe('current-password');
    for (const [field, label] of [
      [login, 'Mobile number or registration number'],
      [password, 'Password'],
    ] as const) {
      expect(field.required).toBe(true);
      const labelElement = container.querySelector(`label[for="${field.id}"]`);
      expect(labelElement?.textContent).toContain(label);
      expect(labelElement?.querySelector('[aria-hidden="true"]')?.textContent).toBe('*');
    }
  });

  it('TC-R1-44-43 (form) the browser checks of the log-in form', async () => {
    const container = logInForm();
    // (a) Both empty.
    await submit(container);
    expect(api.logIn).not.toHaveBeenCalled();
    const links = [...(alertBox(container)?.querySelectorAll('a') ?? [])].map(
      (link) => link.textContent,
    );
    expect(links).toEqual([
      'Enter your mobile number or registration number',
      'Enter your password',
    ]);
    expect(document.title).toBe('Error: Log in – WBPRB');

    // (b) 12345.
    fill(container, '12345', 'Some-Password-1');
    await submit(container);
    expect(api.logIn).not.toHaveBeenCalled();
    expect(alertBox(container)?.textContent).toContain(
      'Enter your 10-digit mobile number or your registration number, like WBPRB26R0412887',
    );

    // (c) A password of 129 characters.
    fill(container, '9876500001', 'a'.repeat(129));
    await submit(container);
    expect(api.logIn).not.toHaveBeenCalled();
    expect(alertBox(container)?.textContent).toContain(LOGIN_FAILED);
    // The same answer as a refused log-in: the password field is empty (TC-R1-44-42, -78).
    expect(input(container, 'password').value).toBe('');
    expect(input(container, 'login').value).toBe('9876500001');

    // A 400 of C gives the same text, never the text of account.error.badRequest.
    api.logIn.mockResolvedValueOnce(BAD_REQUEST);
    fill(container, '9876500001', 'Some-Password-1');
    await submit(container);
    await settle();
    expect(api.logIn).toHaveBeenCalledTimes(1);
    expect(alertBox(container)?.textContent).toContain(LOGIN_FAILED);
    expect(container.textContent).not.toContain(BAD_REQUEST_TEXT);
  });

  it('TC-R1-44-42 (form) a 401 keeps the log-in text and empties the password', async () => {
    api.logIn.mockResolvedValue(UNAUTHORIZED);
    const container = logInForm();
    fill(container, '9876500001', 'Wrong-Password-1');
    await submit(container);
    await settle();
    const box = alertBox(container);
    expect(box?.textContent).toContain(LOGIN_FAILED);
    expect(box?.querySelector('a')?.getAttribute('href')).toBe('#login');
    expect(document.activeElement).toBe(box);
    expect(input(container, 'login').value).toBe('9876500001');
    expect(input(container, 'password').value).toBe('');

    // A second 401 gives the same markup and the focus again.
    const first = container.innerHTML;
    input(container, 'login').focus();
    fill(container, '9876500001', 'Wrong-Password-2');
    await submit(container);
    await settle();
    expect(container.innerHTML).toBe(first);
    expect(document.activeElement).toBe(alertBox(container));
  });

  it('TC-R1-44-78 (form) an error of the service keeps the log-in text and empties the password', async () => {
    api.logIn.mockResolvedValue({ ok: false, kind: 'unavailable' });
    const container = logInForm();
    fill(container, '9876500001', 'Kantha-Stitch-2027');
    await submit(container);
    await settle();
    expect(alertBox(container)?.textContent).toContain(
      'We could not complete this now. Try again in a few minutes.',
    );
    expect(input(container, 'login').value).toBe('9876500001');
    expect(input(container, 'password').value).toBe('');
  });

  it('TC-R1-44-51 (form) a double submit sends 1 log-in', async () => {
    let finish: (value: LogInResult) => void = () => undefined;
    api.logIn.mockImplementation(
      () =>
        new Promise<LogInResult>((resolve) => {
          finish = resolve;
        }),
    );
    const container = logInForm();
    fill(container, '9876500001', 'Wrong-Password-1');
    await submit(container);
    await submit(container);
    fireEvent.click(submitButton(container));
    fireEvent.keyDown(input(container, 'password'), { key: 'Enter' });
    await submit(container);
    expect(api.logIn).toHaveBeenCalledTimes(1);
    expect(submitButton(container).getAttribute('aria-busy')).toBe('true');
    expect(submitButton(container).textContent).toContain('Logging in…');
    await act(async () => {
      finish(UNAUTHORIZED);
      await Promise.resolve();
    });
    await settle();
    expect(submitButton(container).getAttribute('aria-busy')).toBeNull();
  });

  it('TC-R1-44-52 (form) a 428 sends the same password again with a solution', async () => {
    const seen: string[] = [];
    api.logIn.mockImplementation(() => {
      seen.push(input(container, 'password').value);
      return Promise.resolve(api.logIn.mock.calls.length === 1 ? BOT_CHECK : OK);
    });
    const container = logInForm();
    fill(container, '9876500001', 'Right-Password-1');
    await submit(container);
    await settle();
    expect(api.logIn).toHaveBeenCalledTimes(2);
    expect(api.requestChallenge).toHaveBeenCalledWith('login');
    expect(api.logIn.mock.calls[0]?.[0]).toEqual({
      login: '9876500001',
      password: 'Right-Password-1',
    });
    expect(api.logIn.mock.calls[1]?.[0]).toEqual({
      login: '9876500001',
      password: 'Right-Password-1',
      botCheck: { challenge: 'c1', nonce: 'n1' },
    });
    expect(seen).toEqual(['Right-Password-1', 'Right-Password-1']);
    expect(assign).toHaveBeenCalledWith(TARGET);
  });

  it('TC-R1-44-45 (form) the form goes only to the target of the server', async () => {
    api.logIn.mockResolvedValue(OK);
    const container = logInForm();
    fill(container, 'wbprb26r0000001', 'Right-Password-1');
    await submit(container);
    await settle();
    expect(api.logIn).toHaveBeenCalledWith({
      login: 'wbprb26r0000001',
      password: 'Right-Password-1',
    });
    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith(TARGET);
  });

  it('R1-44 log-in: the notice, the lock wait and the links of the page', async () => {
    const { container } = render(
      createElement(LogInForm, {
        lang: 'en',
        target: '/profile',
        notice: 'session-ended',
        helpline: '',
      }),
    );
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      'Your session ended. Log in again.',
    );
    const hrefs = [...container.querySelectorAll('a')].map((link) => link.getAttribute('href'));
    expect(hrefs).toEqual(
      expect.arrayContaining(['/sign-up', '/reset-password', '/contact-request', '/help']),
    );

    api.logIn.mockResolvedValue({
      ok: false,
      kind: 'code',
      status: 429,
      code: 'too_many_requests',
      retryAfter: '900',
    });
    fill(container, '9876500001', 'Right-Password-1');
    await submit(container);
    await settle();
    expect(alertBox(container)?.textContent).toContain(
      'Too many wrong tries. Try again in 15 minutes.',
    );
  });

  it('R1-44 log-in: the Bengali page keeps the language in its links', () => {
    const { container } = render(
      createElement(LogInForm, {
        lang: 'bn',
        target: '/bn/profile',
        notice: 'logged-out',
        helpline: '',
      }),
    );
    expect(form(container).getAttribute('action')).toBe('/bn/log-in');
    const hrefs = [...container.querySelectorAll('a')].map((link) => link.getAttribute('href'));
    expect(hrefs).toEqual(
      expect.arrayContaining(['/bn/sign-up', '/bn/reset-password', '/bn/contact-request']),
    );
    expect(container.querySelector('[role="status"]')?.textContent).not.toBe('');
  });
});

describe('the log-out form', () => {
  it('R1-44 log-out: the click ends the session and opens the log-in page', async () => {
    let finish: (value: ApiResult<null>) => void = () => undefined;
    api.logOut.mockImplementation(
      () =>
        new Promise<ApiResult<null>>((resolve) => {
          finish = resolve;
        }),
    );
    const { container } = render(createElement(LogOutForm, { lang: 'en' }));
    expect(api.logOut).not.toHaveBeenCalled();
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/profile');
    await submit(container);
    await submit(container);
    expect(api.logOut).toHaveBeenCalledTimes(1);
    expect(submitButton(container).textContent).toContain('Logging out…');
    await act(async () => {
      finish({ ok: true, value: null });
      await Promise.resolve();
    });
    await settle();
    expect(assign).toHaveBeenCalledWith('/log-in?notice=logged-out');
  });

  it('R1-44 log-out: a 401 also opens the log-in page; an error shows the server text', async () => {
    api.logOut.mockResolvedValueOnce({
      ok: false,
      kind: 'code',
      status: 401,
      code: 'unauthorized',
      retryAfter: null,
    });
    const { container } = render(createElement(LogOutForm, { lang: 'bn' }));
    await submit(container);
    await settle();
    expect(assign).toHaveBeenCalledWith('/bn/log-in?notice=logged-out');

    cleanup();
    assign.mockClear();
    api.logOut.mockResolvedValueOnce({ ok: false, kind: 'unavailable' });
    const other = render(createElement(LogOutForm, { lang: 'en' })).container;
    await submit(other);
    await settle();
    expect(assign).not.toHaveBeenCalled();
    expect(alertBox(other)?.textContent).toContain(
      'We could not complete this now. Try again in a few minutes.',
    );
    expect(document.title).toBe('Error: Log out – WBPRB');
  });
});
