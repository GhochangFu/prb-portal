// The SMS relay adapter (R1-110, design 18) against a stub server on 127.0.0.1. No test calls the
// real relay. No error of the adapter holds the number, the text, the code, the address or a part
// of the answer.
import { freePort } from '@prb/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SMS_RELAY_TIMEOUT_MS, relayNumber } from '../src/adapters/sms-relay.js';
import { PermanentSendError, TransientSendError, createSmsRelayAdapter } from '../src/index.js';
import type { SmsMessage } from '../src/index.js';
import {
  answerWith,
  bodyOf,
  dataOf,
  goodBody,
  relayEcho,
  relayGood,
  startStub,
} from './support/sms-relay-stub.js';
import type { Stub, StubAnswer } from './support/sms-relay-stub.js';

const NUMBER = '9876500001';
const OTP_TEXT =
  'Dear User, Your OTP for mobile verification in West Bengal Police Recruitment Board is 482913 valid upto 23/12/2026 10:15:00. Please do not share it with anyone. WBPRBR';
const MESSAGE: SmsMessage = {
  to: '+919876500001',
  text: OTP_TEXT,
  dltTemplateId: '1207166005457296983',
  header: 'WBPRBR',
  entityId: '',
  unicode: false,
  registered: true,
};
// The text that waits for approval, with its placeholder ID.
const ALERT = {
  text: 'A change of your contact details for West Bengal Police Recruitment Board was completed. If it was not you, contact the WBPRB helpdesk at once. WBPRB',
  dltTemplateId: '1007000000000000015',
};
const RELAY_PATH = '/api/Notification/send-smsserv-php';
const ACCEPTED = { providerMessageId: 'msg-1.A_b' };

const stubs: Stub[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const stub of stubs.splice(0)) await stub.close();
});

async function start(answer: StubAnswer = relayGood()): Promise<Stub> {
  const stub = await startStub(answer);
  stubs.push(stub);
  return stub;
}

function adapter(baseUrl: string, timeoutMs = 2000): ReturnType<typeof createSmsRelayAdapter> {
  return createSmsRelayAdapter({ baseUrl, timeoutMs });
}

// The rejection of a send that must fail.
async function sendError(
  baseUrl: string,
  changes: Partial<SmsMessage> = {},
  timeoutMs?: number,
): Promise<Error> {
  let error: unknown;
  try {
    await adapter(baseUrl, timeoutMs).send({ ...MESSAGE, ...changes });
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(Error);
  return error as Error;
}

function expectNoLeak(error: Error, baseUrl: string, more: string[] = []): void {
  const texts = [error.message, String(error), JSON.stringify(error), error.stack ?? ''];
  const host = baseUrl.slice('http://'.length);
  for (const value of [NUMBER, '482913', OTP_TEXT, 'relay-echo', host, ...more]) {
    for (const text of texts) expect(text).not.toContain(value);
  }
  expect(error.cause).toBeUndefined();
}

function expectTransient(error: Error): void {
  expect(error).toBeInstanceOf(TransientSendError);
  expect(error.message).toBe('sms_relay_transient');
  expect(error).toMatchObject({ code: 'transient_send_error' });
}

function expectPermanent(
  error: Error,
  message = 'sms_relay_permanent',
  code = 'permanent_send_error',
): void {
  expect(error).toBeInstanceOf(PermanentSendError);
  expect(error.message).toBe(message);
  expect(error).toMatchObject({ code });
}

function expectNotAccepted(error: Error): void {
  expectPermanent(error, 'sms_relay_not_accepted', 'sms_relay_not_accepted');
}

// An answer whose body repeats the number and the text of the request.
function echo(status: number, headers: Record<string, string> = {}): StubAnswer {
  return (request, response, index) =>
    answerWith(status, relayEcho(request), headers)(request, response, index);
}

// GOOD with other values.
function goodWith(changes: Record<string, unknown>): string {
  return JSON.stringify({ ...goodBody(), ...changes });
}

describe('createSmsRelayAdapter: the request', () => {
  it.each([
    ['(a) without', ''],
    ['(b) with', '/'],
  ])('TC-R1-110-48 %s a / at the end of the base address: 1 request', async (_case, end) => {
    const stub = await start();
    const relay = adapter(`${stub.url}${end}`);
    expect(relay.provider).toBe('relay');
    expect(await relay.send(MESSAGE)).toEqual(ACCEPTED);

    expect(stub.requests).toHaveLength(1);
    const [request] = stub.requests;
    if (request === undefined) throw new Error('no request');
    expect(request.method).toBe('POST');
    expect(request.path).toBe(RELAY_PATH);
    expect(request.headers['content-type']).toBe('application/json');
    expect(request.headers.authorization).toBeUndefined();
    expect(request.headers.cookie).toBeUndefined();
    expect(bodyOf(request)).toStrictEqual({
      Data: {
        senderId: 'WBPRBR#1207166005457296983#implicit',
        template_id: null,
        message: OTP_TEXT,
        mobileNumbers: '9876500001',
      },
    });
  });

  it.each([
    ['+919876500001', '9876500001'],
    ['+916000000000', '6000000000'],
    ['+919999999999', '9999999999'],
  ])('TC-R1-110-49 relayNumber of %s gives the 10 digits', (to, expected) => {
    expect(relayNumber(to)).toBe(expected);
  });

  it.each(['9876500001', '+9198765'])('TC-R1-110-49 relayNumber refuses %s', (to) => {
    expect(() => relayNumber(to)).toThrow(PermanentSendError);
  });

  it('TC-R1-110-50 Bengali text and special characters go out with no change', async () => {
    const stub = await start();
    const text = 'আপনার OTP "482913"\n<b>&#\\';
    await adapter(stub.url).send({ ...MESSAGE, text, unicode: true });
    expect(stub.requests.map((request) => dataOf(request).message)).toEqual([text]);
  });

  it.each(['WBPRBT', 'wbprbr', 'WBPRB', 'WBPRBR ', ''])(
    'TC-R1-110-51 the header "%s" is refused before a request',
    async (header) => {
      const stub = await start();
      const error = await sendError(stub.url, { header });
      expectPermanent(error, 'sms_template_not_registered', 'sms_template_not_registered');
      expect(stub.requests).toHaveLength(0);
      expectNoLeak(error, stub.url);
    },
  );

  it.each([
    ['(a) not registered', { registered: false, header: 'WBPRBR' }],
    ['(b) another header', { registered: true, header: 'WBPRBT' }],
  ])(
    'TC-R1-110-86 a message that is not registered is refused before a request: %s',
    async (_case, changes) => {
      const stub = await start();
      const error = await sendError(stub.url, { ...ALERT, ...changes });
      expectPermanent(error, 'sms_template_not_registered', 'sms_template_not_registered');
      expect(stub.requests).toHaveLength(0);
      expectNoLeak(error, stub.url, [ALERT.text]);
    },
  );

  it('TC-R1-110-86 (c) the same message with registered true gives 1 request', async () => {
    const stub = await start();
    await adapter(stub.url).send({ ...MESSAGE, ...ALERT, registered: true });
    expect(stub.requests).toHaveLength(1);
  });
});

describe('createSmsRelayAdapter: the errors', () => {
  it.each([429, 500, 503, 599])(
    'TC-R1-110-52 the answer %i is a transient error, with no second try',
    async (status) => {
      const headers: Record<string, string> = status === 429 ? { 'retry-after': '1' } : {};
      const stub = await start(echo(status, headers));
      const error = await sendError(stub.url);
      expectTransient(error);
      expect(stub.requests).toHaveLength(1);
      expectNoLeak(error, stub.url);
    },
  );

  it.each([
    ['(a) an HTML page', '<html><body>403 482913</body></html>'],
    ['(b) no body', ''],
    ['(c) the body of GOOD', JSON.stringify(goodBody())],
  ])('TC-R1-110-53 the answer 403 with %s is sms_relay_ip_refused', async (_case, body) => {
    const stub = await start(answerWith(403, body));
    const error = await sendError(stub.url);
    expectPermanent(error, 'sms_relay_ip_refused', 'sms_relay_ip_refused');
    expectNoLeak(error, stub.url);
  });

  it.each([400, 401, 404, 408, 499])(
    'TC-R1-110-54 the answer %i is a permanent error',
    async (status) => {
      const stub = await start(echo(status));
      const error = await sendError(stub.url);
      expectPermanent(error);
      expect(stub.requests).toHaveLength(1);
      expectNoLeak(error, stub.url);
    },
  );

  it.each([301, 302, 307, 308])(
    'TC-R1-110-54 the answer %i is a permanent error, and no other server gets the message',
    async (status) => {
      const second = await start();
      const first = await start(echo(status, { location: `${second.url}${RELAY_PATH}` }));
      const error = await sendError(first.url);
      expectPermanent(error);
      expect(first.requests).toHaveLength(1);
      expect(second.requests).toHaveLength(0);
      expectNoLeak(error, first.url, [new URL(second.url).port]);
    },
  );

  it('TC-R1-110-55 (a) no server is a transient error', async () => {
    const port = String(await freePort());
    const url = `http://127.0.0.1:${port}`;
    const error = await sendError(url);
    expectTransient(error);
    expectNoLeak(error, url, ['127.0.0.1', port]);
  });

  it('TC-R1-110-55 (b) a connection that closes in the body is a transient error', async () => {
    const stub = await start((_request, response) => {
      const body = JSON.stringify(goodBody());
      response.writeHead(200, {
        'content-type': 'application/json',
        'content-length': String(Buffer.byteLength(body)),
      });
      response.write(body.slice(0, 10), () => {
        response.socket?.destroy();
      });
    });
    const error = await sendError(stub.url);
    expectTransient(error);
    expect(stub.requests).toHaveLength(1);
    expectNoLeak(error, stub.url, ['127.0.0.1', new URL(stub.url).port]);
  });

  it.each<[string, StubAnswer]>([
    ['(c) no answer', () => undefined],
    [
      '(d) headers and no body',
      (_request, response) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.flushHeaders();
      },
    ],
    [
      '(e) 1 byte each 50 ms',
      (_request, response) => {
        const body = JSON.stringify(goodBody());
        let next = 0;
        response.writeHead(200, { 'content-type': 'application/json' });
        const timer = setInterval(() => {
          response.write(body.charAt(next));
          next += 1;
          if (next === body.length) {
            clearInterval(timer);
            response.end();
          }
        }, 50);
        response.once('close', () => {
          clearInterval(timer);
        });
      },
    ],
  ])('TC-R1-110-55 %s: the time limit is for the full call', async (_case, answer) => {
    const stub = await start(answer);
    const begin = performance.now();
    const error = await sendError(stub.url, {}, 300);
    const duration = performance.now() - begin;
    expectTransient(error);
    expect(duration).toBeGreaterThanOrEqual(290);
    expect(duration).toBeLessThan(2000);
    expect(stub.requests).toHaveLength(1);
    expectNoLeak(error, stub.url, ['127.0.0.1', new URL(stub.url).port]);
  });

  it('TC-R1-110-55 the default time limit is 10 s', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const stub = await start();
    const relay = createSmsRelayAdapter({ baseUrl: stub.url });
    expect(SMS_RELAY_TIMEOUT_MS).toBe(10_000);
    expect(relay.timeoutMs).toBe(10_000);
    await relay.send(MESSAGE);
    expect(timeout).toHaveBeenCalledWith(10_000);
  });
});

describe('createSmsRelayAdapter: the answer', () => {
  it.each<[string, StubAnswer]>([
    ['(a) an empty body', answerWith(200, '')],
    ['(b) {', answerWith(200, '{')],
    ['(c) null', answerWith(200, 'null')],
    ['(d) []', answerWith(200, '[]')],
    ['(e) {}', answerWith(200, '{}')],
    ['(f) the text "OK"', answerWith(200, '"OK"')],
    ['(g) GOOD in an array', answerWith(200, JSON.stringify([goodBody()]))],
    ['(h) the status ok', answerWith(200, goodWith({ status: 'ok' }))],
    ['(i) the status OK and a space', answerWith(200, goodWith({ status: 'OK ' }))],
    ['(j) the status FAILED', answerWith(200, goodWith({ status: 'FAILED' }))],
    ['(k) the status true', answerWith(200, goodWith({ status: true }))],
    ['(l) the status in an array', answerWith(200, goodWith({ status: ['OK'] }))],
    [
      '(m) OK only in data',
      answerWith(200, goodWith({ status: undefined, data: [{ id: '1', status: 'OK' }] })),
    ],
    ['(n) HTML', answerWith(200, '<html><body>OK 482913</body></html>')],
    ['(o) 204', answerWith(204)],
  ])('TC-R1-110-56 a 2xx answer with %s is not accepted', async (_case, answer) => {
    const stub = await start(answer);
    const error = await sendError(stub.url);
    expectNotAccepted(error);
    expect(stub.requests).toHaveLength(1);
    expectNoLeak(error, stub.url);
  });

  it('TC-R1-110-57 (a) an answer of 65,536 bytes is accepted', async () => {
    const stub = await start(answerWith(200, JSON.stringify(goodBody()).padEnd(65_536)));
    expect(await adapter(stub.url, 5000).send(MESSAGE)).toEqual(ACCEPTED);
  });

  it('TC-R1-110-57 (b) an answer of 65,537 bytes is not accepted', async () => {
    const stub = await start(answerWith(200, JSON.stringify(goodBody()).padEnd(65_537)));
    const error = await sendError(stub.url, {}, 5000);
    expectNotAccepted(error);
    expectNoLeak(error, stub.url);
  });

  it('TC-R1-110-57 (c) an answer with no end is refused, and the connection closes', async () => {
    const stub = await start((_request, response) => {
      response.writeHead(200, { 'content-type': 'application/json' });
      const timer = setInterval(() => {
        response.write(' '.repeat(1024));
      }, 5);
      response.once('close', () => {
        clearInterval(timer);
      });
    });
    const begin = performance.now();
    const error = await sendError(stub.url, {}, 5000);
    expect(performance.now() - begin).toBeLessThan(3000);
    expectNotAccepted(error);
    expectNoLeak(error, stub.url);
    await vi.waitFor(
      () => {
        expect(stub.closedSockets()).toBeGreaterThanOrEqual(1);
      },
      { timeout: 2000 },
    );
  });

  it.each<[string, unknown, string]>([
    ['(a) 1 character', 'r', 'r'],
    ['(b) 200 characters', 'a'.repeat(200), 'a'.repeat(200)],
    ['(c) the number 0', 0, '0'],
    ['(d) the largest safe number', 9007199254740991, '9007199254740991'],
    ['(e) 201 characters', 'a'.repeat(201), 'unknown'],
    ['(f) empty', '', 'unknown'],
    ['(g) missing', undefined, 'unknown'],
    ['(h) null', null, 'unknown'],
    ['(i) a negative number', -1, 'unknown'],
    ['(j) a fraction', 1.5, 'unknown'],
    ['(k) a number that is not safe', 9007199254740992, 'unknown'],
    ['(l) a space', 'a b', 'unknown'],
    ['(m) a line break at the end', 'm-1\n', 'unknown'],
    ['(n) markup', '<script>', 'unknown'],
    ['(o) a mobile number', '+919876500001', 'unknown'],
  ])('TC-R1-110-58 msgid with %s', async (_case, value, expected) => {
    const stub = await start(relayGood(value));
    expect(await adapter(stub.url).send(MESSAGE)).toEqual({ providerMessageId: expected });
  });

  it.each<[string, StubAnswer]>([
    ['(a) 201', answerWith(201, JSON.stringify(goodBody()))],
    // Another case of the letters.
    ['(b) data[0].status Success', answerWith(200, goodWith({ data: [{ status: 'Success' }] }))],
    ['(c) no data and no message', answerWith(200, '{"status":"OK","msgid":"msg-1.A_b"}')],
    // With no state of the number, the top status OK is sufficient. null is "no state".
    ['(d) data null', answerWith(200, goodWith({ data: null }))],
    ['(e) data []', answerWith(200, goodWith({ data: [] }))],
    ['(f) data that is not an array', answerWith(200, goodWith({ data: 'x' }))],
    ['(g) data[0] null', answerWith(200, goodWith({ data: [null] }))],
    ['(h) no data[0].status', answerWith(200, goodWith({ data: [{ id: '1', mobile: NUMBER }] }))],
    ['(i) data[0].status null', answerWith(200, goodWith({ data: [{ status: null }] }))],
  ])('TC-R1-110-59 the answer with %s is accepted', async (_case, answer) => {
    const stub = await start(answer);
    expect(await adapter(stub.url).send(MESSAGE)).toEqual(ACCEPTED);
  });

  it.each<[string, unknown]>([
    ['(a) FAILED', 'FAILED'],
    ['(b) an empty text', ''],
    ['(c) success and a space', 'success '],
    ['(d) false', false],
    ['(e) the number and the text of the message', `relay-echo ${NUMBER} ${OTP_TEXT}`],
  ])('TC-R1-110-76 the state of the number with %s is a failure', async (_case, status) => {
    const stub = await start(
      answerWith(200, goodWith({ data: [{ id: '100001', mobile: `+91${NUMBER}`, status }] })),
    );
    const error = await sendError(stub.url);
    expectPermanent(error, 'sms_relay_number_failed', 'sms_relay_number_failed');
    expect(stub.requests).toHaveLength(1);
    expectNoLeak(error, stub.url, ['100001']);
  });

  it('TC-R1-110-75 the sample answer of the company team is accepted', async () => {
    // The shape is that of the sample of 2026-12-23. The number and the IDs are invented.
    const stub = await start(
      answerWith(
        200,
        `{"data":[{"id":"100001","mobile":"+91${NUMBER}","status":"success"}],"status":"OK","msgid":"100001_0_aB1CdEfGh2Ij3KlMnOpQ4","message":"Success","retText":"SUCCESS"}`,
      ),
    );
    expect(await adapter(stub.url).send(MESSAGE)).toEqual({
      providerMessageId: '100001_0_aB1CdEfGh2Ij3KlMnOpQ4',
    });
  });

  it('TC-R1-110-60 the adapter writes no log', async () => {
    const stub = await start();
    const relay = adapter(stub.url);
    const spies = [
      vi.spyOn(process.stdout, 'write'),
      vi.spyOn(process.stderr, 'write'),
      ...(['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((name) =>
        vi.spyOn(console, name),
      ),
    ];
    const result = (message: SmsMessage): Promise<string> =>
      relay.send(message).then(
        () => 'sent',
        () => 'error',
      );
    const results = [await result(MESSAGE)];
    for (const answer of [
      answerWith(403),
      answerWith(500),
      answerWith(200, '{'),
      answerWith(200, goodWith({ data: [{ mobile: NUMBER, status: 'FAILED' }] })),
    ]) {
      stub.answer(answer);
      results.push(await result(MESSAGE));
    }
    results.push(await result({ ...MESSAGE, header: 'WBPRBT' }));
    const counts = spies.map((spy) => spy.mock.calls.length);
    vi.restoreAllMocks();
    expect(results).toEqual(['sent', 'error', 'error', 'error', 'error', 'error']);
    expect(counts).toEqual(spies.map(() => 0));
  });

  it.each<[string, unknown]>([
    ['(a) the 10 digits', NUMBER],
    ['(b) 91 and the 10 digits', `91${NUMBER}`],
    ['(c) the 10 digits as a JSON number', Number(NUMBER)],
    ['(d) the 10 digits in an ID', `id-${NUMBER}-1`],
  ])('TC-R1-110-74 msgid with %s gives unknown', async (_case, value) => {
    const stub = await start(relayGood(value));
    expect(await adapter(stub.url).send(MESSAGE)).toEqual({ providerMessageId: 'unknown' });
  });
});
