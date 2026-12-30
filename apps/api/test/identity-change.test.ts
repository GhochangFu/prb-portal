// The change of the name and the date of birth in the personal details (R1-152, owner decision
// after the demonstration of 2026-12-29): possible until the first submitted application of the
// account in any drive. The source of truth is the drive databases. A change and a submit at the
// same moment run one after the other (the advisory lock 7273 of the account in each drive).
import { driveDb, withAdmin } from '@prb/test-world';
import type pg from 'pg';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { eventsOf, expectError, type ApiApp, type Row } from './account-world.js';
import { untilRowWait } from './profile-locks.js';
import {
  expectFieldErrors,
  expectNoChange,
  logValues,
  type ProfileWorld,
} from './profile-world.js';
import {
  B0,
  P1,
  T1,
  applicationOf,
  cand,
  digestOf,
  draftD4,
  readDraft,
  setClock,
  start,
  submit,
  useSubmitWorld,
  type Cand,
} from './submit-world.js';

const world = useSubmitWorld();

const CENTRAL = 'prb_central';
const DBW = 'wbp_cons_2024';
const OTHER = 'wbp_si_2024';
const NAME = 'ANANYA MITRA';
const DOB = '1996-07-20';
const OLD = { name: 'ANANYA MONDAL', dateOfBirth: '1995-06-15' };

async function setup(): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  setClock(w, T1);
  return { w, c: await w.c() };
}

interface View {
  version: number;
  personal: Row;
}

async function profileOf(w: ProfileWorld, cookie: string): Promise<View> {
  const res = await w.getProfile(cookie);
  expect(res.status, res.text).toBe(200);
  return res.body as View;
}

/** The body of the personal section with the stored values and the changes. */
function bodyOf(view: View, changes: Row = {}): Row {
  const rest = Object.fromEntries(
    Object.entries(view.personal).filter(([key]) => key !== 'name' && key !== 'dateOfBirth'),
  );
  return { version: view.version, ...rest, ...changes };
}

async function change(w: ProfileWorld, cookie: string, changes: Row): Promise<request.Response> {
  return w.put('personal', cookie, bodyOf(await profileOf(w, cookie), changes));
}

async function identityOf(w: ProfileWorld, id: string): Promise<Row> {
  return w.central(async (client) => {
    const result = await client.query<Row>(
      'select name, date_of_birth::text as "dateOfBirth" from candidate_account where id = $1',
      [id],
    );
    return result.rows[0] ?? {};
  });
}

/** The events of the profile and of the account, oldest first. */
async function auditOf(w: ProfileWorld, id: string): Promise<Row[]> {
  return w.central(async (client) => {
    const result = await client.query<Row>(
      "select action, object_type, actor_role, old_value, new_value from audit_event where object_id = $1 and action in ('account.identity_change', 'profile.personal_update') order by id",
      [id],
    );
    return result.rows;
  });
}

/** Runs fn while a superuser holds the lock that `take` takes in the database. */
async function holding(
  w: ProfileWorld,
  database: string,
  take: (client: pg.Client) => Promise<unknown>,
  fn: (release: () => Promise<void>) => Promise<void>,
): Promise<void> {
  await withAdmin(w.pg, database, async (client) => {
    await client.query('begin');
    await take(client);
    let open = true;
    const release = async (): Promise<void> => {
      if (open) await client.query('commit');
      open = false;
    };
    try {
      await fn(release);
    } finally {
      await release();
    }
  });
}

/** The sessions with the lock 7273 in the drive database that wait, or that hold it. */
async function keysOf(w: ProfileWorld, code: string, granted: boolean): Promise<number> {
  return withAdmin(w.pg, driveDb(code), async (client: pg.Client) => {
    const result = await client.query<{ n: number }>(
      "select count(*)::int as n from pg_locks l join pg_database d on d.oid = l.database where d.datname = current_database() and l.locktype = 'advisory' and l.classid = 7273 and l.granted = $1",
      [granted],
    );
    return result.rows[0]?.n ?? 0;
  });
}

async function untilKey(w: ProfileWorld, code: string, granted: boolean): Promise<void> {
  const end = Date.now() + 4000;
  while ((await keysOf(w, code, granted)) === 0) {
    if (Date.now() > end) throw new Error(`no lock 7273 (granted ${String(granted)})`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function withPort(w: ProfileWorld, port: number, fn: () => Promise<void>): Promise<void> {
  const set = (value: number): Promise<number> =>
    w.pg.guardOff(CENTRAL, async (client) => {
      const before = await client.query<{ port: number }>(
        'select port from public.drive_database where drive_code = $1',
        [OTHER],
      );
      await client.query('update public.drive_database set port = $2 where drive_code = $1', [
        OTHER,
        value,
      ]);
      return before.rows[0]?.port ?? 0;
    });
  const before = await set(port);
  try {
    await fn();
  } finally {
    await set(before);
  }
}

async function submitted(w: ProfileWorld, c: ApiApp): Promise<Cand & { version: number }> {
  const made = await draftD4(w, c, P1);
  const res = await submit(c, made.cookie, DBW, B0(made.version));
  expect(res.status, res.text).toBe(200);
  return made;
}

describe('the change of the name and the date of birth', () => {
  it('TC-R1-152-04 a candidate with no application changes both, with the other values', async () => {
    const { w, c } = await setup();
    const p1 = await cand(w, c, P1);
    const before = await profileOf(w, p1.cookie);
    const res = await change(w, p1.cookie, {
      name: '  ananya   mitra ',
      dateOfBirth: DOB,
      motherName: 'MITA MITRA',
    });
    expect(res.status, res.text).toBe(200);
    const view = res.body as View;
    expect(view.version).toBe(before.version + 1);
    expect(view.personal).toMatchObject({ name: NAME, dateOfBirth: DOB, motherName: 'MITA MITRA' });
    expect(await profileOf(w, p1.cookie)).toEqual(res.body);
    expect(await identityOf(w, p1.id)).toEqual({ name: NAME, dateOfBirth: DOB });
  });

  it('TC-R1-152-05 the rules of the sign-up apply, with the errors of the other fields', async () => {
    const { w, c } = await setup();
    const p1 = await cand(w, c, P1);
    await expectNoChange(w, p1.id, async () => {
      expectFieldErrors(await change(w, p1.cookie, { name: 'ANANYA 2' }), [
        { path: 'name', code: 'name_invalid' },
      ]);
      expectFieldErrors(await change(w, p1.cookie, { name: '  ', dateOfBirth: '' }), [
        { path: 'name', code: 'required' },
        { path: 'dateOfBirth', code: 'required' },
      ]);
      for (const day of ['2015-01-01', '1995-02-30', '1899-12-31', '15/06/1995']) {
        expectFieldErrors(await change(w, p1.cookie, { dateOfBirth: day }), [
          { path: 'dateOfBirth', code: 'date_of_birth_invalid' },
        ]);
      }
      expectFieldErrors(await change(w, p1.cookie, { name: 'ANANYA 2', fatherName: '' }), [
        { path: 'name', code: 'name_invalid' },
        { path: 'fatherName', code: 'required' },
      ]);
      const wrong = await change(w, p1.cookie, { name: 7 });
      expectError(wrong, 400, 'bad_request');
    });
    expect(await identityOf(w, p1.id)).toEqual(OLD);
  });

  it('TC-R1-152-06 no key, or the stored values, reads no drive and is no change of the identity', async () => {
    const { w, c } = await setup();
    const p1 = await submitted(w, c);
    await withPort(w, 1, async () => {
      const first = await change(w, p1.cookie, { motherName: 'MITA A MONDAL' });
      expect(first.status, first.text).toBe(200);
      const same = await change(w, p1.cookie, { ...OLD, motherName: 'MITA B MONDAL' });
      expect(same.status, same.text).toBe(200);
      const repeated = await change(w, p1.cookie, OLD);
      expect(repeated.status, repeated.text).toBe(200);
    });
    expect((await auditOf(w, p1.id)).map((row) => row.action)).not.toContain(
      'account.identity_change',
    );
    expect(await identityOf(w, p1.id)).toEqual(OLD);
  });

  it('TC-R1-152-07 a submitted application in any drive refuses the change, also with no summary row', async () => {
    const { w, c } = await setup();
    const p1 = await submitted(w, c);
    const other = await start(c, p1.cookie, OTHER);
    expect(other.status, other.text).toBe(201);
    const summary = await w.central((client) => client.query('select 1 from candidate_summary'));
    expect(summary.rowCount).toBe(0);
    await expectNoChange(w, p1.id, async () => {
      const res = await change(w, p1.cookie, { name: NAME, motherName: 'MITA A MONDAL' });
      expectError(res, 409, 'identity_locked');
    });
    expect(await identityOf(w, p1.id)).toEqual(OLD);
  });

  it('TC-R1-152-08 a held and a cancelled application refuse the change too', async () => {
    const { w, c } = await setup();
    const p1 = await submitted(w, c);
    for (const state of ['held', 'cancelled']) {
      await withAdmin(w.pg, driveDb(DBW), async (client) => {
        await client.query('set session_replication_role = replica');
        await client.query('update public.application set state = $1', [state]);
      });
      expectError(await change(w, p1.cookie, { dateOfBirth: DOB }), 409, 'identity_locked');
    }
  });

  it('TC-R1-152-09 a draft does not refuse the change', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c, P1);
    const res = await change(w, p1.cookie, { name: NAME });
    expect(res.status, res.text).toBe(200);
  });

  it('TC-R1-152-10 a submit that starts during the change waits, then gives profile_changed', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c, P1);
    const checklistDigest = await digestOf(c, p1.cookie, DBW);
    const take = (client: pg.Client): Promise<unknown> =>
      client.query('select 1 from public.candidate_profile where account_id = $1 for update', [
        p1.id,
      ]);
    await holding(w, CENTRAL, take, async (release) => {
      const changed = change(w, p1.cookie, { name: NAME });
      await untilRowWait(w);
      const sent = submit(c, p1.cookie, DBW, { ...B0(p1.version), checklistDigest });
      await untilKey(w, DBW, false);
      await release();
      const [first, second] = await Promise.all([changed, sent]);
      expect(first.status, first.text).toBe(200);
      expectError(second, 409, 'profile_changed');
    });
    expect(await applicationOf(w, DBW, p1.id)).toBeUndefined();
    expect(await identityOf(w, p1.id)).toMatchObject({ name: NAME });
  });

  it('TC-R1-152-11 a change that starts during the submit waits, then gives identity_locked', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c, P1);
    const checklistDigest = await digestOf(c, p1.cookie, DBW);
    const take = (client: pg.Client): Promise<unknown> =>
      client.query('select 1 from public.application_draft where candidate_id = $1 for update', [
        p1.id,
      ]);
    await holding(w, driveDb(DBW), take, async (release) => {
      const sent = submit(c, p1.cookie, DBW, { ...B0(p1.version), checklistDigest });
      await untilKey(w, DBW, true);
      const changed = change(w, p1.cookie, { name: NAME });
      await untilKey(w, DBW, false);
      await release();
      const [first, second] = await Promise.all([sent, changed]);
      expect(first.status, first.text).toBe(200);
      expectError(second, 409, 'identity_locked');
    });
    const row = await applicationOf(w, DBW, p1.id);
    expect((row?.profile_snapshot as { personal: Row }).personal).toMatchObject(OLD);
    expect(await identityOf(w, p1.id)).toEqual(OLD);
  });

  it('TC-R1-152-12 a change and a submit together: the snapshot and the account never differ', async () => {
    const { w, c } = await setup();
    for (let run = 0; run < 20; run += 1) {
      const p1 = await draftD4(w, c, P1);
      const body = { ...B0(p1.version), checklistDigest: await digestOf(c, p1.cookie, DBW) };
      const input = bodyOf(await profileOf(w, p1.cookie), { name: NAME });
      const [changed, sent] = await Promise.all([
        w.put('personal', p1.cookie, input),
        submit(c, p1.cookie, DBW, body),
      ]);
      const row = await applicationOf(w, DBW, p1.id);
      if (changed.status === 200) {
        expectError(sent, 409, 'profile_changed');
        expect(row).toBeUndefined();
      } else {
        expectError(changed, 409, 'identity_locked');
        expect(sent.status, sent.text).toBe(200);
        expect((row?.profile_snapshot as { personal: Row }).personal).toMatchObject(OLD);
        expect(await identityOf(w, p1.id)).toEqual(OLD);
      }
    }
  }, 300_000);

  it('TC-R1-152-13 of 2 changes at the same moment 1 wins; the same change 2 times is 1 change', async () => {
    const { w, c } = await setup();
    const p1 = await cand(w, c, P1);
    const view = await profileOf(w, p1.cookie);
    const put = (name: string): Promise<request.Response> =>
      w.put('personal', p1.cookie, bodyOf(view, { name }));
    const answers = await Promise.all([put(NAME), put('ANANYA SEN')]);
    expect(answers.map((res) => res.status).sort()).toEqual([200, 409]);
    const lost = answers.find((res) => res.status === 409);
    if (lost !== undefined) expectError(lost, 409, 'profile_changed');
    const identity = (): Promise<Row[]> =>
      auditOf(w, p1.id).then((rows) =>
        rows.filter((row) => row.action === 'account.identity_change'),
      );
    expect(await identity()).toHaveLength(1);

    const next = bodyOf(await profileOf(w, p1.cookie), { name: 'ANANYA PAUL' });
    const same = await Promise.all([
      w.put('personal', p1.cookie, next),
      w.put('personal', p1.cookie, next),
    ]);
    expect(same.map((res) => res.status)).toEqual([200, 200]);
    expect(await identity()).toHaveLength(2);
  });

  it('TC-R1-152-14 a drive that does not answer, or that is locked too long, refuses only the change of the identity', async () => {
    const { w, c } = await setup();
    const p1 = await cand(w, c, P1);
    await withPort(w, 1, async () => {
      const fresh = await w.c();
      await expectNoChange(w, p1.id, async () => {
        const res = await change(w, p1.cookie, { name: NAME });
        expectError(res, 503, 'drive_unavailable');
        expect(res.headers['retry-after']).toBe('30');
      });
      expect(eventsOf(fresh, 'profile_update_failed')).toHaveLength(0);
      const other = await change(w, p1.cookie, { motherName: 'MITA A MONDAL' });
      expect(other.status, other.text).toBe(200);
    });
    // A new app: the pool of the first one keeps the address of the drive.
    await w.c();
    const take = (client: pg.Client): Promise<unknown> =>
      client.query('select pg_advisory_xact_lock(7273, hashtext($1))', [p1.id]);
    await holding(w, driveDb(DBW), take, async () => {
      const res = await change(w, p1.cookie, { name: NAME });
      expectError(res, 503, 'drive_unavailable');
    });
    expect(await identityOf(w, p1.id)).toEqual(OLD);
    expect((await change(w, p1.cookie, { name: NAME })).status).toBe(200);
  });

  it('TC-R1-152-15 a drive that is not ready is not read', async () => {
    const { w, c } = await setup();
    const p1 = await cand(w, c, P1);
    await w.pg.guardOff(CENTRAL, async (client) => {
      await client.query(
        "insert into public.drive_database (drive_code, host, port, database_name, state) values ('t_new', '127.0.0.1', 1, 'prb_drive_t_new', 'creating'), ('t_bad', '127.0.0.1', 1, 'prb_drive_t_bad', 'failed')",
      );
    });
    try {
      const res = await change(w, p1.cookie, { name: NAME });
      expect(res.status, res.text).toBe(200);
    } finally {
      await w.pg.guardOff(CENTRAL, (client) =>
        client.query("delete from public.drive_database where drive_code in ('t_new', 't_bad')"),
      );
    }
  });

  it('TC-R1-152-16 1 audit event has the old and the new values', async () => {
    const { w, c } = await setup();
    const p1 = await cand(w, c, P1);
    const before = (await auditOf(w, p1.id)).length;
    await change(w, p1.cookie, { motherName: 'MITA A MONDAL' });
    await change(w, p1.cookie, { name: NAME, dateOfBirth: DOB, motherName: 'MITA B MONDAL' });
    const rows = (await auditOf(w, p1.id)).slice(before);
    expect(rows).toEqual([
      {
        action: 'profile.personal_update',
        object_type: 'candidate_profile',
        actor_role: 'candidate',
        old_value: { motherName: 'MITA MONDAL' },
        new_value: { motherName: 'MITA A MONDAL' },
      },
      {
        action: 'account.identity_change',
        object_type: 'candidate_account',
        actor_role: 'candidate',
        old_value: { ...OLD, motherName: 'MITA A MONDAL' },
        new_value: { name: NAME, dateOfBirth: DOB, motherName: 'MITA B MONDAL' },
      },
    ]);
    const changes = await w.central((client) =>
      client.query<Row>(
        "select table_name from audit_change where request_id = (select request_id from audit_event where action = 'account.identity_change' and object_id = $1) order by table_name",
        [p1.id],
      ),
    );
    expect(changes.rows.map((row) => row.table_name)).toEqual([
      'candidate_account',
      'candidate_profile',
      'duplicate_check_work',
      'duplicate_check_work',
    ]);
  });

  it('TC-R1-152-17 no log line has a name or a date of birth', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c, P1);
    const status = async (changes: Row): Promise<number> =>
      (await change(w, p1.cookie, changes)).status;
    expect(await status({ name: NAME, dateOfBirth: DOB })).toBe(200);
    expect(await status({ dateOfBirth: OLD.dateOfBirth })).toBe(200);
    expect(await status({ name: 'ANANYA 2' })).toBe(422);
    const broken = await w.c();
    await withPort(w, 1, async () => {
      expect(await status({ name: 'ANANYA SEN' })).toBe(503);
    });
    const fresh = await w.c();
    const take = (client: pg.Client): Promise<unknown> =>
      client.query('select pg_advisory_xact_lock(7273, hashtext($1))', [p1.id]);
    await holding(w, driveDb(DBW), take, async () => {
      expect(await status({ name: 'ANANYA SEN' })).toBe(503);
    });
    const { version } = (await readDraft(c, p1.cookie, DBW)).body as { version: number };
    const sent = await submit(c, p1.cookie, DBW, B0(version));
    expect(sent.status, sent.text).toBe(200);
    expect(await status({ name: 'ANANYA SEN' })).toBe(409);
    const values = logValues([c, broken, fresh]).join('\n');
    for (const text of ['ANANYA', 'MONDAL', 'MITRA', 'SEN', DOB, OLD.dateOfBirth]) {
      expect(values).not.toContain(text);
    }
  });

  it('TC-R1-152-19 a draft shows the new date and its result, and the old checklist is refused', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c, P1);
    const checklistDigest = await digestOf(c, p1.cookie, DBW);
    setClock(w, '2024-03-10T06:40:00.000Z');
    expect((await change(w, p1.cookie, { dateOfBirth: '1980-01-01' })).status).toBe(200);
    const view = (await readDraft(c, p1.cookie, DBW)).body as {
      profileChanged?: boolean;
      values: Row;
      sections: { id: string; state: string }[];
      eligibility: { rules: { ruleId: string; outcome: string }[] };
    };
    expect(view.profileChanged).toBe(true);
    expect(view.values.birth_date).toBe('1980-01-01');
    expect(view.eligibility.rules.find((rule) => rule.ruleId === 'age')?.outcome).toBe(
      'does_not_meet',
    );
    expect(view.sections.some((section) => section.state === 'incomplete')).toBe(true);
    const sent = await submit(c, p1.cookie, DBW, { ...B0(p1.version), checklistDigest });
    expectError(sent, 409, 'profile_changed');
  });

  it('TC-R1-152-25 an old version comes before the drives', async () => {
    const { w, c } = await setup();
    const p1 = await submitted(w, c);
    const view = await profileOf(w, p1.cookie);
    const old = bodyOf({ ...view, version: view.version - 1 }, { name: NAME });
    expectError(await w.put('personal', p1.cookie, old), 409, 'profile_changed');
    await withPort(w, 1, async () => {
      expectError(await w.put('personal', p1.cookie, old), 409, 'profile_changed');
    });
  });

  it('TC-R1-152-26 a staff lock that comes during the change stops it', async () => {
    const { w, c } = await setup();
    const p1 = await cand(w, c, P1);
    const before = await auditOf(w, p1.id);
    const take = (client: pg.Client): Promise<unknown> =>
      client.query('select 1 from public.candidate_profile where account_id = $1 for update', [
        p1.id,
      ]);
    await holding(w, CENTRAL, take, async (release) => {
      const changed = change(w, p1.cookie, { name: NAME });
      await untilRowWait(w);
      await w.pg.guardOff(CENTRAL, async (client) => {
        await client.query('set session_replication_role = replica');
        await client.query(
          "update public.candidate_account set staff_locked_at = now(), staff_locked_by = $1, staff_lock_reason = 'False contact change', staff_access_ended_at = now() where id = $1",
          [p1.id],
        );
      });
      await release();
      expectError(await changed, 409, 'profile_changed');
    });
    expect(await identityOf(w, p1.id)).toEqual(OLD);
    expect(await auditOf(w, p1.id)).toEqual(before);
  });
});
