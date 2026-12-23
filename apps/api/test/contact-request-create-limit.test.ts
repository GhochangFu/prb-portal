// The daily limit of the contact change requests of a staff member (R1-105, risk 3), and 2 creates
// at the same time. The day is an IST calendar day. The count comes from the request rows.
import { withAudit } from '@prb/audit';
import { endRequest } from '@prb/contact-requests';
import { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import {
  atSeconds,
  codeOf,
  create,
  createBody,
  newMobile,
  stateOf,
  useContactAdminWorld,
} from './contact-request-admin-world.js';
import { setClock } from './drive-list-world.js';
import { expectError } from './staff-world.js';

const world = useContactAdminWorld();
const ROUNDS = 20;
const LAST_MS = '2026-12-28T18:29:59.999Z';
const NEXT_DAY = '2026-12-28T18:30:00.000Z';

describe('the daily limit', () => {
  it('TC-R1-105-18 the request 11 of an IST day gets 429, and the next IST day starts at 0', async () => {
    const w = world();
    const accounts = await w.candidates(13);
    const m = await w.admin();
    const pa1 = await w.signedIn(m, 'PA1');
    const pa2 = await w.signedIn(m, 'PA2');
    const body = (i: number) =>
      createBody(accounts[i]?.id ?? '', 'mobile', { newMobile: newMobile(i) });
    const ids: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      const res = await create(m, pa1.cookie, body(i));
      expect(res.status, res.text).toBe(201);
      ids.push((res.body as { id: string }).id);
    }
    // A cancelled request counts too.
    const context = {
      actorId: null,
      actorRole: 'system' as const,
      action: 'test.seed',
      objectType: 'contact_request',
      ip: null,
    };
    for (const id of ids.slice(0, 2)) {
      await withAudit(m.runtime().db, { ...context, objectId: id }, (trx) =>
        endRequest(trx, {
          id,
          state: 'cancelled',
          endedBy: pa1.seeded.account.id,
          endText: 'Wrong person',
          now: w.now(),
        }),
      );
    }
    setClock(w, LAST_MS);
    const pa1Cookie = await w.again(m, pa1.seeded);
    const pa2Cookie = await w.again(m, pa2.seeded);
    const before = await stateOf(w);
    const refused = await create(m, pa1Cookie, body(10));
    expectError(refused, 429, 'daily_limit_reached');
    expect(refused.headers['retry-after']).toBe('1');
    expect(await stateOf(w)).toEqual(before);
    expect((await create(m, pa2Cookie, body(11))).status).toBe(201);
    setClock(w, NEXT_DAY);
    expect((await create(m, pa1Cookie, body(12))).status).toBe(201);
  });

  it('TC-R1-105-18 (second run) a refused create does not count', async () => {
    const w = world();
    const a2 = await w.candidate('A2');
    const accounts = await w.candidates(10);
    const m = await w.admin();
    const pa1 = await w.signedIn(m, 'PA1');
    await w.seedRequests(
      pa1.seeded.account.id,
      accounts.slice(0, 9).map((account) => account.id),
    );
    const last = accounts[9]?.id ?? '';
    const taken = createBody(last, 'mobile', { newMobile: a2.mobile });
    expect(codeOf(await create(m, pa1.cookie, taken))).toEqual([409, 'account_exists']);
    const bad = createBody(last, 'mobile', { reason: '' });
    expect(codeOf(await create(m, pa1.cookie, bad))).toEqual([400, 'bad_request']);
    setClock(w, LAST_MS);
    const cookie = await w.again(m, pa1.seeded);
    const res = await create(m, cookie, createBody(last, 'mobile'));
    expect(res.status, res.text).toBe(201);
  });

  it(`TC-R1-105-19 5 creates at the same time with 9 requests before give 1 row, ${String(ROUNDS)} times`, async () => {
    const w = world();
    const accounts = await w.candidates(14);
    const m = await w.admin();
    const pa1 = await w.signedIn(m, 'PA1');
    const staffId = pa1.seeded.account.id;
    atSeconds(w, 30);
    const cookies = [pa1.cookie, await w.again(m, pa1.seeded)];
    const [first, others] = [accounts.slice(0, 9), accounts.slice(9)];
    for (let round = 0; round < ROUNDS; round += 1) {
      await w.clearRequests();
      await w.seedRequests(
        staffId,
        first.map((account) => account.id),
      );
      const answers = await Promise.all(
        others.map((account, i) =>
          create(
            m,
            cookies[i % 2],
            createBody(account.id, 'mobile', { newMobile: newMobile(20 + i) }),
          ),
        ),
      );
      expect(answers.map(codeOf).sort(), `round ${String(round)}`).toEqual([
        [201, undefined],
        ...Array.from({ length: 4 }, () => [429, 'daily_limit_reached']),
      ]);
      const rows = await w.requests();
      expect(rows.map((row) => row.requested_by)).toEqual(
        Array.from({ length: 10 }, () => staffId),
      );
    }
    // The loss of Redis does not give a new count.
    const redis = new Redis(w.redisUrl);
    await redis.flushall();
    await redis.quit();
    atSeconds(w, 60);
    const cookie = await w.again(m, pa1.seeded);
    const open = new Set((await w.requests()).map((row) => row.account_id));
    const free = others.find((account) => !open.has(account.id));
    const res = await create(m, cookie, createBody(free?.id ?? '', 'mobile'));
    expectError(res, 429, 'daily_limit_reached');
  });

  it(`TC-R1-105-25 PA1 and PA2 create for A1 at the same time: 1 waiting row, ${String(ROUNDS)} times`, async () => {
    const w = world();
    const a1 = await w.candidate('A1');
    const m = await w.admin();
    const pa1 = await w.signedIn(m, 'PA1');
    const pa2 = await w.signedIn(m, 'PA2');
    for (let round = 0; round < ROUNDS; round += 1) {
      await w.clearRequests();
      const answers = await Promise.all([
        create(m, pa1.cookie, createBody(a1.id, 'mobile')),
        create(m, pa2.cookie, createBody(a1.id, 'both', { newMobile: '9876522222' })),
      ]);
      expect(answers.map(codeOf).sort(), `round ${String(round)}`).toEqual([
        [201, undefined],
        [409, 'request_open'],
      ]);
      const rows = await w.requests();
      expect(rows.map((row) => [row.account_id, row.state])).toEqual([[a1.id, 'waiting']]);
    }
  });
});
