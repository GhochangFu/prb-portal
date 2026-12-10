// The drive list with a corrigendum (R1-29, TC-R1-29-52): the closing date of version 2 counts only
// after the approval of the re-check by the PRB admin. Before that, the list has version 1.
import { recordDriveConfig } from '@prb/drive-config';
import {
  approveRecheck,
  approveVersion,
  collectRecheck,
  planPublish,
  prepareVersion,
  storeRecheck,
} from '@prb/drive-config/publish';
import type { CentralTables, Trx } from '@prb/drive-config/publish';
import {
  CODE,
  corrigendum,
  editedVersionFiles,
  fakeApplicationSource,
  seedPublishStaff,
} from '@prb/drive-config/test-support';
import { withAudit } from '@prb/audit';
import type { Kysely } from 'kysely';
import { describe, expect, it } from 'vitest';
import type { Cand } from './drive-list-world.js';
import { cand, itemOf, list, publishDb, setClock, useDriveListWorld } from './drive-list-world.js';
import type { ProfileWorld } from './profile-world.js';
import { DEFAULT_DRIVES_ROOT } from '@prb/drive-config';
import type { ApiApp } from './account-world.js';

const world = useDriveListWorld();

const P1_VALUES = { dob: '1995-06-15', gender: 'male', category: 'UR', state: 'IN-WB' } as const;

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

async function contentHash(db: Kysely<CentralTables>, version: number): Promise<string> {
  const row = await db
    .selectFrom('drive_config_version')
    .select('content_hash')
    .where('drive_code', '=', CODE)
    .where('version', '=', version)
    .executeTakeFirstOrThrow();
  return row.content_hash;
}

/** The list at the time of the ISO text, for a new login of the candidate. */
async function listAt(w: ProfileWorld, c: ApiApp, p1: Cand, iso: string) {
  setClock(w, iso);
  const cookie = await w.login(c, p1.mobile, p1.password);
  return list(c, cookie);
}

describe('the drive list with a corrigendum', () => {
  it('TC-R1-29-52 the closing date of a corrigendum counts only after the PRB admin approval', async () => {
    const w = world();
    const db = publishDb();
    const staff = await seedPublishStaff(db, new Date());
    const driveCode = CODE;
    const version = 2;
    const second = corrigendum();
    const files = editedVersionFiles({
      root: DEFAULT_DRIVES_ROOT,
      driveCode,
      version,
      edit: (config) => second.edit?.(config),
    });
    const recorded = await recordDriveConfig({
      files,
      actor: 'staff-0001',
      reason: 'R1-29 test seed',
      url: w.pg.migratorUrl,
    });
    if (!recorded.ok) throw new Error(`record v2: ${recorded.code}`);
    const now = new Date();
    await step(db, (trx) =>
      prepareVersion(trx, { driveCode, version, actorId: staff.preparer, now }),
    );
    await step(db, async (trx) =>
      approveVersion(trx, {
        driveCode,
        version,
        actorId: staff.approver,
        contentHash: await contentHash(db, version),
        now,
      }),
    );
    const plan = await planPublish(db, { driveCode, version });
    if (!plan.ok || plan.kind !== 'corrigendum') throw new Error('no corrigendum plan');
    const run = await collectRecheck(fakeApplicationSource({ [driveCode]: [] }), {
      driveCode,
      oldConfig: plan.oldConfig,
      newConfig: plan.newConfig,
    });
    await step(db, (trx) =>
      storeRecheck(trx, {
        driveCode,
        version,
        actorId: staff.preparer,
        now,
        run,
        expect: { kind: 'corrigendum' },
      }),
    );

    const c = await w.c();
    const p1 = await cand(w, c, P1_VALUES);

    const a = await listAt(w, c, p1, '2024-03-29T23:59:59.500+05:30');
    expect(itemOf(a, CODE)).toMatchObject({
      version: 1,
      closesAt: '2024-03-29T23:59:59+05:30',
      window: 'open',
      fee: { onlinePaise: 17000 },
    });
    const b = await listAt(w, c, p1, '2024-03-30T00:00:00.000+05:30');
    expect(b.status).toBe(200);
    expect(
      (b.body as { drives: { driveCode: string }[] }).drives.map((d) => d.driveCode),
    ).not.toContain(CODE);

    await step(db, (trx) =>
      approveRecheck(trx, {
        driveCode,
        version,
        actorId: staff.prbAdmin,
        reason: null,
        now,
        marker: run.marker,
      }),
    );

    const cc = await listAt(w, c, p1, '2024-03-30T00:00:00.000+05:30');
    expect(itemOf(cc, CODE)).toMatchObject({
      version: 2,
      closesAt: '2024-03-31T23:59:59+05:30',
      window: 'open',
      fee: { onlinePaise: 18000 },
    });
    const d = await listAt(w, c, p1, '2024-03-31T23:59:59.999+05:30');
    expect(itemOf(d, CODE).version).toBe(2);
    const e = await listAt(w, c, p1, '2024-04-01T00:00:00.000+05:30');
    expect(
      (e.body as { drives: { driveCode: string }[] }).drives.map((x) => x.driveCode),
    ).not.toContain(CODE);
  });
});
