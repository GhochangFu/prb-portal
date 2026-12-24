// R1-35 (design §16, error handling): PostgreSQL cannot store the character U+0000 in a text. A
// reason with this character is a bad request (400) in each staff route with a reason, not an error
// of the server (500). The refused request writes nothing. Then the same request with a normal
// reason makes the change, so the refusal comes only from the character.
import { CODE } from '@prb/drive-config/test-support';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { dd, loggedIn, useDuplicateWorld, withE12, type StaffApiApp } from './duplicate-world.js';
import { useContactAdminWorld } from './contact-request-admin-world.js';
import { Z0, hd, useHoldWorld } from './hold-world.js';
import {
  usePublishWorld,
  versionOf,
  type PublishName,
  type PublishWorld,
} from './publish-world.js';
import {
  D1,
  Q2,
  STAFF,
  expectError,
  staffRow,
  useStaffWorld,
  type ApiApp,
  type Seeded,
  type StaffWorld,
} from './staff-world.js';
import { expectUnchanged, linkedWorld, session, ub } from './unlink-world.js';

const REASON = 'Order 12/2026';
// The character at the start, in the middle and at the end.
const NUL_REASONS = ['\u0000Order 12/2026', 'Order\u000012/2026', 'Order 12/2026\u0000'];

type Send = (reason: string) => Promise<request.Response>;

// Each reason with U+0000 gives 400, and `state` is the same before and after.
async function expectRefused(send: Send, state: () => Promise<unknown>): Promise<void> {
  const before = await state();
  for (const reason of NUL_REASONS) {
    const res = await send(reason);
    expect(res.status, `${JSON.stringify(reason)} ${res.text}`).toBe(400);
    expectError(res, 400, 'bad_request');
  }
  expect(await state()).toStrictEqual(before);
}

describe('the duplicate queue', () => {
  const world = useDuplicateWorld();

  it('TC-R1-35-15 a reason with U+0000 is refused: the decision of a duplicate entry', async () => {
    const w = world();
    const { e12 } = await withE12(w);
    const { m, cookie } = await loggedIn(w, 'PU4');
    const send: Send = (reason) => dd(m, e12, { decision: 'duplicate', reason }, { cookie });

    await expectRefused(send, async () => [
      await w.entries(),
      await w.links(),
      await w.auditCounts(),
    ]);

    const res = await send(REASON);
    expect(res.status, res.text).toBe(200);
    expect(await w.auditEvents('duplicate.decide')).toHaveLength(1);
  });

  it('TC-R1-35-15 a reason or a reason code with U+0000 is refused: the unlink of 2 accounts', async () => {
    const w = world();
    const { m, sessions, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']]);
    const e12 = await e('C1', 'C2');
    const cookie = session(sessions, 'PA1').cookie;
    const unlink = (app: StaffApiApp, body: object): Promise<request.Response> =>
      ub(app, e12, body, { cookie });

    await expectUnchanged(w, async () => {
      for (const reason of NUL_REASONS) {
        const res = await unlink(m, { reasonCode: 'different_person', reason });
        expect(res.status, `${JSON.stringify(reason)} ${res.text}`).toBe(400);
        expectError(res, 400, 'bad_request');
      }
      const code = await unlink(m, { reasonCode: 'different_person\u0000', reason: REASON });
      expect(code.status, code.text).toBe(400);
      expectError(code, 400, 'bad_request');
    });

    const res = await unlink(m, { reasonCode: 'different_person', reason: REASON });
    expect(res.status, res.text).toBe(200);
    expect(await w.auditEvents('duplicate.unlink')).toHaveLength(1);
  });
});

describe('the held applications', () => {
  const world = useHoldWorld();

  it('TC-R1-35-15 a reason with U+0000 is refused: the decision of a hold', async () => {
    const w = world();
    const { a2, h2 } = await w.given();
    const { m, cookie } = await w.staff('PA1');
    const send: Send = (reason) => hd(m, Z0, h2, { decision: 'release', reason }, { cookie });

    await expectRefused(send, async () => [
      await w.holdOf(a2),
      await w.app(a2),
      await w.counts(Z0),
      await w.auditCounts(),
    ]);

    const events = (await w.counts(Z0)).events;
    const res = await send(REASON);
    expect(res.status, res.text).toBe(200);
    expect((await w.counts(Z0)).events).toBe(events + 1);
  });
});

describe('the staff lock of a candidate account', () => {
  const world = useContactAdminWorld();

  it('TC-R1-35-15 a reason with U+0000 is refused: the lock and the unlock of an account', async () => {
    const w = world();
    const { id } = await w.candidate('A1');
    const m = await w.admin();
    const { cookie } = await w.signedIn(m, 'SA1');
    for (const kind of ['lock', 'unlock']) {
      const send: Send = (reason) =>
        m.send('post', `/admin/v1/candidate-locks/${id}/${kind}`, { cookie, body: { reason } });

      await expectRefused(send, async () => [await w.accountRow(id), await w.auditCounts()]);

      const events = (await w.auditCounts()).event;
      const res = await send(REASON);
      expect(res.status, res.text).toBe(204);
      expect((await w.auditCounts()).event).toBeGreaterThan(events);
    }
  });
});

// 1 route of the staff accounts. seed makes the state in which the change is possible.
interface StaffCase {
  name: string;
  method: 'post' | 'put' | 'delete';
  status: number;
  target: 'PU1' | 'PU3';
  disabled?: boolean;
  path: (id: string, grantId: string) => string;
  body?: object;
  seed?: (w: StaffWorld, m: ApiApp, target: Seeded) => Promise<void>;
}

const STAFF_CASES: StaffCase[] = [
  {
    name: 'create',
    method: 'post',
    status: 201,
    target: 'PU1',
    path: () => STAFF,
    body: { email: 'pu9@prb.example.test', name: 'NEW STAFF', role: 'prb_user' },
  },
  {
    name: 'disable',
    method: 'post',
    status: 200,
    target: 'PU1',
    path: (id) => `${STAFF}/${id}/disable`,
  },
  {
    name: 'enable',
    method: 'post',
    status: 200,
    target: 'PU1',
    disabled: true,
    path: (id) => `${STAFF}/${id}/enable`,
  },
  {
    name: 'change of the role',
    method: 'put',
    status: 200,
    target: 'PU3',
    path: (id) => `${STAFF}/${id}/role`,
    body: { role: 'prb_admin' },
  },
  {
    name: 'grant',
    method: 'post',
    status: 201,
    target: 'PU3',
    path: (id) => `${STAFF}/${id}/permissions`,
    body: { code: 'helpdesk.search', driveCode: D1 },
  },
  {
    name: 'revoke',
    method: 'delete',
    status: 204,
    target: 'PU1',
    path: (id, grantId) => `${STAFF}/${id}/permissions/${grantId}`,
  },
  {
    name: 'reset of the second factor',
    method: 'post',
    status: 204,
    target: 'PU1',
    path: (id) => `${STAFF}/${id}/totp-reset`,
  },
  {
    name: 'login unlock',
    method: 'post',
    status: 204,
    target: 'PU1',
    path: (id) => `${STAFF}/${id}/login-unlock`,
    // 1 wrong password: a count that the unlock clears.
    seed: async (w, m, target) => {
      const { res } = await w.step1(m, target, { ip: '203.0.113.99', password: Q2 });
      expectError(res, 401, 'unauthorized');
    },
  },
];

describe('the staff accounts', () => {
  const world = useStaffWorld();

  it.each(STAFF_CASES)(
    'TC-R1-35-15 a reason with U+0000 is refused: staff account, $name',
    async ({ method, status, target, disabled, path, body, seed }) => {
      const w = world();
      const sa1 = await w.seed('SA1');
      const one = await w.seed(target, disabled === true ? { status: 'disabled' } : {});
      const { id } = one.account;
      const m = await w.m();
      const cookie = await w.login(m, sa1);
      await seed?.(w, m, one);
      const grants = (): Promise<{ id: string }[]> =>
        w.central(
          async (c) =>
            (
              await c.query<{ id: string }>(
                'select id::text as id, revoked_at from public.staff_permission_grant where account_id = $1 order by id',
                [id],
              )
            ).rows,
        );
      const url = path(id, (await grants())[0]?.id ?? '');
      const send: Send = (reason) => m.send(method, url, { cookie, body: { ...body, reason } });

      await expectRefused(send, async () => [
        await staffRow(w, id),
        await grants(),
        await w.auditCounts(),
      ]);

      const events = (await w.auditCounts()).event;
      const res = await send(REASON);
      expect(res.status, res.text).toBe(status);
      expect((await w.auditCounts()).event).toBeGreaterThan(events);
    },
  );
});

// 1 route of the versions of a drive: the state before it, and who sends it.
interface VersionCase {
  act: string;
  by: PublishName;
  given: (w: PublishWorld) => Promise<void>;
  body?: (w: PublishWorld) => Promise<object>;
}

const prepared = async (w: PublishWorld): Promise<void> => {
  await w.g1();
  await w.prepareAs('SA1', CODE, 2);
};

const VERSION_CASES: VersionCase[] = [
  { act: 'prepare', by: 'SA1', given: (w) => w.g1() },
  {
    act: 'approve',
    by: 'SA2',
    given: prepared,
    body: async (w) => ({ contentHash: await w.hashOf(CODE, 2) }),
  },
  { act: 'refuse', by: 'SA2', given: prepared },
  { act: 'publish', by: 'SA1', given: (w) => w.g2() },
  { act: 'withdraw', by: 'SA1', given: (w) => w.g2() },
  { act: 'recheck/approve', by: 'PA1', given: (w) => w.g3() },
  { act: 'recheck/refuse', by: 'PA1', given: (w) => w.g3() },
];

describe('the versions of a drive', () => {
  const world = usePublishWorld();

  it.each(VERSION_CASES)(
    'TC-R1-35-15 a reason with U+0000 is refused: drive version, $act',
    async ({ act, by, given, body }) => {
      const w = world();
      await given(w);
      // The login of the account writes its audit row before the first count.
      await w.cookie(by);
      const more = (await body?.(w)) ?? {};
      const send: Send = (reason) =>
        w.send(by, 'post', `${versionOf(CODE, 2)}/${act}`, { body: { ...more, reason } });

      await expectRefused(send, () => w.snapshot());

      const events = (await w.auditCounts()).event;
      const res = await send(REASON);
      expect(res.status, res.text).toBe(200);
      expect((await w.auditCounts()).event).toBeGreaterThan(events);
    },
  );
});
