// R1-61 section K in the API: the publish of W2 keeps version 1 and the drafts that run on it
// (TC-R1-61-81), and a draft saves under the rules of its own version (TC-R1-61-82).
import { join } from 'node:path';
import { DEFAULT_DRIVES_ROOT, readDriveFiles, recordDriveConfig } from '@prb/drive-config';
import {
  approveRecheck,
  approveVersion,
  collectRecheck,
  planPublish,
  prepareVersion,
  storeRecheck,
} from '@prb/drive-config/publish';
import type { CentralTables, Trx } from '@prb/drive-config/publish';
import { fakeApplicationSource, seedPublishStaff } from '@prb/drive-config/test-support';
import { withAudit } from '@prb/audit';
import { APP as APP_LOGIN, sqlState, withAdmin, withLogin } from '@prb/test-world';
import type { Kysely } from 'kysely';
import { describe, expect, it } from 'vitest';
import type { ApiApp } from './account-world.js';
import { expectInvalid } from './draft-world.js';
import { expectNothingWritten, publishDb, storeDb } from './drive-list-world.js';
import { DBW, legacyAccount, publishW2, type SubmitWorld } from './legacy-fields-world.js';
import { T1, draftRow, saveSection, setClock, start, useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

const CENTRAL = 'prb_central';
// The service section with msp ticked, its dates and no area (TC-R1-61-82).
const MSP_ONLY = {
  service_group: 'N',
  nco: false,
  msp: true,
  msp_from: '2012-01-01',
  msp_to: '2014-01-01',
};

async function setup(): Promise<{ w: SubmitWorld; c: ApiApp }> {
  const w = world();
  setClock(w, T1);
  return { w, c: await w.c() };
}

/** 1 store step in withAudit with a test context. A refusal throws, so it writes nothing. */
async function step<T extends { ok: boolean }>(
  db: Kysely<CentralTables>,
  fn: (trx: Trx) => Promise<T>,
): Promise<T> {
  return withAudit(
    db,
    { actorId: null, actorRole: 'system', action: 'test.publish_step', ip: null },
    async (trx) => {
      const outcome = await fn(trx);
      if (!outcome.ok) throw new Error(`refused: ${JSON.stringify(outcome)}`);
      return outcome;
    },
    { isolationLevel: 'read committed' },
  );
}

/** The publish of W2 as version 2: record, prepare, approve (2 people), re-check, PRB admin. */
async function publishW2WithApproval(w: SubmitWorld): Promise<void> {
  const db = storeDb();
  const staff = await seedPublishStaff(publishDb(), new Date());
  const files = await readDriveFiles(
    join(DEFAULT_DRIVES_ROOT, DBW, 'v2.json'),
    DEFAULT_DRIVES_ROOT,
  );
  if (!files.ok) throw new Error(`no files for W2: ${files.code}`);
  const recorded = await recordDriveConfig({
    files: files.files,
    actor: 'staff-0001',
    reason: 'R1-61 legacy fields',
    url: w.pg.migratorUrl,
  });
  if (!recorded.ok) throw new Error(`record W2: ${recorded.code}`);
  const now = new Date();
  const row = await db
    .selectFrom('drive_config_version')
    .select('content_hash')
    .where('drive_code', '=', DBW)
    .where('version', '=', 2)
    .executeTakeFirstOrThrow();
  await step(db, (trx) =>
    prepareVersion(trx, { driveCode: DBW, version: 2, actorId: staff.preparer, now }),
  );
  await step(db, (trx) =>
    approveVersion(trx, {
      driveCode: DBW,
      version: 2,
      actorId: staff.approver,
      contentHash: row.content_hash,
      now,
    }),
  );
  const plan = await planPublish(db, { driveCode: DBW, version: 2 });
  if (!plan.ok || plan.kind !== 'corrigendum') throw new Error('no corrigendum plan');
  const run = await collectRecheck(fakeApplicationSource({ [DBW]: [] }), {
    driveCode: DBW,
    oldConfig: plan.oldConfig,
    newConfig: plan.newConfig,
  });
  await step(db, (trx) =>
    storeRecheck(trx, {
      driveCode: DBW,
      version: 2,
      actorId: staff.preparer,
      now,
      run,
      expect: { kind: 'corrigendum' },
    }),
  );
  await step(db, (trx) =>
    approveRecheck(trx, {
      driveCode: DBW,
      version: 2,
      actorId: staff.prbAdmin,
      reason: null,
      now,
      marker: run.marker,
    }),
  );
}

async function versionOneText(w: SubmitWorld): Promise<string | undefined> {
  return withAdmin(w.pg, CENTRAL, async (client) => {
    const result = await client.query<{ text: string }>(
      "select row_to_json(v)::text as text from public.drive_config_version v where drive_code = 'wbp_cons_2024' and version = 1",
    );
    return result.rows[0]?.text;
  });
}

describe('R1-61 versions of the drive in the API', () => {
  it('TC-R1-61-81 publish of v2 keeps v1; drafts keep their version', async () => {
    const { w, c } = await setup();
    const a = await legacyAccount(w, c, {});
    const b = await legacyAccount(w, c, {});
    // The draft of PA started on version 1.
    const first = await start(c, a.cookie, DBW);
    expect(first.status, first.text).toBe(201);
    const before = await versionOneText(w);
    expect(before).toBeDefined();

    await publishW2WithApproval(w);

    // The new draft of PB has version 2; the old draft keeps version 1.
    const second = await start(c, b.cookie, DBW);
    expect(second.status, second.text).toBe(201);
    expect((await draftRow(w, DBW, b.id))?.config_version).toBe(2);
    expect((await draftRow(w, DBW, a.id))?.config_version).toBe(1);

    // A published version never changes: the application login cannot update it.
    expect(
      await sqlState(
        withLogin(w.pg, APP_LOGIN, CENTRAL, (client) =>
          client.query(
            "update drive_config_version set content = '{}' where drive_code = 'wbp_cons_2024' and version = 1",
          ),
        ),
      ),
    ).toBe('42501');
    expect(await versionOneText(w)).toBe(before);
  });

  it('TC-R1-61-82 draft saves under each version', async () => {
    const { w, c } = await setup();
    const a = await legacyAccount(w, c, {});
    const b = await legacyAccount(w, c, {});
    // B starts on version 1; W2 is published; A starts on version 2.
    const startedB = await start(c, b.cookie, DBW);
    expect(startedB.status, startedB.text).toBe(201);
    await publishW2(w);
    const startedA = await start(c, a.cookie, DBW);
    expect(startedA.status, startedA.text).toBe(201);
    expect((await draftRow(w, DBW, a.id))?.config_version).toBe(2);
    expect((await draftRow(w, DBW, b.id))?.config_version).toBe(1);

    await expectNothingWritten(w, async () => {
      // A (version 2): msp with no area and no discipline.
      expectInvalid(await saveSection(c, a.cookie, DBW, 'service', 1, MSP_ONLY), [
        { fieldId: 'msp_area', code: 'required' },
        { fieldId: 'msp_discipline', code: 'required' },
      ]);
    });
    // B (version 1): the same values are saved.
    const saved = await saveSection(c, b.cookie, DBW, 'service', 1, MSP_ONLY);
    expect(saved.status, saved.text).toBe(200);
    const version = (saved.body as { version: number }).version;
    await expectNothingWritten(w, async () => {
      // B with msp_area: the field is not in version 1.
      expectInvalid(
        await saveSection(c, b.cookie, DBW, 'service', version, {
          ...MSP_ONLY,
          msp_area: 'national',
        }),
        [{ fieldId: 'msp_area', code: 'unknown_field' }],
      );
    });
  });
});
