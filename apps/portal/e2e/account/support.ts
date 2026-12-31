// The world of the account tests (R1-44): the values of the conventions of the test-case file, the
// OTP code of a message of W, and the helpers on Redis, the logs and the database of the services
// of e2e/profile/services.ts. The helpers change only Redis keys; reset() of the profile world
// makes the state E before each test.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { request as newRequest, type Page, type Request } from '@playwright/test';
import { registrationNumber } from '@prb/accounts';
import pg from 'pg';
import { test as base } from '../profile/fixtures';
import { readState } from '../profile/state';
import { ORIGIN, type AccountInput, type Connections, type World } from '../profile/world';
import { PORTAL_LOG } from '../portal-server';
import { windowWaitMs } from './bot-check-window';

export { expect } from '@playwright/test';

// The persons of the test-case file. The passwords are fixed synthetic values of that file.
export const N1: AccountInput = {
  name: 'Riya Das',
  dateOfBirth: '2004-05-20',
  mobile: '9876500011',
  email: 'riya.das@example.test',
  password: 'Kantha-Stitch-2027',
};
export const N2: AccountInput = {
  name: 'রিয়া দাস',
  dateOfBirth: '2004-05-20',
  mobile: '9876500012',
  email: 'riya.bn@example.test',
  password: 'নীল-আকাশ-২০২৭-ঘর',
};
export const NEWPW = 'Monsoon-Window-88';

// The number of the first account that a test registers through the API: the API has the real clock,
// so the number has the IST year of today. An account of seedAccount has the year of T0.
export function firstNumberToday(): string {
  return registrationNumber(new Date(), 1);
}

// The 6 digits of an OTP code in a message.
const CODE_PATTERN = /\b([0-9]{6})\b/;
const MESSAGE_LIMIT_MS = 15_000;
const MESSAGE_STEP_MS = 100;
const OTP_REQUEST = '/candidate/v1/otp/request';
const SESSION = '/candidate/v1/session';
const REG_START = '/candidate/v1/registration/start';
// The free requests of a device for each action (BOT_CHECK_DEVICE_FREE of services.ts).
const DEVICE_FREE = 5;
// The time that the window of the bot check must have left before the first counted request.
// It is the time limit of a test (30 s, the default of Playwright), so it covers each step.
const WINDOW_MARGIN_MS = 30_000;
// The key of 1 session in Redis (session.store.ts of apps/api).
const SESSION_KEY = /^sess:[0-9a-f]+$/;

// A GET of a font file of @prb/ui (/fonts/<name>.woff2 on the origin of the page), with no query.
export function isFontFile(req: Request): boolean {
  const url = new URL(req.url());
  return (
    req.method() === 'GET' &&
    req.resourceType() === 'font' &&
    url.origin === ORIGIN &&
    url.pathname.startsWith('/fonts/') &&
    url.pathname.endsWith('.woff2') &&
    url.search === ''
  );
}

/** WRONG(c): c with its last digit changed by 1, modulo 10. */
export function wrongCode(code: string): string {
  const last = Number(code.slice(-1));
  return `${code.slice(0, -1)}${String((last + 1) % 10)}`;
}

/**
 * CODE(to): the code of the last OTP message of W to `to` (`+91<mobile>` or the email address),
 * after the first `after` messages. Waits 15 s at most for the message.
 */
export async function codeFor(world: World, to: string, after = 0): Promise<string> {
  const end = Date.now() + MESSAGE_LIMIT_MS;
  for (;;) {
    const found = (await world.messages())
      .slice(after)
      .filter((item) => item.to === to && CODE_PATTERN.test(item.text))
      .at(-1);
    const code = found === undefined ? undefined : CODE_PATTERN.exec(found.text)?.[1];
    if (code !== undefined) return code;
    if (Date.now() > end) throw new Error('no OTP message for the recipient');
    await new Promise((resolve) => setTimeout(resolve, MESSAGE_STEP_MS));
  }
}

export interface AccountWorld {
  clearOtpCooldowns(): Promise<void>; // del otp:cooldown:*
  expireRegistrationDrafts(): Promise<void>; // del reg:draft:*
  expireVerificationTokens(): Promise<void>; // del otp:token:*
  endSessions(): Promise<void>; // del sess:*
  // Moves createdAt and lastSeenAt of each session back by ms: for the server, ms more passed
  // (the page clock of page.clock runs ahead of the clock of the services).
  ageSessions(ms: number): Promise<void>;
  // 5 accepted OTP requests of the purpose registration for the recipient, from a request context
  // of its own (another device); the cooldown key is removed after each request.
  fillOtpSends(channel: 'sms' | 'email', recipient: string): Promise<void>;
  // Waits for the next window of the bot check when the present one ends soon. A test that uses up
  // the free requests with its own steps calls it before the first request.
  waitForBotCheckWindow(): Promise<void>;
  // 5 requests of the action with the cookies of the page (its device cookie): login = 5 log-ins
  // with 5 mobile numbers that have no account; registration = 5 starts with a token that is not
  // valid; otp_request = 5 OTP requests to 5 new mobile numbers. It calls
  // waitForBotCheckWindow first, so that the next request of the page gets 428.
  useUpBotCheck(
    page: Pick<Page, 'request'>,
    action: 'login' | 'registration' | 'otp_request',
  ): Promise<void>;
  // api.log + otp.log + worker.log of the state directory + PORTAL_LOG.
  logs(): Promise<string>;
  auditActions(action: string): Promise<Record<string, unknown>[]>; // ordered by id
  // Locks the table candidate_account against writes (LOCK TABLE ... IN EXCLUSIVE MODE) until the
  // returned function ends the transaction: a new account of C waits for it.
  holdAccountWrites(): Promise<() => Promise<void>>;
  accountRows(): Promise<Record<string, unknown>[]>; // ordered by the registration number
}

// A value of the state file of the services.
function stateValue(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') {
    throw new Error(`${name} is not set: the setup project of the profile tests did not run`);
  }
  return value;
}

function ignore(): void {
  // The errors of a closed connection.
}

type Row = Record<string, unknown>;

// A superuser client of prb_central for the time of fn.
async function asAdmin<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: stateValue('PRB_E2E_ADMIN_URL') });
  client.on('error', ignore);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

// The status of an answer, or an error that names the step.
function expectStatus(step: string, status: number, expected: number): void {
  if (status !== expected) {
    throw new Error(`${step}: status ${String(status)}, expected ${String(expected)}`);
  }
}

// A mobile number of the range 98765009nn, which no test person has.
function spareMobile(index: number): string {
  return `98765009${String(index).padStart(2, '0')}`;
}

// Waits for the next window of the bot check when the present one ends in less than
// WINDOW_MARGIN_MS. The time limit of the test becomes longer by the wait only.
async function waitForBotCheckWindow(): Promise<void> {
  const windowSeconds = Number(stateValue('PRB_E2E_BOT_CHECK_WINDOW_SECONDS'));
  const waitMs = (): number => windowWaitMs(Date.now(), windowSeconds, WINDOW_MARGIN_MS);
  const info = base.info();
  // A timer can end a little early: the loop reads the clock again.
  for (let left = waitMs(); left > 0; left = waitMs()) {
    // 0 is no limit.
    if (info.timeout > 0) info.setTimeout(info.timeout + left);
    await new Promise((resolve) => setTimeout(resolve, left));
  }
}

export function accountWorld(connections: Connections): AccountWorld {
  const { redis } = connections;

  async function deleteKeys(pattern: string): Promise<void> {
    const keys = await redis.keys(pattern);
    if (keys.length > 0) await redis.del(...keys);
  }

  return {
    clearOtpCooldowns: () => deleteKeys('otp:cooldown:*'),
    expireRegistrationDrafts: () => deleteKeys('reg:draft:*'),
    expireVerificationTokens: () => deleteKeys('otp:token:*'),
    endSessions: () => deleteKeys('sess:*'),

    async ageSessions(ms) {
      // Only the session hashes (sess:<hex>), not the sets and the generations of the accounts.
      const keys = (await redis.keys('sess:*')).filter((key) => SESSION_KEY.test(key));
      for (const key of keys) {
        const [createdAt, lastSeenAt] = await redis.hmget(key, 'createdAt', 'lastSeenAt');
        if (createdAt === null || lastSeenAt === null) continue;
        await redis.hset(key, {
          createdAt: String(Number(createdAt) - ms),
          lastSeenAt: String(Number(lastSeenAt) - ms),
        });
      }
    },

    async fillOtpSends(channel, recipient) {
      const context = await newRequest.newContext({ baseURL: ORIGIN });
      try {
        for (let index = 0; index < DEVICE_FREE; index += 1) {
          const answer = await context.post(OTP_REQUEST, {
            headers: { origin: ORIGIN },
            data: { purpose: 'registration', channel, recipient },
          });
          expectStatus('fillOtpSends', answer.status(), 202);
          await deleteKeys('otp:cooldown:*');
        }
      } finally {
        await context.dispose();
      }
    },

    waitForBotCheckWindow,

    async useUpBotCheck(page, action) {
      await waitForBotCheckWindow();
      for (let index = 0; index < DEVICE_FREE; index += 1) {
        const mobile = spareMobile(index + 1);
        if (action === 'login') {
          const answer = await page.request.post(SESSION, {
            headers: { origin: ORIGIN },
            data: { login: mobile, password: NEWPW },
          });
          expectStatus('useUpBotCheck login', answer.status(), 401);
        } else if (action === 'registration') {
          const answer = await page.request.post(REG_START, {
            headers: { origin: ORIGIN },
            data: {
              name: N1.name,
              dateOfBirth: N1.dateOfBirth,
              mobile,
              verificationToken: 'not-a-token',
            },
          });
          expectStatus('useUpBotCheck registration', answer.status(), 422);
        } else {
          const answer = await page.request.post(OTP_REQUEST, {
            headers: { origin: ORIGIN },
            data: { purpose: 'registration', channel: 'sms', recipient: mobile },
          });
          expectStatus('useUpBotCheck otp_request', answer.status(), 202);
        }
      }
    },

    async logs() {
      const dir = readState()?.dir;
      if (dir === undefined) throw new Error('the setup project of the profile tests did not run');
      const files = [
        ...['api.log', 'otp.log', 'worker.log'].map((name) => join(dir, name)),
        PORTAL_LOG,
      ];
      const texts = await Promise.all(files.map((file) => readFile(file, 'utf8').catch(() => '')));
      return texts.join('\n');
    },

    auditActions: (action) =>
      asAdmin(
        async (c) =>
          (await c.query<Row>('select * from audit_event where action = $1 order by id', [action]))
            .rows,
      ),
    async holdAccountWrites() {
      const client = new pg.Client({ connectionString: stateValue('PRB_E2E_ADMIN_URL') });
      client.on('error', ignore);
      await client.connect();
      await client.query('begin');
      await client.query('lock table candidate_account in exclusive mode');
      return async () => {
        try {
          await client.query('commit');
        } finally {
          await client.end();
        }
      };
    },
    accountRows: () =>
      asAdmin(
        async (c) =>
          (await c.query<Row>('select * from candidate_account order by registration_no')).rows,
      ),
  };
}

/** The fixtures of e2e/profile/fixtures.ts and `accounts`. */
export const test = base.extend<{ accounts: AccountWorld }>({
  accounts: async ({ connections }, use) => {
    await use(accountWorld(connections));
  },
});
