// The drive list of the candidate group (R1-13): a drive that is not ready, has no version or has
// a changed content is not listed; an error of the database or of Redis gives 500 with no detail.
// The test of the stopped Redis is the last test of the file.
import { describe, expect, it } from 'vitest';
import { eventsOf, expectError } from './account-world.js';
import {
  T1,
  cand,
  codesOf,
  expectNothingWritten,
  list,
  seedVersion,
  setClock,
  useDriveListWorld,
} from './drive-list-world.js';

const world = useDriveListWorld();

const OPEN_T1 = ['kp_cons_2024', 'wbp_cons_2024', 'wbp_si_2024'];
const P1_VALUES = { dob: '1995-06-15', gender: 'male', category: 'UR', state: 'IN-WB' } as const;

describe('the drive list: drives that are not listed, and errors', () => {
  it('TC-R1-13-06 a drive that is not ready, has no version or has a changed content is not listed', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1_VALUES);
    await seedVersion(w, { code: 't_creating', version: 1, state: 'creating' });
    await seedVersion(w, { code: 't_failed', version: 1, state: 'failed' });
    await seedVersion(w, { code: 't_badhash', version: 1 });
    await w.pg.guardOff('prb_central', (client) =>
      client.query(
        "insert into public.drive_database (drive_code, host, port, database_name, state) values ('t_noversion', 'localhost', 5432, 'prb_drive_t_noversion', 'ready')",
      ),
    );
    // As the superuser: 1 character of the content of t_badhash changes.
    await w.central(async (client) => {
      await client.query(
        'alter table drive_config_version disable trigger drive_config_version_insert_only',
      );
      try {
        await client.query(
          'alter table drive_config_version drop constraint if exists drive_config_version_content_hash_check',
        );
        await client.query(
          "update drive_config_version set content = overlay(content placing 'X' from 3 for 1) where drive_code = 't_badhash'",
        );
      } finally {
        await client.query(
          'alter table drive_config_version enable trigger drive_config_version_insert_only',
        );
      }
    });

    const res = await list(c, p1.cookie);
    expect(res.status).toBe(200);
    expect(codesOf(res)).toEqual(OPEN_T1);
    const requestId = res.headers['x-request-id'];
    const lines = eventsOf(c, 'drive_config_unreadable');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      driveCode: 't_badhash',
      code: 'content_hash_mismatch',
      version: 1,
      requestId,
    });
    const text = JSON.stringify(lines[0]);
    for (const part of ['formatVersion', 'eligibility', 'Constable']) {
      expect(text).not.toContain(part);
    }
  });

  it('TC-R1-13-29 an error of the database or of Redis gives 500 with no detail', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1_VALUES);

    // (a) prb_app cannot read drive_database.
    await w.central((client) => client.query('revoke select on drive_database from prb_app'));
    try {
      const res = await list(c, p1.cookie);
      expectError(res, 500, 'internal_error');
      const lines = eventsOf(c, 'drive_list_failed');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({
        accountId: p1.id,
        errorName: 'error',
        errorCode: '42501',
        requestId: res.headers['x-request-id'],
      });
      const line = JSON.stringify(lines[0]);
      for (const part of ['select', 'drive_database', 'MONDAL', '1995-06-15', 'Constable']) {
        expect(res.text).not.toContain(part);
        expect(line).not.toContain(part);
      }
    } finally {
      await w.central((client) => client.query('grant select on drive_database to prb_app'));
    }

    // (b) Redis is stopped.
    await expectNothingWritten(w, async () => {
      await w.ra.stopServer();
      try {
        const res = await list(c, p1.cookie);
        expectError(res, 500, 'internal_error');
        expect(eventsOf(c, 'session_check_failed')).toHaveLength(1);
      } finally {
        await w.ra.startServer();
      }
    });
  });
});
