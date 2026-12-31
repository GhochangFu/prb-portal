// No trust value in an output (R1-70, brief B3 and B9, design §16 "No secret in ... tables", legacy
// problem 7): a run of the trusted-device steps, then each log line, audit row, table text, metric
// point, Redis value and answer body is checked for each trust value, token, signature and hex
// form of a token.
import { createTelemetryMemory, startTelemetry } from '@prb/telemetry';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  STAFF_TRUST_COOKIE,
  makeTrustValue,
  TRUST_COOKIE,
} from '../src/common/login-trust/trust-cookie.js';
import { PASSWORD } from './account-flows.js';
import {
  A1,
  P1,
  P2,
  P3,
  TELEMETRY_OFF,
  expectNoSecret,
  setCookiesOf,
  useAccountWorld,
  type AccountWorld,
} from './account-world.js';
import { IPA, IPB, IPC } from './login-lock-world.js';
import {
  lockStaff,
  staffSendOn,
  staffSignIn,
  step1On,
  step2On,
  codeOf,
} from './login-trust-staff-world.js';
import { jar, lock, loginOn, resetOn, sendOn } from './login-trust-world.js';
import { Q1, Q4, Q9, STAFF, useStaffWorld, type StaffWorld } from './staff-world.js';

const accounts = useAccountWorld();
const staff = useStaffWorld();
const BOT_FREE = { BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000', LOG_LEVEL: 'debug' };
const TRUST_KEY = /^login:trust:(a:|g:)?[0-9a-f]{64}$/;
const STAFF_TRUST_KEY = /^staff:trust:(a:|g:)?[0-9a-f]{64}$/;

// The secret forms of a trust value: the value, the token, the signature and the hex of the token.
function formsOf(value: string): string[] {
  const [token = '', sig = ''] = value.split('.');
  return [value, token, sig, Buffer.from(token, 'base64url').toString('hex')];
}

// The trust values of the Set-Cookie of an answer (the candidate or the staff cookie).
function trustValuesOf(res: request.Response, name: string = TRUST_COOKIE): string[] {
  return setCookiesOf(res)
    .filter((text) => text.startsWith(`${name}=`))
    .map((text) => (text.split(';')[0] ?? '').slice(`${name}=`.length))
    .filter((value) => value.length > 0);
}

// The text of each table of prb_central (1 fixed query: query_to_xml of each table).
async function tablesText(w: Pick<AccountWorld | StaffWorld, 'central'>): Promise<string> {
  return w.central(async (client) => {
    const result = await client.query<{ dump: string | null }>(
      "select string_agg(query_to_xml(format('select * from %I.%I', table_schema, table_name), true, false, '')::text, E'\\n') as dump from information_schema.tables where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema')",
    );
    return result.rows[0]?.dump ?? '';
  });
}

// The value of a trust key as a text: a record (hash), an index (sorted set) or a generation.
async function valueOf(w: Pick<AccountWorld | StaffWorld, 'redis'>, key: string): Promise<string> {
  const type = await w.redis.type(key);
  if (type === 'hash') return JSON.stringify(await w.redis.hgetall(key));
  if (type === 'zset') return JSON.stringify(await w.redis.zrange(key, 0, -1, 'WITHSCORES'));
  return String(await w.redis.get(key));
}

describe('no trust value in an output', () => {
  it('TC-R1-70-37 (candidate) no trust value is in a log, a row, a metric, Redis or an answer body', async () => {
    const w = accounts();
    w.configure(BOT_FREE);
    const a1 = await w.seedA1();
    await w.seedA2();
    await w.startW();
    const memory = createTelemetryMemory();
    const telemetry = startTelemetry(TELEMETRY_OFF, {
      serviceName: 'prb-api-candidate',
      exporter: 'memory',
      memory,
    });
    const answers: request.Response[] = [];
    const values: string[] = [];
    const on = async (work: Promise<request.Response>): Promise<request.Response> => {
      const res = await work;
      answers.push(res);
      values.push(...trustValuesOf(res));
      return res;
    };
    try {
      const c = await w.c({ telemetry });
      const d1 = jar();
      const d2 = jar();
      const d3 = jar();
      // The sign-ins (TA1, TA1b, TA2) at T0-600.
      w.at(-600);
      await on(loginOn(c, d1, '9876500001', P1, IPA));
      await on(loginOn(c, d2, '9876500001', P1, IPB));
      await on(loginOn(c, d3, '9876500002', P2, IPC));
      // TC-R1-70-21: a trusted login during a lock.
      await lock(c, w, '9876500001');
      w.at(1);
      expect((await on(loginOn(c, d1, '9876500001', P1, IPA))).status).toBe(200);
      // TC-R1-70-22: wrong passwords with the trust of D2.
      await lock(c, w, '9876500001', { first: 21, at: 2 });
      for (let s = 3; s <= 7; s += 1) {
        w.at(s);
        await on(loginOn(c, d2, '9876500001', P3, IPB));
      }
      // TC-R1-70-25: the trust of A2 for A1.
      await on(loginOn(c, d3, '9876500001', P1, IPC));
      // TC-R1-70-27: forged and malformed values.
      const forged = [makeTrustValue('another-key-of-the-test').value];
      const good = d1.trust() ?? '';
      forged.push(`${good.slice(0, 5)}${good.charAt(5) === 'A' ? 'B' : 'A'}${good.slice(6)}`);
      for (const value of forged) {
        values.push(value);
        await on(loginOn(c, jar({ [TRUST_COOKIE]: value }), '9876500001', P1, IPA));
      }
      // TC-R1-70-30: the password change on D1 (a new trust).
      w.at(200);
      expect(
        (
          await on(
            sendOn(c, d1, 'put', PASSWORD, {
              body: { currentPassword: P1, newPassword: P3 },
              ip: IPA,
            }),
          )
        ).status,
      ).toBe(204);
      // TC-R1-70-31: the password reset of A2 on D3.
      w.at(300);
      const reset = await resetOn(c, w, d3, '9876500002', '9876500002', P1, IPC, '1999-01-31');
      answers.push(...reset);

      expect(values.length).toBeGreaterThanOrEqual(6);
      const secrets = [...new Set(values)].flatMap(formsOf);
      expectNoSecret(c.logs.text, secrets);
      expectNoSecret(JSON.stringify([await w.auditEvents(), await w.auditChanges()]), secrets);
      expectNoSecret(await tablesText(w), secrets);
      const points = await memory.points();
      expectNoSecret(JSON.stringify(points), secrets);
      const dump = await w.dump();
      expectNoSecret(dump, secrets);
      for (const res of answers) expectNoSecret(res.text, secrets);
      // The request log lines have no cookie value.
      expectNoSecret(c.logs.text, ['__Host-prb_trust=']);

      const keys = await w.keys('login:trust:*');
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) expect(key).toMatch(TRUST_KEY);
      const trustDump = (await Promise.all(keys.map((key) => valueOf(w, key)))).join('\n');
      for (const value of [a1.id, A1.mobile, '9876500002', '203.0.113']) {
        expect(trustDump).not.toContain(value);
      }
      const trusted = points.filter(
        (point) => point.service === 'prb-api-candidate' && point.metric === 'prb.login.trusted',
      );
      expect(trusted.length).toBeGreaterThan(0);
      for (const point of trusted) expect(point.attributes).toEqual({ group: 'candidate' });
    } finally {
      await telemetry.shutdown();
    }
  });
  it('TC-R1-70-37 (staff) no staff trust value is in a log, a row, Redis or an answer body', async () => {
    const w = staff();
    w.configure({ LOG_LEVEL: 'debug' });
    const sa1 = await w.seed('SA1');
    const pu1 = await w.seed('PU1');
    const memory = createTelemetryMemory();
    const telemetry = startTelemetry(TELEMETRY_OFF, {
      serviceName: 'prb-api-admin',
      exporter: 'memory',
      memory,
    });
    const answers: request.Response[] = [];
    const values: string[] = [];
    const on = async (work: Promise<request.Response>): Promise<request.Response> => {
      const res = await work;
      answers.push(res);
      values.push(...trustValuesOf(res, STAFF_TRUST_COOKIE));
      return res;
    };
    try {
      const m = await w.m({ telemetry });
      const d1 = jar();
      const e1 = jar();
      const e2 = jar();
      // The sign-ins (TS1 of SA1, TU1 and a second trust of PU1) at T0-600 and T0-570.
      values.push(await staffSignIn(m, w, d1, sa1, IPA, -600));
      values.push(await staffSignIn(m, w, e1, pu1, IPB, -600));
      values.push(await staffSignIn(m, w, e2, pu1, IPC, -570));
      // TC-R1-70-41: a trusted login of SA1 during a lock.
      await lockStaff(m, w, sa1.account.email);
      w.at(1);
      expect((await on(step1On(m, d1, sa1.account.email, Q1, IPA))).status).toBe(200);
      expect((await on(step2On(m, d1, { code: codeOf(w, sa1) }, IPA))).status).toBe(204);
      // Forged and malformed values.
      const good = d1.staffTrust() ?? '';
      const forged = [
        makeTrustValue('another-key-of-the-test').value,
        `${good.slice(0, 5)}${good.charAt(5) === 'A' ? 'B' : 'A'}${good.slice(6)}`,
      ];
      for (const value of forged) {
        values.push(value);
        await on(step1On(m, jar({ [STAFF_TRUST_COOKIE]: value }), sa1.account.email, Q1, IPA));
      }
      // TC-R1-70-45: the password change of PU1 on E1, then the 2FA reset of PU1 by SA1.
      w.at(5);
      expect(
        (
          await on(
            staffSendOn(m, e1, 'put', '/admin/v1/me/password', {
              body: { currentPassword: Q4, newPassword: Q9 },
              ip: IPB,
            }),
          )
        ).status,
      ).toBe(204);
      w.at(6);
      expect(
        (
          await on(
            staffSendOn(m, d1, 'post', `${STAFF}/${pu1.account.id}/totp-reset`, {
              body: { reason: 'Phone lost, ticket 4411' },
              ip: IPA,
            }),
          )
        ).status,
      ).toBe(204);

      expect(values.length).toBeGreaterThanOrEqual(6);
      const secrets = [...new Set(values)].flatMap(formsOf);
      const logs = m.logs.lines.join('\n');
      expectNoSecret(logs, secrets);
      expectNoSecret(JSON.stringify([await w.auditEvents(), await w.auditChanges()]), secrets);
      expectNoSecret(await tablesText(w), secrets);
      const points = await memory.points();
      expectNoSecret(JSON.stringify(points), secrets);
      expectNoSecret(await w.dump(), secrets);
      for (const res of answers) expectNoSecret(res.text, secrets);
      // The request log lines have no cookie value.
      expectNoSecret(logs, [`${STAFF_TRUST_COOKIE}=`]);

      const keys = await w.keys('staff:trust:*');
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) expect(key).toMatch(STAFF_TRUST_KEY);
      const trustDump = (await Promise.all(keys.map((key) => valueOf(w, key)))).join('\n');
      for (const value of [sa1.account.id, pu1.account.id, sa1.account.email, '203.0.113']) {
        expect(trustDump).not.toContain(value);
      }
      const trusted = points.filter(
        (point) => point.service === 'prb-api-admin' && point.metric === 'prb.login.trusted',
      );
      expect(trusted.length).toBeGreaterThan(0);
      for (const point of trusted) expect(point.attributes).toEqual({ group: 'staff' });
    } finally {
      await telemetry.shutdown();
    }
  });
});
