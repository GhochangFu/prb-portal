// The ZeptoMail email adapter (R1-110, design 18) against a stub server on 127.0.0.1. No test
// calls the real provider. No error of the adapter holds the key, the address, the text or a part
// of the answer.
import { freePort, testPassword } from '@prb/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZEPTOMAIL_TIMEOUT_MS } from '../src/adapters/zeptomail.js';
import {
  PermanentSendError,
  TransientSendError,
  createZeptomailEmailAdapter,
} from '../src/index.js';
import type { EmailMessage } from '../src/index.js';
import {
  GOOD_REQUEST_ID,
  answerWith,
  apiError,
  bodyOf,
  good,
  startZeptomailStub,
} from './support/zeptomail-stub.js';
import type { StubAnswer, ZeptomailStub } from './support/zeptomail-stub.js';

const KEY = testPassword('zeptomail');
const TO = 'known@example.test';
const REFERENCE = '11111111-1111-4111-8111-111111111111';
const MESSAGE = {
  to: TO,
  from: 'no-reply@prb.example.test',
  subject: 'WBPRB: your OTP for registration',
  text: '482913 is your OTP',
  reference: REFERENCE,
};

const stubs: ZeptomailStub[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  for (const stub of stubs.splice(0)) await stub.close();
});

async function startStub(answer?: StubAnswer): Promise<ZeptomailStub> {
  const stub = await startZeptomailStub(answer);
  stubs.push(stub);
  return stub;
}

function adapter(
  baseUrl: string,
  timeoutMs = 2000,
): ReturnType<typeof createZeptomailEmailAdapter> {
  return createZeptomailEmailAdapter({ baseUrl, apiKey: KEY, timeoutMs });
}

// The rejection of a send that must fail.
async function sendError(baseUrl: string, timeoutMs?: number): Promise<Error> {
  let error: unknown;
  try {
    await adapter(baseUrl, timeoutMs).send(MESSAGE);
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(Error);
  return error as Error;
}

// No text of the error holds the key, the address, the text, the answer or the address of the
// server.
function expectNoLeak(error: Error, baseUrl: string, more: string[] = []): void {
  const texts = [error.message, String(error), JSON.stringify(error), error.stack ?? ''];
  const url = new URL(baseUrl);
  const values = [KEY, TO, '482913', MESSAGE.text, 'TM_3004', 'Invalid request'];
  for (const value of [...values, url.hostname, url.port, ...more]) {
    for (const text of texts) expect(text).not.toContain(value);
  }
  expect(error.cause).toBeUndefined();
}

function expectTransient(error: Error): void {
  expect(error).toBeInstanceOf(TransientSendError);
  expect(error.message).toBe('zeptomail_transient');
  expect(error).toMatchObject({ code: 'transient_send_error' });
}

function expectPermanent(
  error: Error,
  message = 'zeptomail_permanent',
  code = 'permanent_send_error',
): void {
  expect(error).toBeInstanceOf(PermanentSendError);
  expect(error.message).toBe(message);
  expect(error).toMatchObject({ code });
}

function expectUnexpected(error: Error): void {
  expectPermanent(error, 'zeptomail_unexpected_answer', 'zeptomail_unexpected_answer');
}

// The body of an accepted message, with the given code.
function goodBody(code = 'EM_104'): string {
  return JSON.stringify({
    data: [{ code, additional_info: [], message: 'OK' }],
    message: 'OK',
    request_id: GOOD_REQUEST_ID,
  });
}

describe('createZeptomailEmailAdapter: the request', () => {
  it('TC-R1-110-09 the adapter sends 1 request with the plain text and no tracking', async () => {
    const stub = await startStub(good());
    const zeptomail = adapter(stub.url);
    expect(zeptomail.provider).toBe('zeptomail');
    expect(await zeptomail.send(MESSAGE)).toEqual({ providerMessageId: 'req-1.A_b' });

    expect(stub.requests).toHaveLength(1);
    const [request] = stub.requests;
    if (request === undefined) throw new Error('no request');
    expect(request.method).toBe('POST');
    expect(request.path).toBe('/v1.1/email');
    expect(request.headers.authorization).toBe(`Zoho-enczapikey ${KEY}`);
    expect(request.headers['content-type']).toBe('application/json');
    expect(bodyOf(request)).toStrictEqual({
      // TC-R1-163-06: the name that the candidate sees as the sender.
      from: {
        address: 'no-reply@prb.example.test',
        name: 'West Bengal Police Recruitment Board',
      },
      to: [{ email_address: { address: TO } }],
      subject: MESSAGE.subject,
      textbody: MESSAGE.text,
      track_clicks: false,
      track_opens: false,
      client_reference: REFERENCE,
    });
  });

  it('TC-R1-110-10 a message without a reference has no client_reference', async () => {
    const stub = await startStub(good());
    const message: EmailMessage = {
      to: MESSAGE.to,
      from: MESSAGE.from,
      subject: MESSAGE.subject,
      text: MESSAGE.text,
    };
    await expect(adapter(stub.url).send(message)).resolves.toEqual({
      providerMessageId: 'req-1.A_b',
    });
    expect(stub.requests).toHaveLength(1);
    for (const request of stub.requests) {
      expect(Object.keys(bodyOf(request))).not.toContain('client_reference');
    }
  });

  it('TC-R1-110-11 Bengali text and special characters go out with no change', async () => {
    const stub = await startStub(good());
    const subject = 'আপনার OTP "নিয়োগ"';
    const text = 'আপনার OTP হল 482913।\n<b>&"\\';
    await adapter(stub.url).send({ ...MESSAGE, subject, text });
    expect(stub.requests).toHaveLength(1);
    for (const request of stub.requests) {
      expect(bodyOf(request).subject).toBe(subject);
      expect(bodyOf(request).textbody).toBe(text);
    }
  });

  it.each([
    ['(a) without', ''],
    ['(b) with', '/'],
  ])('TC-R1-110-12 %s a / at the end of the base address the path is the same', async (_c, end) => {
    const stub = await startStub(good());
    await adapter(`${stub.url}${end}`).send(MESSAGE);
    expect(stub.requests.map((request) => request.path)).toEqual(['/v1.1/email']);
  });
});

describe('createZeptomailEmailAdapter: the errors', () => {
  it.each([429, 500, 503, 599])(
    'TC-R1-110-13 the answer %i is a transient error, with no second try',
    async (status) => {
      const headers: Record<string, string> = status === 429 ? { 'retry-after': '1' } : {};
      const stub = await startStub((request, response, index) =>
        answerWith(status, apiError(request), headers)(request, response, index),
      );
      const error = await sendError(stub.url);
      expectTransient(error);
      expect(stub.requests).toHaveLength(1);
      expectNoLeak(error, stub.url);
    },
  );

  it.each([400, 403, 404, 408, 428, 430, 499])(
    'TC-R1-110-14 the answer %i is a permanent error',
    async (status) => {
      const body =
        '{"data":{"error_code":"TM_3004","message":"482913 known@example.test"},"message":"error"}';
      const stub = await startStub(answerWith(status, body));
      const error = await sendError(stub.url);
      expectPermanent(error);
      expect(stub.requests).toHaveLength(1);
      expectNoLeak(error, stub.url);
    },
  );

  it.each<[string, StubAnswer]>([
    ['(a) data', (request, ...rest) => answerWith(401, apiError(request))(request, ...rest)],
    [
      '(b) error',
      (request, ...rest) => {
        const { data } = JSON.parse(apiError(request)) as { data: unknown };
        return answerWith(401, JSON.stringify({ error: data }))(request, ...rest);
      },
    ],
    ['(c) no body', answerWith(401)],
  ])('TC-R1-110-15 the answer 401 with %s is zeptomail_key_refused', async (_case, answer) => {
    const stub = await startStub(answer);
    const error = await sendError(stub.url);
    expectPermanent(error, 'zeptomail_key_refused', 'zeptomail_key_refused');
    expect(stub.requests).toHaveLength(1);
    expectNoLeak(error, stub.url);
  });

  it.each([301, 302, 307, 308, 304])(
    'TC-R1-110-16 the answer %i is a permanent error, and the key goes to no other server',
    async (status) => {
      const second = await startStub(good());
      const headers: Record<string, string> =
        status === 304 ? {} : { location: `${second.url}/v1.1/email` };
      const first = await startStub(answerWith(status, '', headers));
      const error = await sendError(first.url);
      expectPermanent(error);
      expect(first.requests).toHaveLength(1);
      expect(second.requests).toHaveLength(0);
      expectNoLeak(error, first.url, [new URL(second.url).port]);
    },
  );

  it('TC-R1-110-17 (a) no server is a transient error', async () => {
    const url = `http://127.0.0.1:${String(await freePort())}`;
    const error = await sendError(url);
    expectTransient(error);
    expectNoLeak(error, url);
  });

  it.each<[string, StubAnswer]>([
    [
      '(b) before the headers',
      (_request, response) => {
        response.socket?.destroy();
      },
    ],
    [
      '(c) in the body',
      (_request, response) => {
        const body = goodBody();
        response.writeHead(201, {
          'content-type': 'application/json',
          'content-length': String(Buffer.byteLength(body)),
        });
        response.write(body.slice(0, 10), () => {
          response.socket?.destroy();
        });
      },
    ],
  ])('TC-R1-110-17 %s a closed connection is a transient error', async (_case, answer) => {
    const stub = await startStub(answer);
    const error = await sendError(stub.url);
    expectTransient(error);
    expect(stub.requests).toHaveLength(1);
    expectNoLeak(error, stub.url);
  });

  it.each<[string, StubAnswer]>([
    ['(a) no answer', () => undefined],
    [
      '(b) headers and no body',
      (_request, response) => {
        response.writeHead(201, { 'content-type': 'application/json' });
        response.flushHeaders();
      },
    ],
    [
      '(c) 1 byte each 50 ms',
      (_request, response) => {
        const body = goodBody();
        let next = 0;
        response.writeHead(201, { 'content-type': 'application/json' });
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
  ])('TC-R1-110-18 %s: the time limit is for the full call', async (_case, answer) => {
    const stub = await startStub(answer);
    const start = performance.now();
    const error = await sendError(stub.url, 300);
    const duration = performance.now() - start;
    expectTransient(error);
    expect(duration).toBeGreaterThanOrEqual(290);
    expect(duration).toBeLessThan(2000);
    expect(stub.requests).toHaveLength(1);
    expectNoLeak(error, stub.url);
  });

  it('TC-R1-110-19 the default time limit is 10 s', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const stub = await startStub(good());
    const zeptomail = createZeptomailEmailAdapter({ baseUrl: stub.url, apiKey: KEY });
    expect(ZEPTOMAIL_TIMEOUT_MS).toBe(10_000);
    expect(zeptomail.timeoutMs).toBe(10_000);
    await zeptomail.send(MESSAGE);
    expect(timeout).toHaveBeenCalledWith(10_000);
  });
});

describe('createZeptomailEmailAdapter: the answer', () => {
  it.each<[string, StubAnswer]>([
    ['(a) an empty body', answerWith(201, '')],
    ['(b) {', answerWith(201, '{')],
    ['(c) null', answerWith(201, 'null')],
    ['(d) []', answerWith(201, '[]')],
    ['(e) {}', answerWith(201, '{}')],
    ['(f) data []', answerWith(201, '{"data":[]}')],
    ['(g) data an object', answerWith(201, '{"data":{"code":"EM_104"}}')],
    ['(h) EM_105', answerWith(201, goodBody('EM_105'))],
    ['(i) em_104', answerWith(201, goodBody('em_104'))],
    ['(j) EM_104 second', answerWith(201, '{"data":[{"code":"EM_105"},{"code":"EM_104"}]}')],
    [
      '(k) an API error',
      (request, ...rest) => answerWith(201, apiError(request))(request, ...rest),
    ],
    ['(l) HTML', answerWith(201, '<html><body>482913</body></html>')],
    ['(m) 204', answerWith(204)],
  ])('TC-R1-110-20 a 2xx answer with %s is not a success', async (_case, answer) => {
    const stub = await startStub(answer);
    const error = await sendError(stub.url);
    expectUnexpected(error);
    expect(stub.requests).toHaveLength(1);
    expectNoLeak(error, stub.url);
  });

  it.each([200, 202])('TC-R1-110-21 the answer %i with EM_104 is accepted', async (status) => {
    const stub = await startStub(answerWith(status, goodBody()));
    expect(await adapter(stub.url).send(MESSAGE)).toEqual({ providerMessageId: 'req-1.A_b' });
  });

  it('TC-R1-110-22 (a) an answer of 65,536 bytes is accepted', async () => {
    const stub = await startStub(answerWith(201, goodBody().padEnd(65_536)));
    expect(await adapter(stub.url, 5000).send(MESSAGE)).toEqual({ providerMessageId: 'req-1.A_b' });
  });

  it('TC-R1-110-22 (b) an answer of 65,537 bytes is refused', async () => {
    const stub = await startStub(answerWith(201, goodBody().padEnd(65_537)));
    const error = await sendError(stub.url, 5000);
    expectUnexpected(error);
    expectNoLeak(error, stub.url);
  });

  it('TC-R1-110-22 (c) an answer with no end is refused, and the connection closes', async () => {
    const stub = await startStub((_request, response) => {
      response.writeHead(201, { 'content-type': 'application/json' });
      const timer = setInterval(() => {
        response.write(' '.repeat(1024));
      }, 5);
      response.once('close', () => {
        clearInterval(timer);
      });
    });
    const start = performance.now();
    const error = await sendError(stub.url, 5000);
    expect(performance.now() - start).toBeLessThan(3000);
    expectUnexpected(error);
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
    ['(c) 201 characters', 'a'.repeat(201), 'unknown'],
    ['(d) empty', '', 'unknown'],
    ['(e) missing', undefined, 'unknown'],
    ['(f) a number', 5, 'unknown'],
    ['(g) a space', 'a b', 'unknown'],
    ['(h) a line break', 'x\r\ny', 'unknown'],
    ['(i) markup', '<script>', 'unknown'],
    ['(j) an address', TO, 'unknown'],
    ['(k) a line break at the end', 'req-1\n', 'unknown'],
  ])('TC-R1-110-23 request_id with %s', async (_case, value, expected) => {
    const stub = await startStub(good(value));
    expect(await adapter(stub.url).send(MESSAGE)).toEqual({ providerMessageId: expected });
  });

  it('TC-R1-110-24 the adapter writes no log', async () => {
    const stub = await startStub(good());
    const zeptomail = adapter(stub.url);
    const spies = [
      vi.spyOn(process.stdout, 'write'),
      vi.spyOn(process.stderr, 'write'),
      ...(['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((name) =>
        vi.spyOn(console, name),
      ),
    ];
    const results = [await zeptomail.send(MESSAGE).then(() => 'sent')];
    for (const answer of [answerWith(401), answerWith(500), answerWith(201, '{')]) {
      stub.answer(answer);
      results.push(
        await zeptomail.send(MESSAGE).then(
          () => 'sent',
          () => 'error',
        ),
      );
    }
    const counts = spies.map((spy) => spy.mock.calls.length);
    vi.restoreAllMocks();
    expect(results).toEqual(['sent', 'error', 'error', 'error']);
    expect(counts).toEqual(spies.map(() => 0));
  });
});
