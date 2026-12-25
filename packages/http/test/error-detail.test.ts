// An error of PostgreSQL that no service handles has row values in its fields, for example
// detail "Key (mobile)=(...) already exists." (R1-35, design §16: no personal data in a log line).
// The error filter and the logger write the code and the message, and no row value. Each value of
// this file is invented.
import 'reflect-metadata';
import { Writable } from 'node:stream';
import type { ArgumentsHost } from '@nestjs/common';
import type { Logger } from 'pino';
import { describe, expect, it } from 'vitest';
import { SafeErrorFilter, createLogger } from '../src/index.js';

const MESSAGE = 'duplicate key value violates unique constraint "candidate_account_mobile_key"';
const CODE = '23505';

// 1 invented value for each field that can hold a part of a row or of a query.
const VALUES = {
  detail: '9876500001',
  where: 'rina.sample@example.test',
  hint: 'RINA SAMPLE',
  internalQuery: '2001-02-03',
};

// An error with the fields of a DatabaseError of pg.
function pgError(): Error {
  return Object.assign(new Error(MESSAGE), {
    code: CODE,
    severity: 'ERROR',
    detail: `Key (mobile)=(${VALUES.detail}) already exists.`,
    where: `COPY candidate_account, line 1, column email: "${VALUES.where}"`,
    hint: `See the row of ${VALUES.hint}.`,
    internalQuery: `select 1 from candidate_account where date_of_birth = '${VALUES.internalQuery}'`,
    schema: 'public',
    table: 'candidate_account',
    constraint: 'candidate_account_mobile_key',
  });
}

class LogCapture extends Writable {
  text = '';

  override _write(chunk: Buffer, _encoding: string, done: () => void): void {
    this.text += chunk.toString('utf8');
    done();
  }
}

function capture(): { logger: Logger; logs: LogCapture } {
  const logs = new LogCapture();
  return { logger: createLogger({ logLevel: 'info', base: { group: 'candidate' } }, logs), logs };
}

// The answer of the filter to the error.
function answerOf(logger: Logger, error: unknown): { status?: number; body?: unknown } {
  const sent: { status?: number; body?: unknown } = {};
  const res = {
    status(code: number) {
      sent.status = code;
      return res;
    },
    json(body: unknown) {
      sent.body = body;
      return res;
    },
  };
  const http = { getRequest: () => ({ id: 'req-1' }), getResponse: () => res };
  new SafeErrorFilter(logger).catch(error, {
    switchToHttp: () => http,
  } as unknown as ArgumentsHost);
  return sent;
}

// Exactly 1 log line, with the texts and with no row value.
function expectSafeLine(logs: LogCapture, texts: string[]): void {
  expect(logs.text.trimEnd().split('\n')).toHaveLength(1);
  // The quotes of the message are escaped in JSON.
  for (const text of texts) expect(logs.text).toContain(JSON.stringify(text).slice(1, -1));
  const shown = Object.entries(VALUES).filter(([, value]) => logs.text.includes(value));
  expect(shown.map(([field]) => field)).toEqual([]);
}

// Each form in which the error can reach the filter and the logger, and the texts of its
// line. The logger writes only the message and the stack of a cause, so its code is not in the line.
const FORMS: { form: string; make: () => Error; texts: string[] }[] = [
  { form: 'the error', make: pgError, texts: [MESSAGE, CODE] },
  {
    form: 'the cause of another error',
    make: () => new Error('the save failed', { cause: pgError() }),
    texts: ['the save failed', MESSAGE],
  },
  {
    form: 'an error of an AggregateError',
    make: () => new AggregateError([new Error('first'), pgError()], 'all tries failed'),
    texts: ['all tries failed', 'first', MESSAGE, CODE],
  },
  {
    form: 'a field of another error',
    make: () => Object.assign(new Error('the save failed'), { original: pgError() }),
    texts: ['the save failed', MESSAGE, CODE],
  },
];

describe('the row values of a database error', () => {
  it.each(FORMS)('TC-R1-35-18 (filter) $form: 500 and no row value in the line', (item) => {
    const { logger, logs } = capture();
    expect(answerOf(logger, item.make())).toEqual({
      status: 500,
      body: { error: 'internal_error', requestId: 'req-1' },
    });
    expectSafeLine(logs, [...item.texts, 'unhandled error', 'req-1']);
  });

  it.each(FORMS)('TC-R1-35-18 (logger) $form: no row value in the line', (item) => {
    const { logger, logs } = capture();
    logger.error({ err: item.make() }, 'job failed');
    expectSafeLine(logs, [...item.texts, 'job failed']);
  });

  // A data error (class 22) has the bad value in its message, so also in its stack.
  it.each([
    { form: 'the error', wrap: (error: Error) => error },
    { form: 'the cause', wrap: (error: Error) => new Error('save failed', { cause: error }) },
    { form: 'in an AggregateError', wrap: (error: Error) => new AggregateError([error], 'tries') },
    {
      form: 'a field',
      wrap: (error: Error) => Object.assign(new Error('save failed'), { original: error }),
    },
  ])('TC-R1-35-18 (data error) $form: the line has no message with a value', ({ wrap }) => {
    const value = '1c9f-not-a-uuid-9876500001';
    const make = (): Error =>
      Object.assign(new Error(`invalid input syntax for type uuid: "${value}"`), { code: '22P02' });
    const { logger, logs } = capture();
    logger.error({ err: wrap(make()) }, 'job failed');
    logger.error(wrap(make()));
    logger.error({ err: wrap(make()) });
    expect(logs.text.trimEnd().split('\n')).toHaveLength(3);
    expect(logs.text).toContain('job failed');
    expect(logs.text).toContain('[Redacted]');
    expect(logs.text).toContain('error-detail.test.ts');
    expect(logs.text).not.toContain(value);
  });

  it('TC-R1-35-18 (logger, error alone) the error as the only argument', () => {
    const { logger, logs } = capture();
    logger.error(pgError());
    expectSafeLine(logs, [MESSAGE, CODE]);
  });
});
