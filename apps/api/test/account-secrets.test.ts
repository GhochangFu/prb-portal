// No secret and no full personal value in an output (R1-06, design 16 "The server never sends an
// OTP back", design 17.1, legacy problems 5, 6 and 7): the 2 full API flows and 1 wrong step for
// each route, with the logs of O, C and W, all answers, the audit rows, the rows of
// notification_log, the Redis dump and the test snapshot files.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT,
  CHALLENGE,
  OTP_REQUEST,
  OTP_VERIFY,
  P1,
  P2,
  P3,
  P4,
  SESSION,
  SESSION_EXTEND,
  expectNoSecret,
  useAccountWorld,
  type ApiApp,
  type LogLine,
} from './account-world.js';
import {
  B1,
  B1_DOB,
  B1_EMAIL,
  B1_MOBILE,
  CODE_PATTERN,
  CONTACT_CHANGE,
  CONTACT_OTP,
  CONTACT_VERIFY,
  COOLDOWN_SECONDS,
  NEW_MOBILE,
  PASSWORD,
  REG_COMPLETE,
  REG_EMAIL,
  REG_START,
  RESET_COMPLETE,
  RESET_OTP,
  RESET_VERIFY,
  newSeen,
  recorded,
  registrationFlow,
  resetAndChangeFlow,
  sendOf,
  solutionOf,
  type Answer,
  type FlowContext,
} from './account-flows.js';

const world = useAccountWorld();

// The full personal values of the test account: never in a log line (only the masked forms).
const PERSONAL = [B1_MOBILE, NEW_MOBILE, B1_EMAIL, 'অনন্যা', 'ANANYA', B1_DOB];
const TEST_ROOTS = ['../test', '../../otp/test'].map((path) =>
  fileURLToPath(new URL(path, import.meta.url)),
);

// The files under each folder __snapshots__ of the folder.
function snapshotFiles(root: string): string[] {
  const files: string[] = [];
  const walk = (dir: string, inSnapshots: boolean): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path, inSnapshots || entry.name === '__snapshots__');
      else if (inSnapshots) files.push(path);
    }
  };
  walk(root, false);
  return files;
}

// The text has no OTP code of the test as a value of its own. A code can be a part of a longer
// run of digits or letters by chance (a time in ms, a hash): such a part is not a code.
function expectNoCode(text: string, codes: readonly string[], label: string): void {
  codes.forEach((code, index) => {
    expect(standsAlone(text, code), `${label}: code ${String(index)} is in the text`).toBe(false);
  });
}

const WORD_CHARACTER = /^[0-9A-Za-z]$/;

// True when the code is in the text with no digit or letter just before it and just after it. A
// string scan, no RegExp made from the code.
function standsAlone(text: string, code: string): boolean {
  for (let at = text.indexOf(code); at !== -1; at = text.indexOf(code, at + 1)) {
    const before = at === 0 ? '' : text.charAt(at - 1);
    const after = text.charAt(at + code.length);
    if (!WORD_CHARACTER.test(before) && !WORD_CHARACTER.test(after)) return true;
  }
  return false;
}

// A 6-digit code that was not sent in the test.
function wrongCode(codes: readonly string[]): string {
  for (let n = 0; ; n += 1) {
    const code = String(n).padStart(6, '0');
    if (!codes.includes(code)) return code;
  }
}

describe('no secret in an output', () => {
  it('TC-R1-06-87 TC-R1-113-24 no secret and no full personal value in a log, an answer, an audit row or Redis; a sent code is only in the text of its notification_log row', async () => {
    const w = world();
    const seen = newSeen();
    let clock = 0;
    const pause = (seconds: number): Promise<void> => {
      clock += seconds;
      w.at(clock);
      return Promise.resolve();
    };
    await w.startW();

    // TC-R1-06-88 with the settings S1.
    const o1 = await w.o();
    const c1 = await w.c();
    const first: FlowContext = {
      w,
      c: recorded(sendOf(c1), seen),
      o: recorded(sendOf(o1), seen),
      pause,
    };
    const { registrationNumber } = await registrationFlow(first);
    // The wrong steps of the registration routes: a used token, a used registrationId.
    const sentCodes = (): string[] =>
      [...w.fs.sent, ...w.fe.sent].flatMap((m) => CODE_PATTERN.exec(m.text)?.slice(1, 2) ?? []);
    const usedToken = seen.tokens[0] ?? '';
    const usedId = seen.registrationIds[0] ?? '';
    const wrong: Answer[] = [];
    wrong.push(
      await first.c('post', REG_START, {
        body: { name: B1, dateOfBirth: B1_DOB, mobile: B1_MOBILE, verificationToken: usedToken },
      }),
      await first.c('post', REG_EMAIL, {
        body: { registrationId: usedId, email: B1_EMAIL, verificationToken: usedToken },
      }),
      await first.c('post', REG_COMPLETE, { body: { registrationId: usedId, password: P2 } }),
    );

    // TC-R1-06-89 with new apps: the bot-check defaults with BOT_CHECK_DIFFICULTY_BITS=8 and
    // BOT_CHECK_IP_FREE=1. The cooldown of the mobile number of the registration comes first.
    await pause(COOLDOWN_SECONDS);
    w.configure({
      BOT_CHECK_DIFFICULTY_BITS: '8',
      BOT_CHECK_IP_FREE: '1',
      BOT_CHECK_DEVICE_FREE: '5',
    });
    const o2 = await w.o();
    const c2 = await w.c();
    const second: FlowContext = {
      w,
      c: recorded(sendOf(c2), seen),
      o: recorded(sendOf(o2), seen),
      pause,
    };
    const flow = await resetAndChangeFlow(second, registrationNumber);
    const { c, o } = second;
    const live = flow.cookie;
    const ended = flow.endedCookie;
    await w.idle();
    const bad = wrongCode(sentCodes());

    // 1 wrong step for each other route: a wrong code, a wrong password, a used token, an ended
    // session or a bad bot-check solution.
    const loginChallenge = await solutionOf(c, 'login');
    wrong.push(
      await o('post', CHALLENGE, { body: { action: 'payment' } }),
      await o('post', OTP_REQUEST, {
        body: {
          purpose: 'registration',
          channel: 'sms',
          recipient: '9876500005',
          botCheck: loginChallenge,
        },
      }),
      await o('post', OTP_VERIFY, {
        body: { purpose: 'registration', channel: 'sms', recipient: NEW_MOBILE, code: bad },
      }),
      await c('post', CHALLENGE, { body: { action: 'payment' } }),
      await c('post', SESSION, {
        body: { login: NEW_MOBILE, password: P4, botCheck: await solutionOf(c, 'login') },
      }),
      await c('get', SESSION, { cookie: ended }),
      await c('post', SESSION_EXTEND, { cookie: ended }),
      await c('delete', SESSION, { cookie: ended }),
      await c('get', ACCOUNT, { cookie: ended }),
      await c('put', PASSWORD, { cookie: live, body: { currentPassword: P4, newPassword: P2 } }),
      await c('post', CONTACT_OTP, {
        cookie: live,
        body: { channel: 'sms', target: 'new', newValue: '9876500005', oldToken: flow.oldToken },
      }),
      await c('post', CONTACT_VERIFY, {
        cookie: live,
        body: { channel: 'sms', target: 'old', newValue: '9876500005', code: bad },
      }),
      await c('post', CONTACT_CHANGE, {
        cookie: live,
        body: {
          channel: 'sms',
          newValue: '9876500005',
          oldToken: flow.oldToken,
          newToken: flow.newToken,
        },
      }),
      await c('post', RESET_OTP, {
        body: { login: NEW_MOBILE, botCheck: { ...loginChallenge, nonce: 'z' } },
      }),
      await c('post', RESET_VERIFY, {
        body: { login: NEW_MOBILE, dateOfBirth: '2003-08-14', code: bad },
      }),
      await c('post', RESET_COMPLETE, {
        body: {
          login: registrationNumber,
          dateOfBirth: '2003-08-14',
          verificationToken: flow.resetToken,
          newPassword: P4,
        },
      }),
      await c('get', '/health'),
      await c('get', '/candidate/v1/meta'),
    );
    expect(wrong.map((res) => res.status)).toEqual([
      422, 422, 422, 400, 428, 422, 400, 401, 401, 401, 401, 401, 422, 422, 422, 422, 428, 422, 422,
      200, 200,
    ]);
    expect(wrong.map((res) => (res.body as { error?: string }).error)).toEqual([
      'verification_invalid',
      'registration_expired',
      'registration_expired',
      'bad_request',
      'bot_check_required',
      'otp_invalid',
      'bad_request',
      'unauthorized',
      'unauthorized',
      'unauthorized',
      'unauthorized',
      'unauthorized',
      'current_password_wrong',
      'verification_invalid',
      'otp_invalid',
      'verification_invalid',
      'bot_check_required',
      'otp_invalid',
      'verification_invalid',
      undefined,
      undefined,
    ]);
    await w.idle();

    // The texts.
    const logLines = (app: ApiApp): string => app.logs.text;
    const workerLines = (lines: LogLine[]): string => JSON.stringify(lines);
    const logs = {
      o1: logLines(o1),
      c1: logLines(c1),
      o2: logLines(o2),
      c2: logLines(c2),
      w: workerLines(w.workerLog.lines),
    };
    const rows = await w.central(async (client) => ({
      auditEvent: JSON.stringify(
        (await client.query('select * from audit_event order by id')).rows,
      ),
      auditChange: JSON.stringify(
        (await client.query('select * from audit_change order by id')).rows,
      ),
      notificationLog: JSON.stringify(
        (await client.query('select * from notification_log order by job_id')).rows,
      ),
    }));
    const snapshots = TEST_ROOTS.flatMap(snapshotFiles);
    expect(snapshots).toEqual([]);
    const texts: Record<string, string> = {
      ...logs,
      answers: seen.texts.join('\n'),
      ...rows,
      redis: await w.dump(),
    };

    // The secrets of the test.
    const codes = [...new Set(sentCodes())];
    // 2 OTP codes of TC-R1-06-88, 3 of TC-R1-06-89.
    expect(codes.length).toBeGreaterThanOrEqual(5);
    expect(seen.tokens.length).toBeGreaterThanOrEqual(5);
    expect(seen.registrationIds).toHaveLength(1);
    expect(seen.sessionTokens.length).toBeGreaterThanOrEqual(5);
    expect(seen.signatures.length).toBeGreaterThanOrEqual(5);
    const secrets = [
      P1,
      P2,
      P3,
      P4,
      '$argon2id$',
      ...seen.tokens,
      ...seen.registrationIds,
      ...seen.sessionTokens,
      ...seen.signatures,
    ];
    for (const [label, text] of Object.entries(texts)) {
      expect(text.length, label).toBeGreaterThan(0);
      expectNoSecret(text, secrets);
      // R1-113 (owner decision D1): the text in notification_log has the code.
      if (label !== 'notificationLog') expectNoCode(text, codes, label);
    }
    const saved = await w.central(
      async (client) =>
        (
          await client.query<{ text: string | null }>(
            'select message_text as text from notification_log',
          )
        ).rows,
    );
    codes.forEach((code, index) => {
      const found = saved.some((row) => standsAlone(row.text ?? '', code));
      expect(found, `code ${String(index)} is in the text of a row`).toBe(true);
    });
    for (const text of Object.values(logs)) expectNoSecret(text, PERSONAL);

    // Each error body has exactly the keys error and requestId.
    expect(seen.errors.length).toBeGreaterThanOrEqual(19);
    for (const res of seen.errors) {
      expect(Object.keys(res.body as object).sort()).toEqual(['error', 'requestId']);
    }
  });
});
