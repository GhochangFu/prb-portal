// The cross checks of the profile (R1-12, Task 14): a contact change of R1-06 shows in the profile
// and does not change the profile row; a profile change does not change a submitted application
// of a drive or the central summary; a change by SQL is in the audit log with the database user.
import { checkAuditChain, type AuditTable } from '@prb/audit';
import { createDriveDatabase } from '@prb/db';
import { MIGRATOR, withAdmin, withLogin } from '@prb/test-world';
import type pg from 'pg';
import { describe, expect, it } from 'vitest';
import { P1, SESSION_COOKIE, sessionTokenOf } from './account-world.js';
import { CONTACT_CHANGE, contactToken, sendOf } from './account-flows.js';
import { ADDR1, PERS1, useProfileWorld, type ProfileWorld } from './profile-world.js';

const world = useProfileWorld();

const CENTRAL = 'prb_central';
const DRIVE = 'prb_drive_t1';
const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
// The resend cooldown of a recipient is 60 s: each OTP request is 61 s after the last.
const STEP_SECONDS = 61;
// The JSON text of the application rows of the drive t1.
async function applicationJson(w: ProfileWorld): Promise<string> {
  return withAdmin(w.pg, DRIVE, async (client) => {
    const result = await client.query<{ rows: unknown }>(
      "select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') as rows from public.application t",
    );
    return JSON.stringify(result.rows[0]?.rows);
  });
}

// The JSON text of the rows of the candidate summary tables of prb_central.
async function summaryJson(w: ProfileWorld): Promise<string> {
  return withAdmin(w.pg, CENTRAL, async (client) => {
    const result = await client.query(
      "select (select coalesce(jsonb_agg(to_jsonb(t) order by t.drive_code, t.application_id), '[]') from public.candidate_summary t) as summary, (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from public.drive_statistic t) as statistic, (select coalesce(jsonb_agg(to_jsonb(t) order by t.drive_code), '[]') from public.drive_statistic_run t) as run",
    );
    return JSON.stringify(result.rows[0]);
  });
}

// The counts of audit_event, audit_change and summary_outbox of each drive database.
async function driveCounts(w: ProfileWorld): Promise<Record<string, unknown>> {
  const names = await withAdmin(w.pg, 'postgres', async (client) => {
    const result = await client.query<{ datname: string }>(
      "select datname from pg_database where datname like 'prb\\_drive\\_%' order by datname",
    );
    return result.rows.map((row) => row.datname);
  });
  const all: Record<string, unknown> = {};
  for (const name of names) {
    all[name] = await withAdmin(w.pg, name, async (client) => {
      const result = await client.query(
        'select (select count(*) from public.audit_event)::int as event, (select count(*) from public.audit_change)::int as change, (select count(*) from public.summary_outbox)::int as outbox',
      );
      return result.rows[0] as unknown;
    });
  }
  return all;
}

// Runs fn as prb_migrator on the database in 1 transaction with prb.actor_id dba-test and
// prb.reason test.
async function asMigrator(
  w: ProfileWorld,
  database: string,
  fn: (client: pg.Client) => Promise<unknown>,
): Promise<void> {
  await withLogin(w.pg, MIGRATOR, database, async (client: pg.Client) => {
    await client.query('begin');
    await client.query(
      "select set_config('prb.actor_id', 'dba-test', true), set_config('prb.reason', 'test', true)",
    );
    await fn(client);
    await client.query('commit');
  });
}

describe('the cross checks of the profile', () => {
  it('TC-R1-12-26 a contact change of R1-06 shows in the profile and does not change the row', async () => {
    const w = world();
    const a1 = await w.seedA1();
    await w.startW();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    await w.full(k1);
    const rowBefore = JSON.stringify(await w.profileRow(a1.id));
    expect((await w.profileRow(a1.id))?.version).toBe(5);
    const changesBefore = (await w.auditChanges('candidate_profile')).length;

    // The change of the mobile number with the 2 OTPs of R1-06.
    let seconds = 0;
    const tick = () => {
      seconds += STEP_SECONDS;
      w.at(seconds);
    };
    const send = sendOf(c);
    const sms = { channel: 'sms', newValue: '9876500004' } as const;
    const oldToken = await contactToken(
      w,
      send,
      k1,
      { ...sms, target: 'old', to: '9876500001' },
      tick,
    );
    const newToken = await contactToken(
      w,
      send,
      k1,
      { ...sms, target: 'new', to: '9876500004', oldToken },
      tick,
    );
    const done = await c.send('post', CONTACT_CHANGE, {
      cookie: k1,
      body: { ...sms, oldToken, newToken },
    });
    expect(done.status).toBe(204);
    const next = `${SESSION_COOKIE}=${sessionTokenOf(done)}`;

    const res = await w.getProfile(next);
    expect(res.status).toBe(200);
    expect((res.body as { contact: { mobile: string } }).contact.mobile).toBe('9876500004');
    expect((res.body as { version: number }).version).toBe(5);
    expect(JSON.stringify(await w.profileRow(a1.id))).toBe(rowBefore);
    expect(await w.auditChanges('candidate_profile')).toHaveLength(changesBefore);
  });

  it('TC-R1-12-62 a profile change does not change a submitted application of a drive', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    await w.full(k1);

    // The drive database with the drive creation of @prb/db (the function of cli create-drive).
    await createDriveDatabase({ code: 't1' }, { url: w.pg.migratorUrl });
    await asMigrator(w, DRIVE, (client) =>
      client.query(
        "insert into public.application (application_no, name, dob, extra_fields) values ('WBPRB/CON/26/0000001', 'ANANYA MONDAL', '2003-08-14', $1::jsonb)",
        [JSON.stringify({ fatherName: 'SUBRATA MONDAL', permPoliceStationCode: 'TP111' })],
      ),
    );
    // The summary row of the application in prb_central (as the summary copy writes it).
    await asMigrator(w, CENTRAL, (client) =>
      client.query(
        "insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, changed_at, version) values ('t1', 1, $1, 'WBPRB/CON/26/0000001', 'submitted', now(), 1)",
        [a1.id],
      ),
    );

    const applicationBefore = await applicationJson(w);
    const drivesBefore = await driveCounts(w);
    const summaryBefore = await summaryJson(w);
    const centralBefore = await w.auditCounts();
    expect(applicationBefore).toContain('WBPRB/CON/26/0000001');
    expect(summaryBefore).toContain('WBPRB/CON/26/0000001');

    const answers = [
      await w.put('personal', k1, { version: 5, ...PERS1, fatherName: 'SUBRATA KUMAR MONDAL' }),
      await w.put('address', k1, {
        version: 6,
        permanent: { ...ADDR1, policeStationCode: 'TP112' },
        confirmPermanentStateCode: ADDR1.stateCode,
        communicationSameAsPermanent: true,
        communication: null,
      }),
      await w.put('aadhaar', k1, { version: 7, aadhaar: '9876 5432 1012' }),
    ];
    expect(answers.map((res) => res.status)).toStrictEqual([200, 200, 200]);

    expect(await applicationJson(w)).toBe(applicationBefore);
    expect(await driveCounts(w)).toStrictEqual(drivesBefore);
    expect(Object.keys(drivesBefore)).toContain(DRIVE);
    expect(await summaryJson(w)).toBe(summaryBefore);
    // The new audit rows are in prb_central: 3 events, 3 changes of candidate_profile and 1
    // INSERT of the work item of the duplicate check (R1-08: the new father's name).
    const centralAfter = await w.auditCounts();
    expect(centralAfter.event - centralBefore.event).toBe(3);
    expect(centralAfter.change - centralBefore.change).toBe(4);
  });

  it('TC-R1-12-63 a change with SQL is in the audit log with the database user', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    await w.full(k1);
    // The work items of the duplicate check (R1-08) are not part of this test.
    const changesOfTest = async () =>
      (await w.auditChanges()).filter((row) => row.table_name !== 'duplicate_check_work');
    const before = (await changesOfTest()).length;

    await asMigrator(w, CENTRAL, (client) =>
      client.query(
        "update public.candidate_profile set father_name = 'SUBRATA K MONDAL' where account_id = $1::uuid",
        [a1.id],
      ),
    );
    await asMigrator(w, CENTRAL, (client) =>
      client.query(
        "update public.police_station set name_en = 'Asansol North' where code = 'TP111'",
        [],
      ),
    );

    const changes = (await changesOfTest()).slice(before);
    expect(changes).toHaveLength(2);
    const [profile, station] = changes as {
      table_name: string;
      operation: string;
      db_user: string;
      old_row: Record<string, unknown>;
      new_row: Record<string, unknown>;
    }[];
    expect(profile).toMatchObject({
      table_name: 'candidate_profile',
      operation: 'UPDATE',
      db_user: 'prb_migrator',
    });
    expect(profile?.old_row.father_name).toBe('SUBRATA MONDAL');
    expect(profile?.new_row.father_name).toBe('SUBRATA K MONDAL');
    const same = { redacted: true, changed: false };
    expect(profile?.old_row.aadhaar_ciphertext).toStrictEqual(same);
    expect(profile?.new_row.aadhaar_ciphertext).toStrictEqual(same);
    expect(station).toMatchObject({
      table_name: 'police_station',
      operation: 'UPDATE',
      db_user: 'prb_migrator',
    });
    expect(station?.old_row.name_en).toBe('Asansol (North)');
    expect(station?.new_row.name_en).toBe('Asansol North');

    await w.pg.link();
    for (const table of TABLES) {
      const result = await checkAuditChain({ url: w.pg.appUrl, database: CENTRAL, table });
      expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
    }
  });
});
