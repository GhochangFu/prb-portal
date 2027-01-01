// @vitest-environment jsdom
// The public page of a contact change request (R1-105, components/account/ContactRequestFlow.tsx) in
// React: the registration number and the date of birth, the 2 codes, the end. The calls to C are
// mocks; the flow runs with the real OTP state (useOtp).
import { PAIR_MAX_TRIES } from '@prb/notify';
import { t } from '@prb/ui';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OtpSent } from '../lib/account-api.client.js';
import type { ApiResult } from '../lib/account-api.types.js';

const api = vi.hoisted(() => ({
  requestContactCodes: vi.fn(),
  completeContactRequest: vi.fn(),
  requestChallenge: vi.fn(),
}));
vi.mock('../lib/account-api.client', () => api);

const { ContactRequestFlow } = await import('../components/account/ContactRequestFlow.js');

const SENT: ApiResult<OtpSent> = {
  ok: true,
  value: { expiresInSeconds: 600, resendAfterSeconds: 60 },
};
const DONE: ApiResult<null> = { ok: true, value: null };
const INVALID = failure(422, 'otp_invalid');
const PERSON = { registrationNo: 'WBPRB26R0000001', dateOfBirth: '2003-08-14' };

function failure(status: number, code: string): ApiResult<never> {
  return { ok: false, kind: 'code', status, code, retryAfter: null } as ApiResult<never>;
}

beforeEach(() => {
  api.requestContactCodes.mockResolvedValue(SENT);
  api.completeContactRequest.mockResolvedValue(DONE);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

function open(lang: 'en' | 'bn' = 'en'): HTMLElement {
  return render(createElement(ContactRequestFlow, { lang, helpline: '' })).container;
}

function input(container: HTMLElement, id: string): HTMLInputElement {
  const found = container.querySelector<HTMLInputElement>(`#${id}`);
  if (found === null) throw new Error(`no #${id}`);
  return found;
}

function boxes(container: HTMLElement, name: 'mobileCode' | 'emailCode'): HTMLInputElement[] {
  return [...container.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)];
}

function button(container: HTMLElement, text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll('button')].find((b) => b.textContent === text);
  if (found === undefined) throw new Error(`no button ${text}`);
  return found;
}

async function submit(field: Element | undefined, times = 1): Promise<void> {
  const form = field?.closest('form');
  if (form === null || form === undefined) throw new Error('no form');
  await act(async () => {
    for (let index = 0; index < times; index += 1) fireEvent.submit(form);
    await Promise.resolve();
  });
}

function fillPerson(container: HTMLElement, registrationNo = 'WBPRB26R0000001'): void {
  const values = {
    registrationNo,
    'dob-day': '14',
    'dob-month': '08',
    'dob-year': '2003',
  };
  for (const [id, value] of Object.entries(values)) {
    fireEvent.change(input(container, id), { target: { value } });
  }
}

async function toCodes(container: HTMLElement): Promise<void> {
  fillPerson(container);
  await submit(input(container, 'registrationNo'));
  await waitFor(() => {
    expect(boxes(container, 'mobileCode')).toHaveLength(6);
  });
}

function typeCodes(container: HTMLElement, mobileCode: string, emailCode: string): void {
  for (const [name, code] of [
    ['mobileCode', mobileCode],
    ['emailCode', emailCode],
  ] as const) {
    boxes(container, name).forEach((box, index) => {
      fireEvent.input(box, { target: { value: code[index] ?? '' } });
    });
  }
}

const alerts = (container: HTMLElement): Element[] => [
  ...container.querySelectorAll('[role="alert"]'),
];

describe('the page of a contact change request', () => {
  it('TC-R1-105-83 (person) the 2 fields have labels; an empty form gives 2 errors and no request', async () => {
    const container = open();
    expect(container.querySelector('h1')?.textContent).toBe(t('en', 'contactRequest.title'));
    const number = input(container, 'registrationNo');
    expect(container.querySelector('label[for="registrationNo"]')?.textContent).toContain(
      'Registration number',
    );
    const form = number.closest('form');
    expect(form?.getAttribute('method')).toBe('post');
    expect(form?.getAttribute('action')).toBe('/contact-request');
    await submit(number);
    expect(api.requestContactCodes).not.toHaveBeenCalled();
    const links = [...(alerts(container)[0]?.querySelectorAll('a') ?? [])];
    expect(links.map((link) => [link.getAttribute('href'), link.textContent])).toEqual([
      ['#registrationNo', t('en', 'contactRequest.error.registrationNoRequired')],
      ['#dob-day', 'Enter your date of birth'],
    ]);

    // The routes of the request take no mobile number.
    fillPerson(container, '9876500001');
    await submit(number);
    expect(api.requestContactCodes).not.toHaveBeenCalled();
    expect(alerts(container)[0]?.textContent).toContain(
      t('en', 'contactRequest.error.registrationNo'),
    );
  });

  it('TC-R1-163-04 (codes) the line about the Updates tab shows 1 time, after the email code', async () => {
    const line =
      'Did the code not come? Look in the "Updates" tab and the spam folder of your e-mail.';
    const container = open();
    expect(container.textContent).not.toContain(line);
    await toCodes(container);
    const text = container.textContent;
    expect(text.split(line)).toHaveLength(2);
    expect(text.indexOf(line)).toBeGreaterThan(text.indexOf(t('en', 'contactRequest.codes.email')));
  });

  it('TC-R1-105-83 (codes) each answer 202 gives the same text, and 1 submit sends the 2 codes', async () => {
    const container = open();
    await toCodes(container);
    expect(api.requestContactCodes).toHaveBeenCalledWith(PERSON);
    const text = container.textContent;
    expect(text).toContain('If a request is open, we sent 2 codes');
    for (const words of ['WBPRB26R0000001', 'not found', 'no account', 'XXXXX', 'Sent to']) {
      expect(text).not.toContain(words);
    }
    for (const name of ['mobileCode', 'emailCode'] as const) {
      const first = boxes(container, name)[0];
      expect(first?.getAttribute('autocomplete')).toBe('one-time-code');
      for (const box of boxes(container, name)) expect(box.inputMode).toBe('numeric');
    }
    expect([...container.querySelectorAll('legend')].map((legend) => legend.textContent)).toEqual([
      t('en', 'contactRequest.codes.sms'),
      t('en', 'contactRequest.codes.email'),
    ]);
    // 1 button for new codes: a new set replaces the 2 codes.
    expect(
      [...container.querySelectorAll('button')].filter((b) => b.textContent.includes('Resend')),
    ).toHaveLength(1);

    typeCodes(container, '123456', '654321');
    await submit(boxes(container, 'mobileCode')[0]);
    expect(api.completeContactRequest).toHaveBeenCalledWith({
      ...PERSON,
      mobileCode: '123456',
      emailCode: '654321',
    });
    const link = container.querySelector('a[href="/reset-password"]');
    expect(link).not.toBeNull();
    expect(document.activeElement?.textContent).toBe(t('en', 'contactRequest.done.h2'));
    expect(container.querySelectorAll('input')).toHaveLength(0);
  });

  it('TC-R1-105-83 (wrong) a wrong pair gives 1 message for the 2 fields; 5 wrong pairs end the set', async () => {
    api.completeContactRequest.mockResolvedValue(INVALID);
    const container = open();
    await toCodes(container);
    for (const left of ['4', '3', '2', '1']) {
      typeCodes(container, '123456', '654321');
      await submit(boxes(container, 'mobileCode')[0]);
      const message = t('en', 'contactRequest.error.codes', { n: left });
      expect(alerts(container)[0]?.querySelectorAll('a')).toHaveLength(1);
      expect(alerts(container)[0]?.textContent).toContain(message);
      for (const name of ['mobileCode', 'emailCode'] as const) {
        const first = boxes(container, name)[0];
        expect(first?.value).toBe('');
        expect(first?.getAttribute('aria-invalid')).toBe('true');
        const ids = (first?.getAttribute('aria-describedby') ?? '').split(' ');
        const described = ids.map((id) => document.getElementById(id)?.textContent ?? '');
        expect(described).toContain(message);
      }
    }
    typeCodes(container, '123456', '654321');
    await submit(boxes(container, 'mobileCode')[0]);
    expect(api.completeContactRequest).toHaveBeenCalledTimes(PAIR_MAX_TRIES);
    expect(alerts(container)[0]?.textContent).toContain(t('en', 'contactRequest.error.noTries'));
    const confirm = button(container, t('en', 'contactRequest.codes.submit'));
    expect(confirm.getAttribute('aria-disabled')).toBe('true');
    typeCodes(container, '123456', '654321');
    await submit(boxes(container, 'mobileCode')[0]);
    expect(api.completeContactRequest).toHaveBeenCalledTimes(PAIR_MAX_TRIES);
  });

  it('TC-R1-105-83 (incomplete) a missing code is an error of its field, with no request', async () => {
    const container = open();
    await toCodes(container);
    typeCodes(container, '123456', '65');
    await submit(boxes(container, 'mobileCode')[0]);
    expect(api.completeContactRequest).not.toHaveBeenCalled();
    const links = [...(alerts(container)[0]?.querySelectorAll('a') ?? [])];
    expect(links.map((link) => [link.getAttribute('href'), link.textContent])).toEqual([
      ['#emailCode', t('en', 'contactRequest.error.emailCode')],
    ]);
    expect(boxes(container, 'mobileCode')[0]?.value).toBe('1');
  });

  it('TC-R1-105-86 (portal) 2 submits send 1 request, and the page is the end page', async () => {
    let finish: (value: ApiResult<null>) => void = () => undefined;
    api.completeContactRequest.mockImplementation(
      () =>
        new Promise<ApiResult<null>>((resolve) => {
          finish = resolve;
        }),
    );
    const container = open();
    await toCodes(container);
    typeCodes(container, '123456', '654321');
    await submit(boxes(container, 'mobileCode')[0], 2);
    expect(api.completeContactRequest).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish(DONE);
      await Promise.resolve();
    });
    expect(container.textContent).toContain(t('en', 'contactRequest.done.h2'));
    expect(alerts(container)).toHaveLength(0);
  });

  it('TC-R1-105-86 (no answer) a lost answer does not say that the codes are wrong', async () => {
    api.completeContactRequest.mockResolvedValue({ ok: false, kind: 'unavailable' });
    const container = open();
    await toCodes(container);
    typeCodes(container, '123456', '654321');
    await submit(boxes(container, 'mobileCode')[0]);
    expect(alerts(container)[0]?.textContent).toContain(t('en', 'contactRequest.error.unknown'));
  });

  it('TC-R1-105-83 (send) an error of the send stays on the first step', async () => {
    api.requestContactCodes.mockResolvedValue({ ok: false, kind: 'unavailable' });
    const container = open();
    fillPerson(container);
    await submit(input(container, 'registrationNo'));
    expect(alerts(container)).toHaveLength(1);
    expect(boxes(container, 'mobileCode')).toHaveLength(0);
    expect(input(container, 'registrationNo').value).toBe('WBPRB26R0000001');
  });

  it('TC-R1-105-83 (details) the candidate can go back and correct the details', async () => {
    const container = open();
    await toCodes(container);
    fireEvent.click(button(container, 'Change these details'));
    expect(input(container, 'registrationNo').value).toBe('WBPRB26R0000001');
    expect(input(container, 'dob-year').value).toBe('2003');
    expect(boxes(container, 'mobileCode')).toHaveLength(0);
  });

  it('TC-R1-105-83 (Bengali) the page and its links are Bengali', async () => {
    const container = open('bn');
    expect(container.querySelector('form')?.getAttribute('action')).toBe('/bn/contact-request');
    await toCodes(container);
    expect(container.textContent).toContain(t('bn', 'contactRequest.codes.sent'));
    typeCodes(container, '123456', '654321');
    await submit(boxes(container, 'mobileCode')[0]);
    expect(container.querySelector('a[href="/bn/reset-password"]')).not.toBeNull();
    expect(container.textContent).not.toMatch(/[A-Za-z]/);
  });
});
