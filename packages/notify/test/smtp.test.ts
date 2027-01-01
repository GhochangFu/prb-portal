// The SMTP email adapter (design 18) against a real Mailpit server, and the factory of the
// adapters of the settings. No error of the adapter holds an answer text, a URL, a host, a port or
// a password.
import { once } from 'node:events';
import { createServer } from 'node:net';
import type { AddressInfo, Server, Socket } from 'node:net';
import { notifyTestEnv, startMailpit, testPassword } from '@prb/testing';
import type { StartedMailpit } from '@prb/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  PermanentSendError,
  TransientSendError,
  createAdapters,
  createSmtpEmailAdapter,
  loadNotifyConfig,
} from '../src/index.js';
import { mailpitMessages, mailpitRaw } from './support/mailpit-api.js';

const SUBJECT = 'পশ্চিমবঙ্গ পুলিশ নিয়োগ পর্ষদ: আপনার OTP';
const TEXT = 'আপনার OTP হল 482913।';
const MESSAGE = {
  to: 'known@example.test',
  from: 'no-reply@prb.example.test',
  subject: SUBJECT,
  text: TEXT,
};

let mailpit: StartedMailpit;
const closers: (() => unknown)[] = [];

beforeAll(async () => {
  mailpit = await startMailpit();
});

afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

afterAll(async () => {
  await mailpit.stop();
});

function adapter(url: string, requireTls = false): ReturnType<typeof createSmtpEmailAdapter> {
  const smtp = createSmtpEmailAdapter({ url, requireTls });
  closers.push(() => {
    smtp.close();
  });
  return smtp;
}

// The rejection of a send that must fail.
async function sendError(url: string, requireTls = false): Promise<Error> {
  let error: unknown;
  try {
    await adapter(url, requireTls).send(MESSAGE);
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(Error);
  return error as Error;
}

// No text of the error holds one of the values.
function expectNoDetail(error: Error, values: string[]): void {
  const texts = [error.message, String(error), JSON.stringify(error), error.stack ?? ''];
  for (const value of values) {
    for (const text of texts) expect(text).not.toContain(value);
  }
  expect(error.cause).toBeUndefined();
}

// A small SMTP server that answers MAIL FROM with the given answer. It sends no message.
async function refusingServer(answer: string): Promise<string> {
  const sockets: Socket[] = [];
  const server: Server = createServer((socket) => {
    sockets.push(socket);
    socket.write('220 test ESMTP\r\n');
    let buffer = '';
    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      let end = buffer.indexOf('\r\n');
      while (end !== -1) {
        const line = buffer.slice(0, end).toUpperCase();
        buffer = buffer.slice(end + 2);
        if (line.startsWith('EHLO') || line.startsWith('HELO')) socket.write('250 test\r\n');
        else if (line.startsWith('MAIL FROM')) socket.write(`${answer}\r\n`);
        else if (line.startsWith('QUIT')) socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
        end = buffer.indexOf('\r\n');
      }
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  closers.push(async () => {
    for (const socket of sockets) socket.destroy();
    server.close();
    await once(server, 'close');
  });
  const { port } = server.address() as AddressInfo;
  return `smtp://127.0.0.1:${String(port)}`;
}

describe('createSmtpEmailAdapter', () => {
  it('TC-R1-05-53 (adapter) the SMTP adapter sends Bengali text through Mailpit', async () => {
    const smtp = adapter(mailpit.smtpUrl);
    expect(smtp.provider).toBe('smtp');
    const result = await smtp.send(MESSAGE);
    expect(typeof result.providerMessageId).toBe('string');
    expect(result.providerMessageId).not.toBe('');

    const messages = await mailpitMessages(mailpit.apiUrl);
    expect(messages).toHaveLength(1);
    const message = messages[0];
    expect(message?.Subject).toBe(SUBJECT);
    expect(message?.Text.trim()).toBe(TEXT);
    expect(message?.To.map((to) => to.Address)).toEqual(['known@example.test']);
    expect(message?.From.Address).toBe('no-reply@prb.example.test');
    // TC-R1-163-07: the name that the candidate sees as the sender.
    expect(message?.From.Name).toBe('West Bengal Police Recruitment Board');
  });

  it('TC-R1-05-54 (adapter) a stopped mail server gives a transient error with no detail', async () => {
    const url = new URL(mailpit.smtpUrl);
    await mailpit.stopServer();
    try {
      const error = await sendError(mailpit.smtpUrl);
      expect(error).toBeInstanceOf(TransientSendError);
      expect(error.message).toBe('smtp_transient');
      expectNoDetail(error, [url.host, url.port]);

      // The password of a URL with a user is in no text of the error.
      const password = testPassword('smtp');
      const withLogin = `smtp://user:${password}@${url.host}`;
      const loginError = await sendError(withLogin);
      expect(loginError).toBeInstanceOf(TransientSendError);
      expect(loginError.message).toBe('smtp_transient');
      expectNoDetail(loginError, [password, url.host, url.port]);
    } finally {
      await mailpit.startServer();
    }

    const result = await adapter(mailpit.smtpUrl).send(MESSAGE);
    expect(result.providerMessageId).not.toBe('');
  });

  it.each([
    ['451 4.3.0 try later: provider said 482913', TransientSendError, 'smtp_transient'],
    ['550 5.1.1 refused: provider said 482913', PermanentSendError, 'smtp_permanent'],
  ] as const)(
    'TC-R1-05-54 (adapter answers) the answer %s gives the right error with no answer text',
    async (answer, errorClass, message) => {
      const url = await refusingServer(answer);
      const error = await sendError(url);
      expect(error).toBeInstanceOf(errorClass);
      expect(error.message).toBe(message);
      expectNoDetail(error, ['provider said', '482913', new URL(url).port]);
    },
  );

  // Owner decision O15 (lead change L11): Mailpit has no TLS. With requireTls the adapter does
  // not send in clear text, and the error is permanent: a retry does not change the server.
  it('TC-R1-05-72 (adapter) a server without TLS gives the permanent error smtp_tls_required', async () => {
    const before = (await mailpitMessages(mailpit.apiUrl)).length;
    const error = await sendError(mailpit.smtpUrl, true);
    expect(error).toBeInstanceOf(PermanentSendError);
    expect(error).toMatchObject({ code: 'smtp_tls_required' });
    expect(error.message).toBe('smtp_tls_required');
    const url = new URL(mailpit.smtpUrl);
    expectNoDetail(error, [mailpit.smtpUrl, url.host, url.port, '482913']);
    expect(await mailpitMessages(mailpit.apiUrl)).toHaveLength(before);
  });

  it('TC-R1-110-26 the SMTP adapter does not send the reference', async () => {
    const reference = '11111111-1111-4111-8111-111111111111';
    const before = (await mailpitMessages(mailpit.apiUrl)).map((message) => message.ID);
    await adapter(mailpit.smtpUrl).send({ ...MESSAGE, reference });

    const after = await mailpitMessages(mailpit.apiUrl);
    expect(after).toHaveLength(before.length + 1);
    const [message] = after.filter(({ ID }) => !before.includes(ID));
    if (message === undefined) throw new Error('no new message');
    expect(message.Subject).toBe(SUBJECT);
    expect(message.Text.trim()).toBe(TEXT);
    expect(await mailpitRaw(mailpit.apiUrl, message.ID)).not.toContain(reference);
  });
});

describe('createAdapters', () => {
  it('TC-R1-05-04 (factory) createAdapters gives the adapters of the settings', () => {
    const fake = createAdapters(loadNotifyConfig({ NODE_ENV: 'test', ...notifyTestEnv() }));
    closers.push(() => {
      fake.close();
    });
    expect(fake.sms.provider).toBe('fake');
    expect(fake.email.provider).toBe('memory');

    const smtp = createAdapters(
      loadNotifyConfig({
        NODE_ENV: 'test',
        ...notifyTestEnv(),
        EMAIL_ADAPTER: 'smtp',
        SMTP_URL: 'smtp://127.0.0.1:1025',
      }),
    );
    closers.push(() => {
      smtp.close();
    });
    expect(smtp.sms.provider).toBe('fake');
    expect(smtp.email.provider).toBe('smtp');
  });
});
