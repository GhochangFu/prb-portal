// @vitest-environment jsdom
// The calls of the account screens in the browser to the candidate group C and the OTP service O.
import type { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPowAdapter } from '@prb/bot-check';
import { accountErrorMessage } from '../components/account/messages.js';
import {
  ACCOUNT_API_TIMEOUT_MS,
  changeContact,
  completeContactRequest,
  completeRegistration,
  completeReset,
  extendSession,
  logIn,
  logOut,
  readSessionTimes,
  refuseContactRequest,
  requestChallenge,
  requestContactCodes,
  requestContactOtp,
  requestRegistrationOtp,
  requestResetOtp,
  setRegistrationEmail,
  startRegistration,
  verifyContactOtp,
  verifyRegistrationOtp,
  verifyResetOtp,
} from '../lib/account-api.client.js';
import type { ApiResult, ErrorContext } from '../lib/account-api.types.js';
import { withBotCheck } from '../lib/bot-check.client.js';

const BOT = { challenge: 'p.s', nonce: '1a' };
const TOKEN = 't'.repeat(43);
const OTP_SENT = { status: 'accepted', expiresInSeconds: 600, resendAfterSeconds: 60 };
const VERIFIED = { verified: true, verificationToken: TOKEN };

interface Helper {
  name: string;
  run: () => Promise<ApiResult<unknown>>;
  method: string;
  path: string;
  keys: string[] | null; // null: no body
  okStatus: number;
  okBody: unknown;
  context: ErrorContext;
}

// The helpers of TC-R1-44-14 (the first 13) and the 3 more helpers of the screens.
const HELPERS: Helper[] = [
  {
    name: 'requestRegistrationOtp',
    run: () => requestRegistrationOtp({ channel: 'sms', recipient: '9876500001', botCheck: BOT }),
    method: 'POST',
    path: '/candidate/v1/otp/request',
    keys: ['botCheck', 'channel', 'purpose', 'recipient'],
    okStatus: 202,
    okBody: OTP_SENT,
    context: 'otpRequest',
  },
  {
    name: 'verifyRegistrationOtp',
    run: () => verifyRegistrationOtp({ channel: 'email', recipient: 'a@example.test', code: '1' }),
    method: 'POST',
    path: '/candidate/v1/otp/verify',
    keys: ['channel', 'code', 'purpose', 'recipient'],
    okStatus: 200,
    okBody: VERIFIED,
    context: 'otpVerifyEmail',
  },
  {
    name: 'startRegistration',
    run: () =>
      startRegistration({
        name: 'ANANYA MONDAL',
        dateOfBirth: '2001-04-15',
        mobile: '9876500001',
        verificationToken: TOKEN,
      }),
    method: 'POST',
    path: '/candidate/v1/registration/start',
    keys: ['dateOfBirth', 'mobile', 'name', 'verificationToken'],
    okStatus: 201,
    okBody: { registrationId: 'r'.repeat(43), expiresInSeconds: 1800 },
    context: 'registrationStart',
  },
  {
    name: 'setRegistrationEmail',
    run: () =>
      setRegistrationEmail({
        registrationId: 'r'.repeat(43),
        email: 'a@example.test',
        verificationToken: TOKEN,
      }),
    method: 'POST',
    path: '/candidate/v1/registration/email',
    keys: ['email', 'registrationId', 'verificationToken'],
    okStatus: 204,
    okBody: null,
    context: 'registrationEmail',
  },
  {
    name: 'completeRegistration',
    run: () => completeRegistration({ registrationId: 'r'.repeat(43), password: 'p' }),
    method: 'POST',
    path: '/candidate/v1/registration/complete',
    keys: ['password', 'registrationId'],
    okStatus: 201,
    okBody: { registrationNumber: 'WBPRB26R0000001' },
    context: 'registrationComplete',
  },
  {
    name: 'logIn',
    run: () => logIn({ login: '9876500001', password: 'p' }),
    method: 'POST',
    path: '/candidate/v1/session',
    keys: ['login', 'password'],
    okStatus: 200,
    okBody: { registrationNumber: 'WBPRB26R0000001' },
    context: 'login',
  },
  {
    name: 'logOut',
    run: () => logOut(),
    method: 'DELETE',
    path: '/candidate/v1/session',
    keys: null,
    okStatus: 204,
    okBody: null,
    context: 'session',
  },
  {
    name: 'requestResetOtp',
    run: () => requestResetOtp({ login: '9876500001' }),
    method: 'POST',
    path: '/candidate/v1/password-reset/otp',
    keys: ['login'],
    okStatus: 202,
    okBody: OTP_SENT,
    context: 'resetOtp',
  },
  {
    name: 'verifyResetOtp',
    run: () => verifyResetOtp({ login: '9876500001', dateOfBirth: '2003-08-14', code: '1' }),
    method: 'POST',
    path: '/candidate/v1/password-reset/verify',
    keys: ['code', 'dateOfBirth', 'login'],
    okStatus: 200,
    okBody: VERIFIED,
    context: 'resetVerify',
  },
  {
    name: 'completeReset',
    run: () =>
      completeReset({
        login: '9876500001',
        dateOfBirth: '2003-08-14',
        verificationToken: TOKEN,
        newPassword: 'p',
      }),
    method: 'POST',
    path: '/candidate/v1/password-reset/complete',
    keys: ['dateOfBirth', 'login', 'newPassword', 'verificationToken'],
    okStatus: 204,
    okBody: null,
    context: 'resetComplete',
  },
  {
    name: 'requestContactOtp',
    run: () => requestContactOtp({ channel: 'sms', target: 'old', newValue: '9876500002' }),
    method: 'POST',
    path: '/candidate/v1/account/contact-change/otp',
    keys: ['channel', 'newValue', 'target'],
    okStatus: 202,
    okBody: OTP_SENT,
    context: 'contactOtp',
  },
  {
    name: 'verifyContactOtp',
    run: () =>
      verifyContactOtp({ channel: 'sms', target: 'new', newValue: '9876500002', code: '1' }),
    method: 'POST',
    path: '/candidate/v1/account/contact-change/verify',
    keys: ['channel', 'code', 'newValue', 'target'],
    okStatus: 200,
    okBody: VERIFIED,
    context: 'contactVerifySms',
  },
  {
    name: 'changeContact',
    run: () =>
      changeContact({ channel: 'email', newValue: 'b@example.test', oldToken: 'o', newToken: 'n' }),
    method: 'POST',
    path: '/candidate/v1/account/contact-change',
    keys: ['channel', 'newToken', 'newValue', 'oldToken'],
    okStatus: 204,
    okBody: null,
    context: 'contactChangeEmail',
  },
  {
    name: 'requestContactCodes',
    run: () =>
      requestContactCodes({ registrationNo: 'WBPRB26R0000001', dateOfBirth: '2003-08-14' }),
    method: 'POST',
    path: '/candidate/v1/contact-request/codes',
    keys: ['dateOfBirth', 'registrationNo'],
    okStatus: 202,
    okBody: OTP_SENT,
    context: 'otpRequest',
  },
  {
    name: 'completeContactRequest',
    run: () =>
      completeContactRequest({
        registrationNo: 'WBPRB26R0000001',
        dateOfBirth: '2003-08-14',
        mobileCode: '1',
        emailCode: '2',
      }),
    method: 'POST',
    path: '/candidate/v1/contact-request/complete',
    keys: ['dateOfBirth', 'emailCode', 'mobileCode', 'registrationNo'],
    okStatus: 204,
    okBody: null,
    context: 'otpVerifySms',
  },
  {
    name: 'refuseContactRequest',
    run: () => refuseContactRequest(),
    method: 'POST',
    path: '/candidate/v1/account/contact-request/refuse',
    keys: [],
    okStatus: 204,
    okBody: null,
    context: 'session',
  },
  {
    name: 'readSessionTimes',
    run: () => readSessionTimes(),
    method: 'GET',
    path: '/candidate/v1/session',
    keys: null,
    okStatus: 200,
    okBody: { idleExpiresInSeconds: 1500, absoluteExpiresInSeconds: 40000 },
    context: 'session',
  },
  {
    name: 'extendSession',
    run: () => extendSession(),
    method: 'POST',
    path: '/candidate/v1/session/extend',
    keys: [],
    okStatus: 204,
    okBody: null,
    context: 'session',
  },
  {
    name: 'requestChallenge',
    run: () => requestChallenge('login'),
    method: 'POST',
    path: '/candidate/v1/bot-check/challenge',
    keys: ['action'],
    okStatus: 200,
    okBody: { challenge: 'p.s', difficultyBits: 8, expiresInSeconds: 300 },
    context: 'login',
  },
];

function answer(status: number, body: unknown): Response {
  if (status === 204 || body === null) return new Response(null, { status });
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const fetchMock = vi.fn<typeof fetch>();

// The JSON body of a request of the mock (the last one without an index).
function sentBody(index?: number): Record<string, unknown> {
  const call = index === undefined ? fetchMock.mock.lastCall : fetchMock.mock.calls[index];
  const body = call?.[1]?.body;
  return JSON.parse(typeof body === 'string' ? body : 'null') as Record<string, unknown>;
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the client helpers of the account screens', () => {
  it('TC-R1-44-14 each helper sends the method, the path, the headers and only the keys of its DTO', async () => {
    for (const helper of HELPERS) {
      fetchMock.mockResolvedValueOnce(answer(helper.okStatus, helper.okBody));
      const result = await helper.run();
      expect(result.ok, helper.name).toBe(true);
      const [url, init] = fetchMock.mock.calls.at(-1) ?? [];
      expect(url, helper.name).toBe(helper.path);
      expect(typeof url === 'string' && !url.includes('?'), helper.name).toBe(true);
      expect(init?.method, helper.name).toBe(helper.method);
      expect((init?.headers as Record<string, string>)['content-type'], helper.name).toBe(
        'application/json',
      );
      expect(init?.credentials, helper.name).toBe('same-origin');
      expect(init?.cache, helper.name).toBe('no-store');
      expect(init?.signal, helper.name).toBeInstanceOf(AbortSignal);
      if (helper.keys === null) {
        expect(init?.body, helper.name).toBeUndefined();
      } else {
        expect(Object.keys(sentBody()).sort(), helper.name).toStrictEqual(helper.keys);
      }
    }
    expect(fetchMock).toHaveBeenCalledTimes(HELPERS.length);

    // The fixed values of the bodies.
    const bodyOf = (index: number) => sentBody(index);
    expect(bodyOf(0)).toStrictEqual({
      purpose: 'registration',
      channel: 'sms',
      recipient: '9876500001',
      botCheck: BOT,
    });
    expect(bodyOf(1).purpose).toBe('registration');

    // Without botCheck there is no key botCheck; with target new there is the key oldToken.
    fetchMock.mockImplementation(() => Promise.resolve(answer(202, OTP_SENT)));
    await requestRegistrationOtp({ channel: 'sms', recipient: '9876500001' });
    expect(Object.keys(sentBody())).not.toContain('botCheck');
    await requestResetOtp({ login: '9876500001', botCheck: BOT });
    expect(Object.keys(sentBody()).sort()).toStrictEqual(['botCheck', 'login']);
    await requestContactOtp({
      channel: 'sms',
      target: 'new',
      newValue: '9876500002',
      oldToken: 'o',
    });
    expect(Object.keys(sentBody()).sort()).toStrictEqual([
      'channel',
      'newValue',
      'oldToken',
      'target',
    ]);
    fetchMock.mockImplementation(() => Promise.resolve(answer(200, { registrationNumber: 'R' })));
    await logIn({ login: '9876500001', password: 'p', botCheck: BOT });
    expect(Object.keys(sentBody()).sort()).toStrictEqual(['botCheck', 'login', 'password']);
    fetchMock.mockImplementation(() =>
      Promise.resolve(answer(201, { registrationId: 'r', expiresInSeconds: 1 })),
    );
    await startRegistration({
      name: 'A',
      dateOfBirth: '2001-04-15',
      mobile: '9876500001',
      verificationToken: TOKEN,
      botCheck: BOT,
    });
    expect(Object.keys(sentBody()).sort()).toStrictEqual([
      'botCheck',
      'dateOfBirth',
      'mobile',
      'name',
      'verificationToken',
    ]);
  });

  it('TC-R1-44-14 a 202 gives the 2 times and a 429 gives the header Retry-After', async () => {
    fetchMock.mockResolvedValueOnce(answer(202, OTP_SENT));
    expect(await requestRegistrationOtp({ channel: 'sms', recipient: '9876500001' })).toStrictEqual(
      { ok: true, value: { expiresInSeconds: 600, resendAfterSeconds: 60 } },
    );

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'too_many_requests', requestId: 'r' }), {
        status: 429,
        headers: { 'content-type': 'application/json', 'Retry-After': '120' },
      }),
    );
    expect(await requestRegistrationOtp({ channel: 'sms', recipient: '9876500001' })).toStrictEqual(
      { ok: false, kind: 'code', status: 429, code: 'too_many_requests', retryAfter: '120' },
    );

    // Only the fields of the interface.
    fetchMock.mockResolvedValueOnce(answer(200, VERIFIED));
    expect(
      await verifyResetOtp({ login: '9876500001', dateOfBirth: '2003-08-14', code: '1' }),
    ).toStrictEqual({
      ok: true,
      value: { verificationToken: TOKEN },
    });
    fetchMock.mockResolvedValueOnce(answer(422, { error: 'otp_invalid', requestId: 'r' }));
    expect(
      await verifyResetOtp({ login: '9876500001', dateOfBirth: '2003-08-14', code: '1' }),
    ).toStrictEqual({
      ok: false,
      kind: 'code',
      status: 422,
      code: 'otp_invalid',
      retryAfter: null,
    });
  });

  it('TC-R1-44-14 no helper writes to the console, a storage or a cookie', async () => {
    const spies = [
      vi.spyOn(console, 'log'),
      vi.spyOn(console, 'info'),
      vi.spyOn(console, 'debug'),
      vi.spyOn(console, 'warn'),
      vi.spyOn(console, 'error'),
      vi.spyOn(Storage.prototype, 'setItem'),
      vi.spyOn(document, 'cookie', 'set'),
    ];
    for (const helper of HELPERS) {
      fetchMock.mockResolvedValueOnce(answer(helper.okStatus, helper.okBody));
      await helper.run();
      fetchMock.mockResolvedValueOnce(answer(422, { error: 'otp_invalid' }));
      await helper.run();
      fetchMock.mockResolvedValueOnce(answer(500, { error: 'internal_error' }));
      await helper.run();
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      await helper.run();
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('TC-R1-44-02 each unknown answer gives the text of account.error.server', async () => {
    const answers: [string, () => Promise<Response>][] = [
      ['a', () => Promise.resolve(answer(500, { error: 'internal_error', requestId: 'r1' }))],
      ['b', () => Promise.resolve(answer(422, { error: 'new_unknown_code', requestId: 'r2' }))],
      ['c', () => Promise.resolve(answer(200, '<html>'))],
      ['d', () => Promise.resolve(new Response('', { status: 502 }))],
      ['e', () => Promise.reject(new TypeError('Failed to fetch'))],
      ['415', () => Promise.resolve(answer(415, { error: 'unsupported_media_type' }))],
    ];
    for (const helper of HELPERS) {
      for (const [label, make] of answers) {
        fetchMock.mockImplementationOnce(make);
        const result = await helper.run();
        expect(result, `${helper.name} ${label}`).toStrictEqual({ ok: false, kind: 'unavailable' });
        if (result.ok) continue;
        const text = accountErrorMessage('en', helper.context, result);
        expect(text).toBe('We could not complete this now. Try again in a few minutes.');
        for (const secret of ['r1', 'r2', 'new_unknown_code', 'TypeError', '502', '<html>']) {
          expect(text).not.toContain(secret);
        }
      }
    }
  });

  it('TC-R1-44-02 (f) a request with no answer is aborted after 10 000 ms', async () => {
    expect(ACCOUNT_API_TIMEOUT_MS).toBe(10_000);
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          signal = init?.signal ?? undefined;
          signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        }),
    );
    const pending = logIn({ login: '9876500001', password: 'p' });
    vi.advanceTimersByTime(9_999);
    expect(signal?.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(signal?.aborted).toBe(true);
    expect(await pending).toStrictEqual({ ok: false, kind: 'unavailable' });
  });
});

describe('the bot check of the client', () => {
  const adapter = createPowAdapter({
    redis: { set: () => Promise.resolve('OK') } as unknown as Redis,
    hmacKey: 'k'.repeat(32),
    difficultyBits: 8,
    challengeTtlSeconds: 300,
  });
  const required: ApiResult<never> = {
    ok: false,
    kind: 'code',
    status: 428,
    code: 'bot_check_required',
    retryAfter: null,
  };

  it('TC-R1-44-35 (client) withBotCheck solves 1 challenge and sends the request again', async () => {
    const issued = adapter.issue('registration');
    fetchMock.mockImplementation(() => Promise.resolve(answer(200, issued)));
    const call = vi
      .fn<(botCheck?: { challenge: string; nonce: string }) => Promise<ApiResult<string>>>()
      .mockResolvedValueOnce(required)
      .mockResolvedValueOnce({ ok: true, value: 'done' });
    const onSolving = vi.fn<(solving: boolean) => void>();

    expect(await withBotCheck('registration', call, onSolving)).toStrictEqual({
      ok: true,
      value: 'done',
    });
    expect(call).toHaveBeenCalledTimes(2);
    expect(call.mock.calls[0]?.[0]).toBeUndefined();
    const solution = call.mock.calls[1]?.[0];
    expect(solution?.challenge).toBe(issued.challenge);
    expect(await adapter.verify('registration', solution)).toBe(true);
    expect(onSolving.mock.calls).toStrictEqual([[true], [false]]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/candidate/v1/bot-check/challenge');
    expect(sentBody(0)).toStrictEqual({ action: 'registration' });

    // A second 428: bot_check_failed, and no third call.
    const again = vi
      .fn<(botCheck?: { challenge: string; nonce: string }) => Promise<ApiResult<string>>>()
      .mockResolvedValue(required);
    expect(await withBotCheck('registration', again)).toStrictEqual({
      ok: false,
      kind: 'bot_check_failed',
    });
    expect(again).toHaveBeenCalledTimes(2);
  });

  it('TC-R1-44-35 (client) a failed challenge request or a bad challenge gives bot_check_failed', async () => {
    const call = vi
      .fn<(botCheck?: { challenge: string; nonce: string }) => Promise<ApiResult<string>>>()
      .mockResolvedValue(required);
    fetchMock.mockResolvedValueOnce(answer(500, { error: 'internal_error' }));
    expect(await withBotCheck('login', call)).toStrictEqual({
      ok: false,
      kind: 'bot_check_failed',
    });
    fetchMock.mockResolvedValueOnce(
      answer(200, { challenge: 'x', difficultyBits: 8, expiresInSeconds: 300 }),
    );
    const onSolving = vi.fn<(solving: boolean) => void>();
    expect(await withBotCheck('login', call, onSolving)).toStrictEqual({
      ok: false,
      kind: 'bot_check_failed',
    });
    expect(call).toHaveBeenCalledTimes(2);
    expect(onSolving.mock.calls).toStrictEqual([[true], [false]]);

    // An answer that is not 428 comes back as it is, with 1 call.
    const plain = vi
      .fn<(botCheck?: { challenge: string; nonce: string }) => Promise<ApiResult<string>>>()
      .mockResolvedValue({ ok: false, kind: 'unavailable' });
    expect(await withBotCheck('otp_request', plain)).toStrictEqual({
      ok: false,
      kind: 'unavailable',
    });
    expect(plain).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-44-35 (client) a page that went away stops the solver and sends no second request', async () => {
    const issued = adapter.issue('login');
    fetchMock.mockImplementation(() => Promise.resolve(answer(200, issued)));
    const controller = new AbortController();
    const call = vi
      .fn<(botCheck?: { challenge: string; nonce: string }) => Promise<ApiResult<string>>>()
      .mockImplementation(() => {
        controller.abort();
        return Promise.resolve(required);
      });
    const onSolving = vi.fn<(solving: boolean) => void>();
    expect(await withBotCheck('login', call, onSolving, controller.signal)).toStrictEqual({
      ok: false,
      kind: 'bot_check_failed',
    });
    expect(call).toHaveBeenCalledTimes(1);
    expect(onSolving.mock.calls).toStrictEqual([[true], [false]]);
  });
});
