// @vitest-environment jsdom
// The registration flow of the account screens (components/account/SignUpFlow.tsx): step 1 (the
// details and the mobile OTP), step 2 (the email OTP) and step 3 (the password). The calls to C
// and O are mocks; the bot check solver is a mock.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiResult } from '../lib/account-api.types.js';

const api = vi.hoisted(() => ({
  requestRegistrationOtp: vi.fn(),
  verifyRegistrationOtp: vi.fn(),
  startRegistration: vi.fn(),
  setRegistrationEmail: vi.fn(),
  completeRegistration: vi.fn(),
  requestChallenge: vi.fn(),
}));
const pow = vi.hoisted(() => ({ solvePow: vi.fn() }));
vi.mock('../lib/account-api.client', () => api);
vi.mock('../lib/pow', () => pow);

const { SignUpFlow } = await import('../components/account/SignUpFlow.js');

const NOW = new Date('2026-12-10T10:00:00.000Z');
const SENT = { ok: true, value: { expiresInSeconds: 600, resendAfterSeconds: 60 } } as const;
const VERIFIED = { ok: true, value: { verificationToken: 'token-1' } } as const;
const STARTED = { ok: true, value: { registrationId: 'reg-1', expiresInSeconds: 1800 } } as const;

function failure(status: number, code: string): ApiResult<never> {
  return { ok: false, kind: 'code', status, code, retryAfter: null } as ApiResult<never>;
}

const BOT_CHECK = failure(428, 'bot_check_required');
const EXPIRED = failure(422, 'registration_expired');

let container: HTMLElement;

beforeEach(() => {
  for (const mock of [...Object.values(api), pow.solvePow]) mock.mockReset();
  api.requestRegistrationOtp.mockResolvedValue(SENT);
  api.verifyRegistrationOtp.mockResolvedValue(VERIFIED);
  api.startRegistration.mockResolvedValue(STARTED);
  api.setRegistrationEmail.mockResolvedValue({ ok: true, value: null });
  api.completeRegistration.mockResolvedValue({
    ok: true,
    value: { registrationNumber: 'WBPRB26R0000001' },
  });
  api.requestChallenge.mockResolvedValue({
    ok: true,
    value: { challenge: 'c1', difficultyBits: 8, expiresInSeconds: 120 },
  });
  pow.solvePow.mockResolvedValue('n1');
  document.title = '';
  container = render(
    createElement(SignUpFlow, { lang: 'en', maxTries: 5, now: () => NOW }),
  ).container;
});

afterEach(() => {
  cleanup();
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function byId<T extends HTMLElement = HTMLInputElement>(id: string): T {
  const element = document.getElementById(id);
  if (element === null) throw new Error(`no element #${id}`);
  return element as T;
}

function buttonNamed(name: string): HTMLButtonElement {
  const found = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent === name,
  );
  if (found === undefined) throw new Error(`no button ${name}`);
  return found;
}

async function click(name: string): Promise<void> {
  const button = buttonNamed(name);
  await act(async () => {
    button.click();
    await Promise.resolve();
  });
  await settle();
}

function fill(id: string, value: string): void {
  fireEvent.change(byId(id), { target: { value } });
}

function fillDetails(): void {
  fill('name', 'Riya Das');
  fill('dob-day', '20');
  fill('dob-month', '5');
  fill('dob-year', '2004');
  fill('mobile', '9876500011');
}

function otpBoxes(): HTMLInputElement[] {
  return [...container.querySelectorAll<HTMLInputElement>('input[name="otp"]')];
}

async function enterCode(code = '123456'): Promise<void> {
  otpBoxes().forEach((box, index) => {
    fireEvent.input(box, { target: { value: code[index] } });
  });
  await click('Verify');
}

function heading(): string {
  return container.querySelector('h2')?.textContent ?? '';
}

async function toStep2(): Promise<void> {
  fillDetails();
  await click('Send OTP');
  await enterCode();
  expect(heading()).toBe('Your email ID');
}

async function toStep3(): Promise<void> {
  await toStep2();
  fill('email', 'riya.das@example.test');
  await click('Send OTP');
  await enterCode();
  expect(heading()).toBe('Make a password');
}

function fillPasswords(password = 'Kantha-Stitch-2027', confirm = password): void {
  fill('password', password);
  fill('confirm', confirm);
}

function describedText(element: Element): string {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
}

function forms(): HTMLFormElement[] {
  return [...container.querySelectorAll('form')];
}

function expectPostForms(): void {
  expect(forms().length).toBeGreaterThan(0);
  for (const form of forms()) {
    expect(form.getAttribute('method')).toBe('post');
    expect(form.getAttribute('action')).toBe('/sign-up');
  }
}

function expectRequired(id: string): void {
  expect(byId(id).required).toBe(true);
  const mark = container.querySelector(`label[for="${id}"] .rb-req`);
  expect(mark?.getAttribute('aria-hidden')).toBe('true');
  expect(mark?.textContent).toBe('*');
}

describe('the registration flow', () => {
  it('TC-R1-44-18 an empty step 1 shows the error summary and sends no request', async () => {
    await click('Send OTP');
    expect(api.requestRegistrationOtp).not.toHaveBeenCalled();
    const summary = container.querySelector('[role="alert"]');
    expect(summary).not.toBeNull();
    expect(summary?.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(summary);
    expect(summary?.querySelector('h2')?.textContent).toBe('There are 3 problems');
    const links = [...(summary?.querySelectorAll('a') ?? [])];
    expect(links.map((a) => a.textContent)).toEqual([
      'Enter your name',
      'Enter your date of birth',
      'Enter your mobile number as 10 digits, like 9876543210',
    ]);
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['#name', '#dob-day', '#mobile']);
    expect(byId('name').getAttribute('aria-invalid')).toBe('true');
    expect(byId('mobile').getAttribute('aria-invalid')).toBe('true');
    expect(byId('dob-day').getAttribute('aria-invalid')).toBe('true');
    expect(describedText(byId('name'))).toContain('Enter your name');
    expect(describedText(byId('mobile'))).toContain(
      'Enter your mobile number as 10 digits, like 9876543210',
    );
    const dob = container.querySelector('fieldset');
    expect(describedText(dob as HTMLFieldSetElement)).toContain('Enter your date of birth');
    expect(document.title).toBe('Error: Your details – Sign up – WBPRB');
    for (const id of ['name', 'dob-day', 'dob-month', 'dob-year', 'mobile']) {
      expect(byId(id).value).toBe('');
    }

    fillDetails();
    await click('Send OTP');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(document.title).toBe('Your details – Sign up – WBPRB');
    expect(api.requestRegistrationOtp).toHaveBeenCalledTimes(1);
    expect(api.requestRegistrationOtp).toHaveBeenCalledWith({
      channel: 'sms',
      recipient: '9876500011',
    });
  });

  it('TC-R1-44-16 (sign-up) each form posts and no field can go into a URL', async () => {
    expectPostForms();
    fillDetails();
    await click('Send OTP');
    expect(forms()).toHaveLength(2);
    expectPostForms();
    await enterCode();
    expectPostForms();
    fill('email', 'riya.das@example.test');
    await click('Send OTP');
    expect(forms()).toHaveLength(2);
    expectPostForms();
    await enterCode();
    expect(heading()).toBe('Make a password');
    expectPostForms();
  });

  it('TC-R1-44-17 (sign-up) the fields have labels and autocomplete values', async () => {
    const name = byId('name');
    expect(container.querySelector('label[for="name"]')?.textContent).toContain("Candidate's name");
    expect(name.getAttribute('autocomplete')).toBe('name');
    expect(name.getAttribute('spellcheck')).toBe('false');
    expect(name.maxLength).toBe(400);
    expectRequired('name');
    expect(
      ['day', 'month', 'year'].map((p) => byId(`dob-${p}`).getAttribute('autocomplete')),
    ).toEqual(['bday-day', 'bday-month', 'bday-year']);
    const legend = container.querySelector('fieldset legend');
    expect(legend?.textContent).toContain('Date of birth');
    expect(legend?.querySelector('.rb-req')?.getAttribute('aria-hidden')).toBe('true');
    for (const p of ['day', 'month', 'year']) expect(byId(`dob-${p}`).required).toBe(true);
    const mobile = byId('mobile');
    expect(container.querySelector('label[for="mobile"]')?.textContent).toContain('Mobile number');
    expect(mobile.type).toBe('tel');
    expect(mobile.getAttribute('inputmode')).toBe('numeric');
    expect(mobile.getAttribute('autocomplete')).toBe('tel-national');
    expect(mobile.maxLength).toBe(20);
    expect(mobile.closest('.rb-input-group')?.querySelector('.rb-input-affix')?.textContent).toBe(
      '+91',
    );
    expectRequired('mobile');

    fillDetails();
    await click('Send OTP');
    await enterCode();
    const email = byId('email');
    expect(container.querySelector('label[for="email"]')?.textContent).toContain('Email ID');
    expect(email.type).toBe('email');
    expect(email.getAttribute('autocomplete')).toBe('email');
    expect(email.getAttribute('spellcheck')).toBe('false');
    expect(email.maxLength).toBe(320);
    expectRequired('email');

    fill('email', 'riya.das@example.test');
    await click('Send OTP');
    await enterCode();
    for (const id of ['password', 'confirm']) {
      const field = byId(id);
      expect(field.type).toBe('password');
      expect(field.getAttribute('autocomplete')).toBe('new-password');
      expect(field.maxLength).toBe(512);
      expectRequired(id);
    }
    expect(container.querySelector('label[for="password"]')?.textContent).toContain('Password');
    expect(container.querySelector('label[for="confirm"]')?.textContent).toContain(
      'Confirm password',
    );
    const password = byId('password');
    const hint = byId<HTMLElement>('password-hint');
    expect(hint.textContent).toBe(
      'At least 10 characters. Do not use your name, mobile number or date of birth. Do not use a password from another website.',
    );
    expect(hint.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(password.getAttribute('aria-describedby')?.split(' ')).toContain('password-hint');
    expect(byId('confirm').getAttribute('aria-describedby')).toBeNull();
  });

  it('TC-R1-44-32 (flow) a double submit of Create account sends 1 request', async () => {
    await toStep3();
    api.completeRegistration.mockImplementation(() => new Promise(() => undefined));
    fillPasswords();
    const form = byId<HTMLFormElement>('password').closest('form') as HTMLFormElement;
    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
      await Promise.resolve();
    });
    expect(api.completeRegistration).toHaveBeenCalledTimes(1);
    expect(api.completeRegistration).toHaveBeenCalledWith({
      registrationId: 'reg-1',
      password: 'Kantha-Stitch-2027',
    });
    const button = form.querySelector('button[type="submit"]');
    expect(button?.getAttribute('aria-busy')).toBe('true');
    expect(button?.textContent).toBe('Creating account…');
  });

  it('TC-R1-44-33 (flow) a lost answer, then registration_expired, shows the text that the account can exist', async () => {
    await toStep3();
    api.completeRegistration.mockResolvedValueOnce({ ok: false, kind: 'unavailable' });
    fillPasswords();
    await click('Create account');
    expect(container.textContent).toContain(
      'We could not complete this now. Try again in a few minutes.',
    );
    api.completeRegistration.mockResolvedValueOnce(EXPIRED);
    fillPasswords();
    await click('Create account');
    expect(api.completeRegistration).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain(
      'Your account can already exist. Log in with your mobile number. If you cannot log in, start again.',
    );
    const link = [...container.querySelectorAll('a')].find((a) => a.textContent === 'Log in');
    expect(link?.getAttribute('href')).toBe('/log-in');
  });

  it('TC-R1-44-30 (flow) Start again keeps the 3 values and drops the token', async () => {
    await toStep3();
    api.completeRegistration.mockResolvedValueOnce(EXPIRED);
    fillPasswords();
    await click('Create account');
    expect(container.textContent).toContain(
      'The time to finish the registration ended. Start again.',
    );
    await click('Start again');
    expect(heading()).toBe('Your details and mobile number');
    expect(
      ['name', 'dob-day', 'dob-month', 'dob-year', 'mobile'].map((id) => byId(id).value),
    ).toEqual(['Riya Das', '20', '5', '2004', '9876500011']);
    for (const id of ['name', 'mobile']) expect(byId(id).readOnly).toBe(false);
    expect(otpBoxes()).toHaveLength(0);
    expect(document.activeElement).toBe(container.querySelector('h2'));

    // A new mobile code makes a new draft: the old token and the old registration ID are gone.
    api.verifyRegistrationOtp.mockResolvedValueOnce({
      ok: true,
      value: { verificationToken: 'token-2' },
    });
    await click('Send OTP');
    await enterCode();
    expect(api.startRegistration).toHaveBeenLastCalledWith({
      name: 'Riya Das',
      dateOfBirth: '2004-05-20',
      mobile: '9876500011',
      verificationToken: 'token-2',
    });
  });

  it('TC-R1-44-35 (flow) a 428 of the start sends the same token again with a solution', async () => {
    let solve: (nonce: string) => void = () => undefined;
    pow.solvePow.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          solve = resolve;
        }),
    );
    api.startRegistration.mockResolvedValueOnce(BOT_CHECK).mockResolvedValueOnce(STARTED);
    fillDetails();
    await click('Send OTP');
    await enterCode();
    const statuses = [...container.querySelectorAll('[role="status"]')].map((e) => e.textContent);
    expect(statuses).toContain('Checking your browser. This can take a few seconds.');
    expect(api.requestChallenge).toHaveBeenCalledWith('registration');
    await act(async () => {
      solve('n1');
      await Promise.resolve();
    });
    await settle();
    expect(api.startRegistration).toHaveBeenCalledTimes(2);
    const [first, second] = api.startRegistration.mock.calls.map((c) => c[0] as object);
    expect(first).toEqual({
      name: 'Riya Das',
      dateOfBirth: '2004-05-20',
      mobile: '9876500011',
      verificationToken: 'token-1',
    });
    expect(second).toEqual({ ...first, botCheck: { challenge: 'c1', nonce: 'n1' } });
    expect(api.verifyRegistrationOtp).toHaveBeenCalledTimes(1);
    expect(heading()).toBe('Your email ID');
    expect(container.textContent).not.toContain('Checking your browser.');
  });

  it('TC-R1-44-35 (flow) a second 428 shows the failed bot check and sends no third start', async () => {
    api.startRegistration.mockResolvedValue(BOT_CHECK);
    fillDetails();
    await click('Send OTP');
    await enterCode();
    expect(api.startRegistration).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('We could not check your browser. Try again.');
    await settle();
    expect(api.startRegistration).toHaveBeenCalledTimes(2);
  });
});
