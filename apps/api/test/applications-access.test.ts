// The access checks of "My applications" (R1-23, design 16): the route needs the session of a
// candidate; the account comes only from the session; a staff session and the admin group give no
// row.
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { StaffRuntime } from '../src/staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../src/staff/tokens.js';
import {
  IPA,
  SESSION,
  SESSION_COOKIE,
  UA,
  expectError,
  randomToken,
  type ApiApp,
} from './account-world.js';
import {
  APPLICATIONS,
  NOW,
  apps,
  rows,
  seedSummary,
  useApplicationsWorld,
} from './applications-world.js';
import { bare, expectNothingWritten, setClock } from './drive-list-world.js';

const world = useApplicationsWorld();

const DOB = '1995-06-15';
const STAFF_COOKIE = '__Host-prb_staff';

// The session token of the Cookie header text.
function tokenOf(cookie: string): string {
  const token = cookie.split(';')[0]?.split('=')[1];
  if (token === undefined) throw new Error('no token');
  return token;
}

function expectUnauthorized(res: request.Response, name: string): void {
  expectError(res, 401, 'unauthorized');
  expect(res.headers['cache-control'], name).toBe('no-store');
  for (const text of ['WC000001', 'wbp_', 'kp_']) expect(res.text, name).not.toContain(text);
}

function applicationNos(res: request.Response): (string | null)[] {
  return (res.body as { applications: { applicationNo: string | null }[] }).applications.map(
    (entry) => entry.applicationNo,
  );
}

function get(c: ApiApp, headers: Record<string, string>): Promise<request.Response> {
  let call = request(c.server).get(APPLICATIONS).set('X-Forwarded-For', IPA).set('User-Agent', UA);
  for (const [name, value] of Object.entries(headers)) call = call.set(name, value);
  return call;
}

describe('the access checks of GET /candidate/v1/applications', () => {
  it('TC-R1-23-13 no session gives 401 with no row value', async () => {
    const w = world();
    setClock(w, NOW);
    const c = await w.c();
    const p1 = await bare(w, c, DOB);
    await seedSummary(w, [rows(p1.id, 'other').R1]);
    // (c) A session after "Log out".
    const out = await w.login(c, p1.mobile, p1.password);
    expect((await c.send('delete', SESSION, { cookie: out })).status).toBe(204);
    await expectNothingWritten(w, async () => {
      expectUnauthorized(await apps(c, undefined), '(a) no cookie');
      expectUnauthorized(
        await apps(c, `${SESSION_COOKIE}=${randomToken()}`),
        '(b) a token that Redis does not know',
      );
      expectUnauthorized(await apps(c, out), '(c) after log out');
      expectUnauthorized(
        await get(c, { Authorization: `Bearer ${tokenOf(p1.cookie)}` }),
        '(d) Authorization: Bearer',
      );
      // (e) The session of P1 after its idle end.
      setClock(w, new Date(Date.parse(NOW) + 1801_000).toISOString());
      expectUnauthorized(await apps(c, p1.cookie), '(e) idle');
    });
  });

  it('TC-R1-23-14 the account comes only from the session', async () => {
    const w = world();
    setClock(w, NOW);
    const c = await w.c();
    const p1 = await bare(w, c, DOB);
    const p3 = await bare(w, c, DOB);
    const r = rows(p1.id, p3.id);
    await seedSummary(w, [r.R1, r.R4]);
    for (const res of [
      await c.send('get', `${APPLICATIONS}?candidateId=${p3.id}`, { cookie: p1.cookie }),
      await get(c, { Cookie: p1.cookie, 'X-Candidate-Id': p3.id }),
    ]) {
      expect(res.status, res.text).toBe(200);
      expect(applicationNos(res)).toStrictEqual(['WC000001']);
      expect(res.text).not.toContain('WC000002');
    }
  });

  it('TC-R1-23-15 a staff session gives 401', async () => {
    const w = world();
    setClock(w, NOW);
    const c = await w.c();
    const p1 = await bare(w, c, DOB);
    await seedSummary(w, [rows(p1.id, 'other').R1]);
    const m = await w.m();
    const { sessions } = m.app.get<StaffRuntime>(STAFF_RUNTIME, { strict: false });
    const staffId = randomUUID();
    const staff = await sessions.create(staffId, await sessions.generation(staffId));
    if (staff === undefined) throw new Error('no staff session');
    const res = await apps(c, `${STAFF_COOKIE}=${staff.token}`);
    expectError(res, 401, 'unauthorized');
    expect(res.text).not.toContain('WC000001');
    // The admin group has no such route.
    const admin = await apps(m, p1.cookie);
    expectError(admin, 404, 'not_found');
    expect(admin.text).not.toContain('WC000001');
  });
});
