// R1-84 and R1-86: the edit link of "My applications" after the real submit, the real edits and the
// copy job: only while an edit is left, in the edit window of the application's own drive version.
import { runSummaryCopy } from '@prb/summary';
import { driveDb, withAdmin } from '@prb/test-world';
import { describe, expect, it } from 'vitest';
import type { ApiApp } from './account-world.js';
import { apps } from './applications-world.js';
import { seedVersion } from './drive-list-world.js';
import {
  B1,
  DE,
  DE2,
  E1,
  E_MID,
  body,
  editDrive,
  editToken,
  ev,
  expectCode,
  laterVersion,
  moveTo,
  plus,
  save,
  submittedOn,
  type EditDrive,
} from './edit-world.js';
import type { ProfileWorld } from './profile-world.js';
import { useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();
const SILENT = { info: () => undefined, error: () => undefined };

async function setup(code: EditDrive): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  await editDrive(w, code);
  return { w, c: await w.c() };
}

// The edit link of the drive on "My applications" after a copy run.
async function linkOf(
  w: ProfileWorld,
  c: ApiApp,
  cookie: string,
  code: string,
): Promise<string | undefined> {
  await runSummaryCopy({ centralDatabaseUrl: w.pg.appUrl, logger: SILENT });
  const res = await apps(c, cookie);
  expect(res.status, res.text).toBe(200);
  const { applications } = res.body as {
    applications: { driveCode: string; nextAction: { kind: string; edit?: string } }[];
  };
  const entry = applications.find((item) => item.driveCode === code);
  expect(entry?.nextAction.kind).toBe('download');
  return entry?.nextAction.edit;
}

// A move of the application to version 2 (R1-54). As the superuser with the triggers on: the
// summary version goes up and the copy job gets the new version.
async function moveToVersion2(w: ProfileWorld, accountId: string): Promise<void> {
  await withAdmin(w.pg, driveDb(DE), async (client) => {
    const result = await client.query(
      'update public.application set config_version = 2, rules_version = $2 where candidate_id = $1',
      [accountId, `${DE}.v2`],
    );
    expect(result.rowCount).toBe(1);
  });
}

// The published version 2 of the drive, whose stored content is not a drive configuration.
async function breakVersion2(w: ProfileWorld): Promise<void> {
  await w.pg.guardOff('prb_central', async (client) => {
    const result = await client.query(
      "update public.drive_config_version set content = '{}', content_hash = encode(sha256('{}'), 'hex') where drive_code = $1 and version = 2",
      [DE],
    );
    expect(result.rowCount).toBe(1);
  });
}

// The version of the application in the summary only.
async function setSummaryVersion(w: ProfileWorld, version: number): Promise<void> {
  await withAdmin(w.pg, 'prb_central', async (client) => {
    const result = await client.query(
      'update public.candidate_summary set config_version = $2 where drive_code = $1 and candidate_id is not null',
      [DE, version],
    );
    expect(result.rowCount).toBe(1);
  });
}

function setWindow(change: Record<string, unknown>): (config: Record<string, unknown>) => void {
  return laterVersion((config) => {
    Object.assign(config.editWindow as Record<string, unknown>, change);
  });
}

describe('the edit link of "My applications"', () => {
  it('TC-R1-84-12 on a drive with 2 edits the link stays after edit 1 and goes after edit 2', async () => {
    const { w, c } = await setup(DE2);
    const a = await submittedOn(w, c, DE2, E1);
    await moveTo(w, c, a, E_MID);
    const href = `/drives/${DE2}/apply?section=edit`;
    expect(await linkOf(w, c, a.cookie, DE2), 'after the submit').toBe(href);
    const first = await save(c, a.cookie, DE2, B1(await editToken(w, c, a, DE2)));
    expect(first.status, first.text).toBe(200);
    expect(await linkOf(w, c, a.cookie, DE2), 'after edit 1').toBe(href);
    // The next OTP: after the limits of the first one.
    await moveTo(w, c, a, plus(E_MID, 3600));
    const second = await save(
      c,
      a.cookie,
      DE2,
      body(await editToken(w, c, a, DE2), { class_x_year: 2013 }, 2),
    );
    expect(second.status, second.text).toBe(200);
    expect(await linkOf(w, c, a.cookie, DE2), 'after edit 2').toBeUndefined();
  });

  it('TC-R1-86-02 a longer window of a later version applies only after the move of the application', async () => {
    const { w, c } = await setup(DE);
    const a = await submittedOn(w, c, DE, E1);
    await seedVersion(w, {
      code: DE,
      version: 2,
      edit: setWindow({ closesAt: '2024-04-16T23:59:59+05:30' }),
    });
    await moveTo(w, c, a, '2024-04-15T04:30:00.000Z');
    expect(await linkOf(w, c, a.cookie, DE), 'version 1 is closed').toBeUndefined();
    await moveToVersion2(w, a.id);
    expect(await linkOf(w, c, a.cookie, DE), 'after the move').toBe(
      `/drives/${DE}/apply?section=edit`,
    );
  });

  it('TC-R1-86-02 (reverse) the window of the own version stays when a later version has none', async () => {
    const { w, c } = await setup(DE);
    const a = await submittedOn(w, c, DE, E1);
    await seedVersion(w, {
      code: DE,
      version: 2,
      edit: laterVersion((config) => {
        Reflect.deleteProperty(config, 'editWindow');
      }),
    });
    await moveTo(w, c, a, E_MID);
    expect(await linkOf(w, c, a.cookie, DE)).toBe(`/drives/${DE}/apply?section=edit`);
    await moveToVersion2(w, a.id);
    expect(await linkOf(w, c, a.cookie, DE)).toBeUndefined();
  });

  it('TC-R1-86-03 an own version that is not readable: no link from the open window of the published version', async () => {
    const { w, c } = await setup(DE);
    const a = await submittedOn(w, c, DE, E1);
    await moveTo(w, c, a, E_MID);
    const href = `/drives/${DE}/apply?section=edit`;
    expect(await linkOf(w, c, a.cookie, DE)).toBe(href);
    await setSummaryVersion(w, 99);
    expect(await linkOf(w, c, a.cookie, DE)).toBeUndefined();
  });

  it('TC-R1-86-04 a published version that is not readable: no edit link, as the edit page gives 404', async () => {
    const { w, c } = await setup(DE);
    const a = await submittedOn(w, c, DE, E1);
    await seedVersion(w, { code: DE, version: 2, edit: setWindow({}) });
    await moveTo(w, c, a, E_MID);
    expect(await linkOf(w, c, a.cookie, DE)).toBe(`/drives/${DE}/apply?section=edit`);
    await breakVersion2(w);
    expectCode(await ev(c, a.cookie, DE), 404, 'drive_not_found');
    expect(await linkOf(w, c, a.cookie, DE)).toBeUndefined();
  });
});
