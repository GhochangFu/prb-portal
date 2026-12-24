// The full API flows of the candidate accounts over HTTP (R1-06, owner scope: e2e is an API flow
// with no browser). O and C listen on real ports of 127.0.0.1; each step is a fetch; W is the
// notification worker in the test process (planner decision P4). The apps and W use the real
// clock. Each test makes its own account and can run alone (item gate run 4 G7): TC-R1-06-88
// registers it over HTTP, TC-R1-06-89 and TC-R1-06-11 seed the account B1 of TC-R1-06-88 and run
// the flow of TC-R1-06-89 on it.
import type { AddressInfo, Server } from 'node:net';
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { hashPassword } from '@prb/accounts';
import {
  checkAuditChain,
  createS3AuditStore,
  istDay,
  runAuditDailyCopy,
  type AuditLogger,
  type AuditTable,
} from '@prb/audit';
import { MIGRATOR, withLogin } from '@prb/test-world';
import { startObjectStore } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import {
  ARGON2,
  P1,
  P4,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
} from '../account-world.js';
import {
  B1,
  B1_DOB,
  B1_EMAIL,
  B1_MOBILE,
  PASSWORD_DLT_ID,
  REGISTERED_DLT_ID,
  REGISTERED_SUBJECT,
  SECURITY_DLT_ID,
  fetchSender,
  registrationFlow,
  resetAndChangeFlow,
  type FlowContext,
  type Send,
} from '../account-flows.js';

const world = useAccountWorld({ realClock: true });

const CENTRAL = 'prb_central';
const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
const REGISTRATION_OTP_DLT_ID = '1207166005457296983';
const REGISTRATION_OTP_SUBJECT = 'WBPRB: your OTP for registration';
const REDACTED_CHANGED = { redacted: true, changed: true };
const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;
// The flow of TC-R1-06-89 waits 61 s for the resend cooldown of 1 number.
const FLOW_TIMEOUT_MS = 180_000;

// The app listens on a free port of 127.0.0.1. Gives a send with fetch to it. The world closes
// the app after the test.
async function listening(app: ApiApp): Promise<Send> {
  await app.app.listen(0, '127.0.0.1');
  const address = (app.app.getHttpServer() as Server).address() as AddressInfo;
  return fetchSender(`http://127.0.0.1:${String(address.port)}`);
}

// With the real clock, a pause is a wait.
function pause(seconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
}

// The form of a registration number. Characters 6 and 7 are the IST year.
const REGISTRATION_NUMBER = /^WBPRB[0-9]{2}R[0-9]{7}$/;

// The 2 digits of the IST year of the clock: '26' in 2026.
function istYear(now: Date): string {
  const year = new Date(now.getTime() + IST_OFFSET_MS).getUTCFullYear() % 100;
  return String(year).padStart(2, '0');
}

// O and C on real ports, and W.
async function apps(w: AccountWorld): Promise<FlowContext> {
  await w.startW();
  const o = await listening(await w.o());
  const c = await listening(await w.c());
  return { w, c, o, pause };
}

// The account of the test: the account B1 of TC-R1-06-88 (mobile 9876500003, P1), seeded (1
// audit_event test.seed). Gives its registration number.
async function seedB1(w: AccountWorld): Promise<string> {
  const account = await w.seedAccount({
    name: B1,
    dateOfBirth: B1_DOB,
    mobile: B1_MOBILE,
    email: B1_EMAIL,
    password: P1,
  });
  return account.registrationNo;
}

// The flow of TC-R1-06-89 on an own account: the bot-check defaults with 8 bits and 1 free request
// for each IP address, the seeded account B1, the apps, then the password reset and the change of
// mobile over HTTP. Gives the registration number.
async function ownResetAndChange(w: AccountWorld): Promise<string> {
  w.configure({
    BOT_CHECK_DIFFICULTY_BITS: '8',
    BOT_CHECK_IP_FREE: '1',
    BOT_CHECK_DEVICE_FREE: '5',
  });
  const registrationNumber = await seedB1(w);
  const ctx = await apps(w);
  await resetAndChangeFlow(ctx, registrationNumber);
  return registrationNumber;
}

// checkAuditChain gives no break for each audit table of prb_central.
async function expectChainOk(w: AccountWorld): Promise<void> {
  await w.pg.link();
  for (const table of TABLES) {
    const result = await checkAuditChain({ url: w.pg.appUrl, database: CENTRAL, table });
    expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
  }
}

describe('the account flows over HTTP', () => {
  it('TC-R1-06-88 registration, log out and log in over HTTP (regression guard)', async () => {
    const w = world();
    const ctx = await apps(w);
    // The IST year is taken before the flow.
    const year = istYear(w.now());
    const result = await registrationFlow(ctx);
    expect(result.registrationNumber).toMatch(REGISTRATION_NUMBER);
    expect(result.registrationNumber.slice(5, 7)).toBe(year);

    // The 2 OTP messages and the 2 notices with the registration number.
    await w.idle();
    expect(w.fs.sent.map((m) => [m.to, m.dltTemplateId]).sort()).toEqual([
      ['+919876500003', REGISTERED_DLT_ID],
      ['+919876500003', REGISTRATION_OTP_DLT_ID],
    ]);
    expect(w.fe.sent.map((m) => [m.to, m.subject]).sort()).toEqual([
      [B1_EMAIL, REGISTRATION_OTP_SUBJECT],
      [B1_EMAIL, REGISTERED_SUBJECT],
    ]);
    const notices = [
      ...w.fs.sent.filter((m) => m.dltTemplateId === REGISTERED_DLT_ID),
      ...w.fe.sent.filter((m) => m.subject === REGISTERED_SUBJECT),
    ];
    for (const notice of notices) expect(notice.text).toContain(result.registrationNumber);

    expect((await w.auditEvents()).map((row) => row.action)).toEqual(['account.register']);
    await expectChainOk(w);
  });

  it(
    'TC-R1-06-89 password reset and change of mobile number over HTTP (regression guard)',
    async () => {
      const w = world();
      await ownResetAndChange(w);

      expect((await w.auditEvents()).map((row) => row.action)).toEqual([
        'test.seed',
        'account.password_reset',
        'account.contact_change',
      ]);
      // The password notice of the reset, and the security notices to the old and the new number of
      // the change.
      await w.idle();
      const noticesOf = (dltTemplateId: string) =>
        w.fs.sent
          .filter((m) => m.dltTemplateId === dltTemplateId)
          .map((m) => m.to)
          .sort();
      expect(noticesOf(PASSWORD_DLT_ID)).toEqual(['+919876500003']);
      expect(noticesOf(SECURITY_DLT_ID)).toEqual(['+919876500003', '+919876500004']);
    },
    FLOW_TIMEOUT_MS,
  );

  it(
    'TC-R1-06-11 a direct SQL change of the hash has the marker, and the chain and the copy are correct (regression guard)',
    async () => {
      const w = world();
      // The own account and the flows of the copy: the seed (INSERT), the reset and the change
      // (2 UPDATEs).
      const number = await ownResetAndChange(w);
      const before = (await w.auditChanges()).length;
      const id = await w.central(async (client) => {
        const result = await client.query<{ id: string }>(
          'select id::text as id from public.candidate_account where registration_no = $1',
          [number],
        );
        return result.rows[0]?.id;
      });
      if (id === undefined) throw new Error('no account');

      // As prb_migrator in 1 transaction with an actor and a reason: a new hash of the Argon2id
      // form.
      const passwordHash = await hashPassword(P4, ARGON2);
      expect(passwordHash.startsWith('$argon2id$')).toBe(true);
      await withLogin(w.pg, MIGRATOR, CENTRAL, async (client) => {
        await client.query('begin');
        await client.query(
          "select set_config('prb.actor_id', 'dba-test', true), set_config('prb.reason', 'test', true)",
        );
        await client.query(
          'update public.candidate_account set password_hash = $1 where id = $2::uuid',
          [passwordHash, id],
        );
        await client.query('commit');
      });

      // The rows of the SQL change only.
      const changes = (await w.auditChanges()).slice(before);
      expect(changes).toHaveLength(1);
      expect(changes[0]).toMatchObject({
        table_name: 'candidate_account',
        operation: 'UPDATE',
        db_user: 'prb_migrator',
        row_key: { id },
      });
      const row = changes[0] as {
        old_row: Record<string, unknown>;
        new_row: Record<string, unknown>;
      };
      expect(row.old_row.password_hash).toStrictEqual(REDACTED_CHANGED);
      expect(row.new_row.password_hash).toStrictEqual(REDACTED_CHANGED);
      expect(JSON.stringify(changes[0])).not.toContain('$argon2id$');
      await expectChainOk(w);

      // The daily copy of the days of the flows, with a clock of the next IST day, to a bucket with
      // Object Lock of the test object store.
      const s3 = await startObjectStore();
      const root = new S3Client({
        endpoint: s3.endpoint,
        region: s3.region,
        credentials: s3.rootKeys,
        forcePathStyle: true,
      });
      try {
        const bucket = 'prb-audit-e2e';
        await root.send(
          new CreateBucketCommand({ Bucket: bucket, ObjectLockEnabledForBucket: true }),
        );
        const store = createS3AuditStore({
          bucket,
          endpoint: s3.endpoint,
          region: s3.region,
          accessKeyId: s3.workerKeys.accessKeyId,
          secretAccessKey: s3.workerKeys.secretAccessKey,
        });
        const now = new Date();
        const today = istDay(now);
        const next = istDay(new Date(now.getTime() + DAY_MS));
        const clock = new Date(`${next}T01:00:00+05:30`);
        const lines: object[] = [];
        const logger: AuditLogger = {
          info: (fields) => lines.push(fields),
          error: (fields) => lines.push(fields),
        };
        const { entries } = await runAuditDailyCopy({
          centralDatabaseUrl: w.pg.appUrl,
          logger,
          now: () => clock,
          store,
          retentionDays: 3650,
        });
        expect(entries).toContainEqual({
          database: CENTRAL,
          table: 'audit_change',
          day: today,
          status: 'copied',
        });
        expect(entries.filter((entry) => entry.status === 'failed')).toEqual([]);
        expect(JSON.stringify(lines)).not.toContain('$argon2id$');

        // Each copied line of the bucket, of each table and each database.
        const keys = (await store.list('audit/')).filter((key) => key.endsWith('.ndjson'));
        expect(keys.length).toBeGreaterThan(0);
        const copied: string[] = [];
        for (const key of keys) {
          const bytes = await store.getOldest(key);
          const text = Buffer.from(bytes ?? new Uint8Array()).toString('utf8');
          copied.push(...text.split('\n').filter(Boolean));
        }
        for (const line of copied) expect(line).not.toContain('$argon2id$');

        // Each copied line of audit_change of candidate_account has the marker for password_hash:
        // the INSERT of the seed, the UPDATE of the reset, of the change and of the SQL.
        const accountLines = copied
          .map((line) => JSON.parse(line) as Record<string, unknown>)
          .filter((line) => line.table_name === 'candidate_account');
        expect(accountLines.length).toBeGreaterThanOrEqual(4);
        for (const line of accountLines) {
          const {
            operation,
            old_row: oldRow,
            new_row: newRow,
          } = line as {
            operation: string;
            old_row: Record<string, unknown> | null;
            new_row: Record<string, unknown> | null;
          };
          expect(newRow?.password_hash).toMatchObject({ redacted: true });
          if (operation === 'INSERT') expect(oldRow).toBeNull();
          else expect(oldRow?.password_hash).toMatchObject({ redacted: true });
        }
        // The line of the SQL change.
        const sqlLines = accountLines.filter((line) => line.db_user === 'prb_migrator');
        expect(sqlLines).toHaveLength(1);
        expect(sqlLines[0]).toMatchObject({
          operation: 'UPDATE',
          old_row: { password_hash: REDACTED_CHANGED },
          new_row: { password_hash: REDACTED_CHANGED },
        });
      } finally {
        root.destroy();
        await s3.stop();
      }
    },
    FLOW_TIMEOUT_MS,
  );
});
