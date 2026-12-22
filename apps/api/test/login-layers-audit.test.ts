// The audit rows, the log lines and the metric counts of the 2 layers of the candidate login limit
// (R1-72, design §14): a hidden refusal writes 1 line login_refused with the layer and no IP
// address, the audit row of a lock stays 1 for each account (or text with no account) and scope in
// a window, 1 login text gives the numbers of R1-46, and an error of the hidden take gives 500.
import { createTelemetryMemory, startTelemetry, type TelemetryMemory } from '@prb/telemetry';
import { describe, expect, it, vi } from 'vitest';
import {
  P1,
  P3,
  TELEMETRY_OFF,
  eventsOf,
  expectError,
  setCookiesOf,
  useAccountWorld,
  type AccountWorld,
  type ApiApp,
  type Row,
} from './account-world.js';
import {
  IPA,
  IPB,
  delay,
  expectRefused,
  expectWrong401,
  ipn,
  loginFrom,
  recordingHasher,
  runtimeOf,
  wrongLogin,
} from './login-lock-world.js';

const world = useAccountWorld();
const BOT_FREE = { BOT_CHECK_IP_FREE: '1000', BOT_CHECK_DEVICE_FREE: '1000' };
const LOCKED = 'account.login_locked';
const M1 = '9876500001';
const R1 = 'WBPRB26R0000001';

// A world with A1 and A2, a recording hasher, and a memory telemetry handle.
async function withMemory(
  body: (context: {
    w: AccountWorld;
    a1: { id: string; passwordHash: string };
    c: ApiApp;
    calls: { hash: number; verify: string[] };
    memory: TelemetryMemory;
  }) => Promise<void>,
): Promise<void> {
  const w = world();
  w.configure(BOT_FREE);
  const a1 = await w.seedA1();
  await w.seedA2();
  const memory = createTelemetryMemory();
  const telemetry = startTelemetry(TELEMETRY_OFF, {
    serviceName: 'prb-api-candidate',
    exporter: 'memory',
    memory,
  });
  try {
    const calls = { hash: 0, verify: [] as string[] };
    const c = await w.c({ hasher: recordingHasher(calls), telemetry });
    await body({ w, a1, c, calls, memory });
  } finally {
    await telemetry.shutdown();
  }
}

// The data points prb.login.* of the candidate group.
async function loginPoints(memory: TelemetryMemory) {
  return (await memory.points())
    .filter(
      (point) => point.service === 'prb-api-candidate' && point.metric.startsWith('prb.login.'),
    )
    .map(({ metric, attributes, sum }) => ({ metric, attributes, sum }));
}

// The count of rows of each table of the schema public of prb_central.
async function tableCounts(w: AccountWorld): Promise<Row[]> {
  return w.central(async (client) => {
    const result = await client.query<Row>(
      "select table_name, (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', table_name), false, true, '')))[1]::text as n from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name",
    );
    return result.rows;
  });
}

describe('the 2 layers of the candidate login: audit rows, log lines and counts', () => {
  it('TC-R1-72-40 a hidden refusal writes login_refused with the layer, and the audit row of a lock stays 1 for each account and scope', async () => {
    await withMemory(async ({ w, a1, c, memory }) => {
      const counts = await w.auditCounts();
      const tables = await tableCounts(w);
      // (a)
      await delay(c, w, M1, IPA);
      let rows = await w.auditEvents(LOCKED);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        actor_role: 'candidate',
        actor_id: a1.id,
        object_type: 'candidate_account',
        object_id: a1.id,
        ip: '203.0.113.7',
        new_value: { scope: 'account_ip', seconds: 60 },
      });
      let locked = eventsOf(c, 'login_locked');
      expect(locked).toHaveLength(1);
      expect(locked[0]).toMatchObject({
        loginMasked: '98******01',
        accountId: a1.id,
        scope: 'account_ip',
        seconds: 60,
      });

      // (b)
      w.at(1);
      for (let i = 0; i < 5; i += 1) expectWrong401(await wrongLogin(c, R1, IPA));
      const refused = eventsOf(c, 'login_refused');
      expect(refused).toHaveLength(5);
      for (const line of refused) {
        expect(line).toMatchObject({
          layer: 'account',
          accountId: a1.id,
          loginMasked: 'WBPRB26*******',
        });
        expect(line).not.toHaveProperty('ip');
      }
      expect(eventsOf(c, 'login_failed')).toHaveLength(5);
      locked = eventsOf(c, 'login_locked');
      expect(locked).toHaveLength(2);
      expect(locked[1]).toMatchObject({
        scope: 'account_ip',
        seconds: 60,
        loginMasked: 'WBPRB26*******',
      });
      expect(await w.auditEvents(LOCKED)).toHaveLength(1);

      // (c)
      w.at(2);
      for (let i = 0; i < 5; i += 1) expectWrong401(await wrongLogin(c, '9876500003', IPB));
      rows = await w.auditEvents(LOCKED);
      expect(rows).toHaveLength(2);
      expect(rows[1]).toMatchObject({ actor_role: 'anonymous', actor_id: null, object_id: null });
      expect(JSON.stringify(rows[1])).not.toContain('9876500003');

      expect(await loginPoints(memory)).toEqual(
        expect.arrayContaining([
          {
            metric: 'prb.login.failures',
            attributes: { group: 'candidate', step: 'password' },
            sum: 10,
          },
          {
            metric: 'prb.login.locks',
            attributes: { group: 'candidate', scope: 'account_ip' },
            sum: 3,
          },
          { metric: 'prb.login.refused', attributes: { group: 'candidate' }, sum: 5 },
        ]),
      );
      expect(await w.auditCounts()).toEqual({ event: counts.event + 2, change: counts.change });
      const notAudit = (list: Row[]) => list.filter((row) => row.table_name !== 'audit_event');
      expect(notAudit(await tableCounts(w))).toEqual(notAudit(tables));
    });
  });

  it('TC-R1-72-41 1 text only gives the lines, the rows and the counts of R1-46', async () => {
    await withMemory(async ({ w, c, memory }) => {
      // The steps of TC-R1-46-33 (candidate).
      for (let i = 0; i < 5; i += 1) await wrongLogin(c, M1, IPA);
      for (let i = 0; i < 2; i += 1) expect((await wrongLogin(c, M1, IPA)).status).toBe(429);
      for (let n = 1; n <= 20; n += 1) await loginFrom(c, '9876500002', P3, ipn(n));
      expect((await loginFrom(c, M1, P1, IPB)).status).toBe(200);
      const points = await loginPoints(memory);
      expect(points).toEqual(
        expect.arrayContaining([
          {
            metric: 'prb.login.failures',
            attributes: { group: 'candidate', step: 'password' },
            sum: 25,
          },
          {
            metric: 'prb.login.locks',
            attributes: { group: 'candidate', scope: 'account_ip' },
            sum: 1,
          },
          {
            metric: 'prb.login.locks',
            attributes: { group: 'candidate', scope: 'account' },
            sum: 1,
          },
          { metric: 'prb.login.refused', attributes: { group: 'candidate' }, sum: 2 },
        ]),
      );
      expect(points).toHaveLength(4);
    });
  });

  it('TC-R1-72-41 (lines) 1 text only gives the log lines and the rows of TC-R1-46-21', async () => {
    await withMemory(async ({ w, c }) => {
      const wrongAt = async (seconds: number) => {
        w.at(seconds);
        expectError(await wrongLogin(c, M1, IPA), 401, 'unauthorized');
      };
      for (const seconds of [0, 1, 2, 3, 4]) await wrongAt(seconds);
      w.at(63);
      expectRefused(await wrongLogin(c, M1, IPA), 1);
      for (const seconds of [64, 184, 424, 904, 1804]) await wrongAt(seconds);
      w.at(2703);
      expectRefused(await loginFrom(c, M1, P1, IPA), 1);
      w.at(2704);
      expect((await loginFrom(c, M1, P1, IPA)).status).toBe(200);
      await wrongAt(2705);
      expect(eventsOf(c, 'login_locked').map((line) => line.seconds)).toEqual([
        60, 120, 240, 480, 900, 900,
      ]);
      const rows = await w.auditEvents(LOCKED);
      expect(rows.map((row) => row.new_value)).toEqual(
        [60, 900, 900].map((seconds) => ({ scope: 'account_ip', seconds })),
      );
    });
  });

  it('TC-R1-72-43 an error of the hidden take gives 500 and no password check', async () => {
    await withMemory(async ({ w, c, calls }) => {
      // (a)
      const limit = runtimeOf(c).loginLimit;
      const real = limit.take.bind(limit);
      const spy = vi
        .spyOn(limit, 'take')
        .mockImplementationOnce(real)
        .mockRejectedValueOnce(Object.assign(new Error('boom'), { code: 'ETEST' }));
      try {
        const res = await loginFrom(c, R1, P1, IPA);
        expectError(res, 500, 'internal_error');
        expect(res.body).toStrictEqual({ error: 'internal_error', requestId: expect.any(String) });
        for (const text of setCookiesOf(res)) {
          expect(text).not.toMatch(/^__Host-prb_session=/);
          expect(text).not.toMatch(/^__Host-prb_trust=/);
        }
        expect(calls.verify).toEqual([]);
        expect(res.text).not.toContain('boom');
        const errors = eventsOf(c, 'login_error');
        expect(errors).toHaveLength(1);
        expect(errors[0]).toHaveProperty('errorName');
        expect(errors[0]).toMatchObject({ errorCode: 'ETEST' });
        for (const key of ['message', 'stack', 'ip', 'loginMasked']) {
          expect(errors[0]).not.toHaveProperty(key);
        }
      } finally {
        spy.mockRestore();
      }
      // (b)
      expect((await loginFrom(c, R1, P1, IPA)).status).toBe(200);
      // (c)
      const verifies = calls.verify.length;
      await w.ra.stopServer();
      try {
        expectError(await loginFrom(c, R1, P1, IPA), 500, 'internal_error');
        expect(calls.verify).toHaveLength(verifies);
      } finally {
        await w.ra.startServer();
      }
    });
  });
});
