// R1-87: the candidate endpoints that show the area value need a candidate session (no other
// permission), and a request can never set the area value (query, header or body).
import type { DraftView } from '@prb/application';
import { describe, expect, it } from 'vitest';
import { ADDR_PLAIN, EFR, areaCand, efrDrive, seedAreaMasters } from './area-world.js';
import { SESSION_COOKIE } from './account-world.js';
import { APP, SECTION, call } from './draft-world.js';
import { DRIVES } from './drive-list-world.js';
import type { ProfileWorld } from './profile-world.js';
import { T1, setClock, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

async function setup(): Promise<ProfileWorld> {
  const w = world();
  setClock(w, T1);
  await seedAreaMasters(w);
  await efrDrive(w);
  return w;
}

describe('R1-87 the session and the request values', () => {
  it('TC-R1-87-66 no session, a wrong session and an expired session give 401', async () => {
    const w = await setup();
    const c = await w.c();
    const plain = await areaCand(w, c, ADDR_PLAIN);
    const cookies: (string | undefined)[] = [undefined, `${SESSION_COOKIE}=wrong`];
    const calls = (cookie: string | undefined) => [
      call(c, 'get', DRIVES, cookie === undefined ? {} : { cookie }),
      call(c, 'post', APP(EFR), { ...(cookie === undefined ? {} : { cookie }), body: {} }),
      call(c, 'put', SECTION(EFR, 'personal'), {
        ...(cookie === undefined ? {} : { cookie }),
        body: { version: 1, values: { hill_area: true } },
      }),
    ];
    const answers = [];
    for (const cookie of cookies) answers.push(...(await Promise.all(calls(cookie))));
    // The session of the account after its idle end (SESSION_IDLE_SECONDS 1800).
    setClock(w, new Date(Date.parse(T1) + 1801_000).toISOString());
    answers.push(...(await Promise.all(calls(plain.cookie))));
    for (const res of answers) {
      expect(res.status, res.text).toBe(401);
      expect((res.body as { error: string }).error).toBe('unauthorized');
      for (const text of ['bengali_required', 'Darjeeling', 'hill_area']) {
        expect(res.text).not.toContain(text);
      }
    }
  });

  it('TC-R1-87-67 a query, a header or a body never sets the area value', async () => {
    const w = await setup();
    const c = await w.c();
    const plain = await areaCand(w, c, ADDR_PLAIN);
    const plainList = await call(c, 'get', DRIVES, { cookie: plain.cookie });
    const withQuery = await call(c, 'get', `${DRIVES}?subdivision=55&hill_area=true`, {
      cookie: plain.cookie,
    });
    expect(withQuery.status, withQuery.text).toBe(200);
    expect(withQuery.body).toStrictEqual(plainList.body);
    const res = await call(c, 'post', APP(EFR), {
      cookie: plain.cookie,
      body: {},
      headers: { 'X-Forwarded-For': '1.2.3.4' },
    });
    expect(res.status, res.text).toBe(201);
    expect((res.body as DraftView).values.hill_area).toBe(false);
  });
});
