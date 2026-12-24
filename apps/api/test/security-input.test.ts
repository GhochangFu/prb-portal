// Hostile text in the headers of a request (R1-35; 00-summary section 5, design 16): SQL text in
// the header User-Agent goes into the audit log as text, and a session cookie with SQL text, a
// Redis pattern or a wrong length opens nothing and ends nothing.
import { describe, expect, it } from 'vitest';
import { ACCOUNT, P1, SESSION_COOKIE, sessionKeys, useAccountWorld } from './account-world.js';
import {
  ME,
  SESSION,
  STAFF_COOKIE,
  expectError,
  staffSessionKeys,
  useStaffWorld,
} from './staff-world.js';

const SQL_TEXTS = [
  "'; drop table public.audit_event; --",
  "x', null, null); delete from public.staff_account; --",
  "' or '1'='1",
  "\\'; select pg_sleep(10); --",
  '$1 $$ $body$ ${1} %s :device ?',
];

// The values that replace the token of a live session.
function hostileTokens(token: string): string[] {
  return [
    // SQL text, alone and after the real token.
    "' or '1'='1",
    "'; drop table public.candidate_account; --",
    `${token}' or '1'='1`,
    `${token}'--`,
    // A Redis pattern, also with the length of a token.
    '*',
    '?'.repeat(token.length),
    `${token.slice(0, -1)}*`,
    `${token.slice(0, -1)}?`,
    `[a-z]${'*'.repeat(token.length - 5)}`,
    // A wrong length, and a line end or a zero as a percent code.
    '',
    token.slice(0, -1),
    `${token}A`,
    token.repeat(200),
    `${token}%0d%0aFLUSHALL`,
    `${token}%00`,
  ];
}

describe('the hostile text of the candidate group', () => {
  const world = useAccountWorld();

  it('TC-R1-35-09 (a) a hostile session cookie gives 401 and the session still works', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    const cookie = await w.login(c, '9876500001', P1);
    const token = new RegExp(`${SESSION_COOKIE}=([A-Za-z0-9_-]{43})`).exec(cookie)?.[1] ?? '';
    expect(token).toHaveLength(43);
    const keys = await sessionKeys(w);
    expect(keys).toContain(w.sessionKey(token));
    const redis = await w.dump();
    for (const value of hostileTokens(token)) {
      const res = await c.send('get', ACCOUNT, { cookie: `${SESSION_COOKIE}=${value}` });
      expect(res.status, value).toBe(401);
      expectError(res, 401, 'unauthorized');
    }
    expect(await w.dump()).toBe(redis);
    const own = await c.send('get', ACCOUNT, { cookie: `${SESSION_COOKIE}=${token}` });
    expect(own.status).toBe(200);
  });
});

describe('the hostile text of the admin group', () => {
  const world = useStaffWorld();

  it('TC-R1-35-08 SQL text in User-Agent is stored as text', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const cookie = await w.login(m, sa1);
    const before = (await w.auditEvents('staff.session_extended')).length;
    expect(before).toBe(0);
    for (const text of SQL_TEXTS) {
      const res = await m.send('post', `${SESSION}/extend`, {
        body: {},
        cookie,
        headers: { 'User-Agent': text },
      });
      expect(res.status, text).toBe(200);
    }
    // 1 row for each request, with the text as it was sent. The table and the account are there.
    const events = await w.auditEvents('staff.session_extended');
    expect(events.map((row) => row.device)).toEqual(SQL_TEXTS);
    expect(events.every((row) => row.actor_id === sa1.account.id)).toBe(true);
    const found = await w.central(
      async (client) =>
        (
          await client.query<{ audit: string | null; staff: number }>(
            "select to_regclass('public.audit_event')::text as audit, (select count(*) from public.staff_account)::int as staff",
          )
        ).rows[0],
    );
    expect(found).toEqual({ audit: 'audit_event', staff: 1 });
  });

  it('TC-R1-35-09 (b) a hostile staff cookie gives 401 and the session still works', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const m = await w.m();
    const cookie = await w.login(m, sa1);
    const token = cookie.slice(STAFF_COOKIE.length + 1);
    expect(token).toHaveLength(43);
    expect(await staffSessionKeys(w)).toHaveLength(1);
    const redis = await w.dump();
    for (const value of hostileTokens(token)) {
      const res = await m.send('get', ME, { cookie: `${STAFF_COOKIE}=${value}` });
      expect(res.status, value).toBe(401);
      expectError(res, 401, 'unauthorized');
    }
    expect(await w.dump()).toBe(redis);
    expect((await m.send('get', ME, { cookie })).status).toBe(200);
  });
});
