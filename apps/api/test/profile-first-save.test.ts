// The first save of each section (version 0, no profile row) and 2 identical saves at the same
// time (R1-12, review fix round 1). The second save of the same values loses the version and then
// finds the same values: 200 with no second write.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { P1, eventsOf, type ApiApp } from './account-world.js';
import {
  AA1,
  ADDR1,
  EDU1,
  LANG1,
  PERS1,
  useProfileWorld,
  type ProfileSection,
  type ProfileWorld,
} from './profile-world.js';
import { untilRowWait, withMigrator } from './profile-locks.js';

const world = useProfileWorld();

interface Started {
  c: ApiApp;
  id: string;
  cookie: string;
}

// A1 with no profile row and a session K1 on a new app C.
async function start(w: ProfileWorld): Promise<Started> {
  const account = await w.seedA1();
  const c = await w.c();
  const cookie = await w.login(c, '9876500001', P1);
  return { c, id: account.id, cookie };
}

function versionOf(res: request.Response): number {
  return (res.body as { version: number }).version;
}

// The first save of the section with version 0: 200 with version 1, 1 new row (1 audit_change
// INSERT with the request ID of the event), 1 audit event with the action and 1 log line
// profile_updated changed.
async function firstSave(
  w: ProfileWorld,
  section: ProfileSection,
  body: Record<string, unknown>,
  action: string,
): Promise<{ res: request.Response; event: Record<string, unknown> }> {
  const { c, id, cookie } = await start(w);
  expect(await w.profileRow(id)).toBeUndefined();
  const res = await w.put(section, cookie, { version: 0, ...body });
  expect(res.status).toBe(200);
  expect(versionOf(res)).toBe(1);
  expect(await w.profileRow(id)).toMatchObject({ account_id: id, version: 1 });
  const events = await w.auditEvents(action);
  expect(events).toHaveLength(1);
  const event = events[0] ?? {};
  expect(event).toMatchObject({ action, actor_id: id, object_id: id });
  const changes = await w.auditChanges('candidate_profile');
  expect(changes).toHaveLength(1);
  expect(changes[0]).toMatchObject({ operation: 'INSERT', request_id: event.request_id });
  expect(eventsOf(c, 'profile_updated')).toMatchObject([
    { accountId: id, section, result: 'changed' },
  ]);
  return { res, event };
}

describe('the first save of each section', () => {
  it('TC-R1-12-42 (first save) the address makes the row', async () => {
    const w = world();
    const { res, event } = await firstSave(
      w,
      'address',
      {
        permanent: ADDR1,
        confirmPermanentStateCode: ADDR1.stateCode,
        communicationSameAsPermanent: true,
        communication: null,
      },
      'profile.address_update',
    );
    expect((res.body as { address: { permanent: { line: string } } }).address.permanent.line).toBe(
      ADDR1.line,
    );
    expect((res.body as { completeSections: string[] }).completeSections).toStrictEqual([
      'contact',
      'address',
    ]);
    // R1-93: the first address stores the state of residence too.
    expect(event.old_value).toStrictEqual({
      permanent: null,
      communicationSameAsPermanent: null,
      residenceStateCode: null,
    });
    // The subdivision comes from the police station.
    expect(await w.profileRow(String(event.object_id))).toMatchObject({
      perm_state_code: 'IN-WB',
      perm_subdivision_code: 'TS11',
    });
  });

  it('TC-R1-12-50 (first save) the education makes the row', async () => {
    const w = world();
    const { res } = await firstSave(w, 'education', { items: EDU1 }, 'profile.education_update');
    expect((res.body as { education: unknown[] }).education).toStrictEqual(EDU1);
    expect((res.body as { completeSections: string[] }).completeSections).toStrictEqual([
      'contact',
      'education',
    ]);
  });

  it('TC-R1-12-52 (first save) the languages make the row', async () => {
    const w = world();
    const { res } = await firstSave(w, 'languages', { items: LANG1 }, 'profile.languages_update');
    expect((res.body as { languages: unknown[] }).languages).toStrictEqual(LANG1);
  });

  it('TC-R1-12-53 (first save) the Aadhaar number makes the row', async () => {
    const w = world();
    const { res } = await firstSave(w, 'aadhaar', { aadhaar: AA1 }, 'profile.aadhaar_set');
    expect((res.body as { aadhaar: unknown }).aadhaar).toStrictEqual({ last4: '2346' });
  });
});

describe('2 identical saves at the same time', () => {
  it('TC-R1-12-41 (parallel) both give 200 with 1 write and 1 audit event', async () => {
    const w = world();
    const { c, id, cookie } = await start(w);
    expect((await w.put('personal', cookie, { version: 0, ...PERS1 })).status).toBe(200);
    const body = { version: 1, ...PERS1, fatherName: 'SUBRATA KUMAR MONDAL' };

    const answers = await withMigrator(w, async (holder) => {
      // The row is locked: both saves pass the checks, then wait for the row.
      await holder.query('begin');
      await holder.query('select 1 from candidate_profile where account_id = $1 for update', [id]);
      const saves = [w.put('personal', cookie, body), w.put('personal', cookie, body)];
      await untilRowWait(w, 2);
      await holder.query('commit');
      return Promise.all(saves);
    });

    for (const res of answers) {
      expect(res.status).toBe(200);
      expect(versionOf(res)).toBe(2);
    }
    expect(answers[0]?.body).toStrictEqual(answers[1]?.body);
    expect(await w.profileRow(id)).toMatchObject({
      version: 2,
      father_name: 'SUBRATA KUMAR MONDAL',
    });
    // The first save and 1 of the 2 saves.
    expect(await w.auditEvents('profile.personal_update')).toHaveLength(2);
    expect((await w.auditChanges('candidate_profile')).map((row) => row.operation)).toStrictEqual([
      'INSERT',
      'UPDATE',
    ]);
    const results = eventsOf(c, 'profile_updated').map((line) => line.result);
    // The 2 parallel saves can log in either order.
    expect(results[0]).toBe('changed');
    expect(results.slice(1).sort()).toStrictEqual(['changed', 'unchanged']);
    expect(eventsOf(c, 'profile_conflict')).toEqual([]);
  });
});
