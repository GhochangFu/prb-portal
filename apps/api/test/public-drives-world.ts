// The values and the helpers of the tests of the public read route of the published drives
// (R1-97). The world is the drive list world of R1-13 (D4 published, version 1). See "Fixed values
// of the tests" in the test-case file.
import { seedPublishStaff } from '@prb/drive-config/test-support';
import type { PublicDrive, PublicDrivesResponse } from '@prb/eligibility';
import request from 'supertest';
import { UA, type ApiApp } from './account-world.js';
import { driveJson, publishDb, seedVersion } from './drive-list-world.js';
import type { ProfileWorld } from './profile-world.js';

export const PUB = '/candidate/v1/public/drives';

// The clocks of the test-case file.
export const C0 = '2025-01-01T06:30:00.000Z';
export const C0U = '2024-02-20T06:30:00.000Z';
export const C1U = '2024-03-03T06:30:00.000Z';
export const C3 = '2024-03-10T06:30:00.000Z';
export const C2 = '2024-04-01T06:30:00.000Z';
export const C1 = '2024-04-06T06:30:00.000Z';
/** The last millisecond of kp_cons_2024. */
export const LAST = '2024-03-29T18:29:59.999Z';
/** kp_cons_2024 is closed. */
export const END = '2024-03-29T18:30:00.000Z';

export const OPEN_C3 = ['kp_cons_2024', 'wbp_cons_2024', 'wbp_si_2024'];

/** The ISO text of a time some seconds later. */
export function later(iso: string, seconds: number): string {
  return new Date(Date.parse(iso) + seconds * 1000).toISOString();
}

/** `GET PUB` as a visitor: no cookie and no Origin. */
export function pub(
  c: ApiApp,
  options: { cookie?: string; ip?: string } = {},
): Promise<request.Response> {
  return c.send('get', PUB, { origin: null, ...options });
}

/** `GET PUB` with this text in X-Forwarded-For. */
export function pubForwarded(c: ApiApp, forwarded: string): Promise<request.Response> {
  return request(c.server).get(PUB).set('X-Forwarded-For', forwarded).set('User-Agent', UA);
}

export function bodyOf(res: request.Response): PublicDrivesResponse {
  return res.body as PublicDrivesResponse;
}

/** `<window> <code>` of each drive, in the order of the answer. */
export function windowsOf(res: request.Response): string[] {
  return bodyOf(res).drives.map((drive) => `${drive.window} ${drive.driveCode}`);
}

/** The drive of an answer, or undefined. */
export function driveOf(res: request.Response, code: string): PublicDrive | undefined {
  return bodyOf(res).drives.find((drive) => drive.driveCode === code);
}

/** The next read loads the facts again. */
export async function clearCache(c: ApiApp): Promise<void> {
  const { PublicDrivesService } = await import('../src/drives/public-drives.service.js');
  c.app.get(PublicDrivesService, { strict: false }).clearCache();
}

/** `t_edit`: published, with an edit window that has fields and 1 document. */
export function seedEdit(w: ProfileWorld): Promise<void> {
  return seedVersion(w, {
    code: 't_edit',
    version: 1,
    edit(config) {
      config.editWindow = {
        opensAt: '2024-04-08T00:00:00+05:30',
        closesAt: '2024-04-14T23:59:59+05:30',
        maxEdits: 1,
        fields: ['nco', 'class_x_year'],
      };
      (config.rules as Record<string, unknown>).documents = [
        { id: 'x_mark_sheet', label: { en: 'Mark sheet', bn: 'মার্কশিট' } },
      ];
    },
  });
}

/** Sets the names and the advertisement number of a hidden version. */
export function hidden(name: string): (config: Record<string, unknown>) => void {
  return (config) => {
    config.names = { en: name, bn: name };
    config.advertisementNo = 'HIDDEN01';
  };
}

/** The states of a version that is not published and has a publish row. */
export const HIDDEN_STATES = [
  'prepared',
  'approved',
  'awaiting_recheck',
  'refused',
  'withdrawn',
] as const;

/** Writes the publish row of version 2 of a drive with the state (a seed with no trigger). */
export async function setPublishState(
  w: ProfileWorld,
  code: string,
  state: (typeof HIDDEN_STATES)[number],
): Promise<void> {
  const at = new Date(C0U);
  const staff = await seedPublishStaff(publishDb(), at);
  const decided = state !== 'prepared';
  const withdrawn = state === 'withdrawn';
  await w.pg.guardOff('prb_central', async (client) => {
    await client.query(
      'delete from public.drive_config_publish where drive_code = $1 and version = 2',
      [code],
    );
    await client.query(
      'insert into public.drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at, decided_by, decided_at, withdrawn_by, withdrawn_at, withdrawal_reason) select drive_code, version, $2, content_hash, $3, $4, $5, $6, $7, $8, $9 from public.drive_config_version where drive_code = $1 and version = 2',
      [
        code,
        state,
        staff.preparer,
        at,
        decided ? staff.approver : null,
        decided ? at : null,
        withdrawn ? staff.preparer : null,
        withdrawn ? at : null,
        withdrawn ? 'HIDDEN reason' : null,
      ],
    );
  });
}

/** The dates of version 2 of wbp_cons_2024 with a later last date. */
export function laterClose(config: Record<string, unknown>): void {
  config.closesAt = '2024-04-12T23:59:59+05:30';
  // The edit window starts after the new close (a rule of the loader).
  config.editWindow = {
    opensAt: '2024-04-15T00:00:00+05:30',
    closesAt: '2024-04-21T23:59:59+05:30',
    maxEdits: 1,
  };
}

/** prb_app cannot read the list of the drives while `fn` runs. */
export async function withoutDriveRights(w: ProfileWorld, fn: () => Promise<void>): Promise<void> {
  await w.central((client) => client.query('revoke select on drive_database from prb_app'));
  try {
    await fn();
  } finally {
    await w.central((client) => client.query('grant select on drive_database to prb_app'));
  }
}

/** Each read of the list of the drives waits (a table lock) while `fn` runs. */
export async function withHungDatabase(
  w: ProfileWorld,
  fn: (waiting: () => Promise<number>) => Promise<void>,
): Promise<void> {
  await w.central(async (client) => {
    await client.query('begin');
    try {
      await client.query('lock table drive_database in access exclusive mode');
      // The connections of this database that wait for the lock.
      await fn(async () => {
        const found = await client.query<{ n: number }>(
          `select count(*)::int as n from pg_locks
           where relation = 'drive_database'::regclass and not granted`,
        );
        return found.rows[0]?.n ?? 0;
      });
    } finally {
      await client.query('rollback');
    }
  });
}

/** The names of the 2 languages in the file of a drive. */
export async function namesOf(code: string): Promise<unknown> {
  return (await driveJson(code)).names;
}
