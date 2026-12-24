// The store of the alerts to the super admins (R1-108, `@prb/drive-config/alert`). The rows come
// from the triggers of 0038: 1 for each active super admin at each record and each publish. The
// versions here are recorded by the command, and each publish step is a function of the store.
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import { bootstrapRoles, migrateCentral } from '@prb/db';
import { sha256Hex } from '@prb/drives';
import type { Kysely } from 'kysely';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ALERT_PURPOSE, markAlerts, pendingAlerts } from '../src/alert-entry.js';
import type { PendingAlert } from '../src/alert-entry.js';
import {
  approveRecheck,
  approveVersion,
  collectRecheck,
  planPublish,
  prepareVersion,
  publishFirst,
  refuseVersion,
  storeRecheck,
  withdrawVersion,
} from '../src/publish-entry.js';
import type { Trx } from '../src/publish/types.js';
import type { CentralTables } from '../src/tables.js';
import {
  corrigendum,
  fakeApplicationSource,
  recheckTestApplications,
  seedPublishStaff,
} from '../src/test-support/index.js';
import type { PublishStaff } from '../src/test-support/index.js';
import { record, removeTrees, tree } from './support/record.js';
import { CODE, REPO_DRIVES_ROOT } from './support/trees.js';
import {
  ADMIN_PASSWORD,
  APP_PASSWORD,
  MIGRATOR_PASSWORD,
  OTP_DIR_PASSWORD,
  RECORDER_PASSWORD,
  startConfigWorld,
  withClient,
} from './support/world.js';
import type { ConfigWorld } from './support/world.js';

const OTHER = 'kp_si_2023';
const NOW = new Date('2026-12-10T10:00:00.000Z');
const LIMIT = 200;

let world: ConfigWorld;
/** The prb_app login: the worker. */
let app: Kysely<CentralTables>;
/** The prb_admin login: the admin group of the API. */
let admin: Kysely<CentralTables>;
let staff: PublishStaff;

function superuser<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withClient(world.admin('prb_central'), fn);
}

/** 1 step of the admin group. Each step here must pass. */
async function step(fn: (trx: Trx) => Promise<{ ok: boolean }>): Promise<void> {
  const result = await withAudit(
    admin,
    { actorId: null, actorRole: 'system', action: 'test.alert_step', ip: null },
    fn,
    { isolationLevel: 'read committed' },
  );
  expect(result).toMatchObject({ ok: true });
}

/** `kind drive/version` and the persons, for the comparison of a list of alerts. */
function summary(alerts: readonly PendingAlert[]): string[] {
  return alerts
    .map((alert) => `${alert.kind} ${alert.driveCode}/${String(alert.version)} ${alert.staffId}`)
    .sort();
}

/** 1 alert for each of the 2 super admins of the seed. */
function toBoth(kind: string, driveCode: string, version: number): string[] {
  return [staff.preparer, staff.approver]
    .map((id) => `${kind} ${driveCode}/${String(version)} ${id}`)
    .sort();
}

async function markAll(): Promise<void> {
  const pending = await pendingAlerts(app, LIMIT);
  await markAlerts(
    app,
    pending.map((alert) => alert.id),
  );
}

async function hashOf(code: string, version: number): Promise<string> {
  const row = await app
    .selectFrom('drive_config_version')
    .select('content_hash')
    .where('drive_code', '=', code)
    .where('version', '=', version)
    .executeTakeFirstOrThrow();
  return row.content_hash;
}

const prepare = (driveCode: string, version: number) =>
  step((trx) => prepareVersion(trx, { driveCode, version, actorId: staff.preparer, now: NOW }));

async function approve(driveCode: string, version: number): Promise<void> {
  const contentHash = await hashOf(driveCode, version);
  await step((trx) =>
    approveVersion(trx, { driveCode, version, actorId: staff.approver, contentHash, now: NOW }),
  );
}

beforeAll(async () => {
  world = await startConfigWorld();
  await world.stateC();
  app = openDatabase<CentralTables>(parseConnectionUrl(world.appUrl), 4);
  admin = openDatabase<CentralTables>(parseConnectionUrl(world.adminGroupUrl), 2);
  const seed = openDatabase<unknown>(parseConnectionUrl(world.adminGroupUrl), 1);
  staff = await seedPublishStaff(seed, NOW);
  await seed.destroy();
  const root = await tree([{}, corrigendum()]);
  for (const [from, code, version] of [
    [REPO_DRIVES_ROOT, CODE, 1],
    [root, CODE, 2],
    [REPO_DRIVES_ROOT, OTHER, 1],
  ] as const) {
    const run = await record(world.migratorUrl, from, code, version);
    expect(run.err).toEqual([]);
  }
}, 600_000);

afterAll(async () => {
  await app.destroy();
  await admin.destroy();
  await removeTrees();
  await world.stop();
});

/** No alert is marked again: the guard of the table permits only 1 mark. */
beforeEach(async () => {
  await superuser(async (client) => {
    await client.query('set session_replication_role = replica');
    await client.query(
      "delete from drive_config_alert where kind = 'published'; update drive_config_alert set processed_at = null",
    );
  });
});

describe('the alerts of the records and the publishes', () => {
  it('TC-R1-108-119 (store) each version of the command waits as 1 alert for each super admin', async () => {
    const pending = await pendingAlerts(app, LIMIT);
    expect(summary(pending)).toEqual(
      [
        ...toBoth('recorded', CODE, 1),
        ...toBoth('recorded', CODE, 2),
        ...toBoth('recorded', OTHER, 1),
      ].sort(),
    );
    const [first] = pending;
    expect(first).toStrictEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string,
      kind: 'recorded',
      driveCode: CODE,
      version: 1,
      staffId: expect.any(String) as string,
      createdAt: expect.any(Date) as Date,
    });
    // The oldest first, and at most the limit.
    const times = pending.map((alert) => alert.createdAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(await pendingAlerts(app, 3)).toStrictEqual(pending.slice(0, 3));
    // The purpose of the message log: the pattern of @prb/notify.
    expect(ALERT_PURPOSE).toBe('drive_config_alert');
  });

  it('TC-R1-108-121 (store) a mark is written 1 time, with the actor system', async () => {
    const pending = await pendingAlerts(app, LIMIT);
    const ids = pending.map((alert) => alert.id);
    const marks = () =>
      superuser(async (client) => {
        const result = await client.query<{ id: string; processed_at: Date | null }>(
          'select id::text, processed_at from drive_config_alert order by created_at, id',
        );
        return result.rows;
      });
    await markAlerts(app, []);
    expect((await marks()).every((row) => row.processed_at === null)).toBe(true);

    // 2 runs at the same time: no run fails.
    await Promise.all([markAlerts(app, ids.slice(0, 2)), markAlerts(app, ids.slice(0, 2))]);
    expect(await pendingAlerts(app, LIMIT)).toStrictEqual(pending.slice(2));
    const before = await marks();
    // A 2nd mark changes nothing and does not stop the other rows.
    await markAlerts(app, ids);
    const after = await marks();
    expect(after.slice(0, 2)).toStrictEqual(before.slice(0, 2));
    expect(after.every((row) => row.processed_at !== null)).toBe(true);
    expect(await pendingAlerts(app, LIMIT)).toEqual([]);

    const changes = await superuser(async (client) => {
      const result = await client.query<Record<string, unknown>>(
        "select db_user, actor_id, actor_role, count(*)::int as n from audit_change where table_name = 'drive_config_alert' and operation = 'UPDATE' and db_user = 'prb_app' group by 1, 2, 3",
      );
      return result.rows;
    });
    expect(changes).toEqual([
      { db_user: 'prb_app', actor_id: null, actor_role: 'system', n: ids.length },
    ]);
  });

  it('TC-R1-108-120 (store) only a version that becomes live gives alerts', async () => {
    await markAll();
    // Another drive: prepared, refused, approved and withdrawn.
    await prepare(OTHER, 1);
    await step((trx) =>
      refuseVersion(trx, {
        driveCode: OTHER,
        version: 1,
        actorId: staff.approver,
        reason: 'The fee is not correct',
        now: NOW,
      }),
    );
    await prepare(OTHER, 1);
    await approve(OTHER, 1);
    await step((trx) =>
      withdrawVersion(trx, {
        driveCode: OTHER,
        version: 1,
        actorId: staff.preparer,
        reason: 'Not now',
        now: NOW,
      }),
    );
    await prepare(CODE, 1);
    await approve(CODE, 1);
    expect(await pendingAlerts(app, LIMIT)).toEqual([]);

    await step((trx) =>
      publishFirst(trx, { driveCode: CODE, version: 1, actorId: staff.preparer, now: NOW }),
    );
    expect(summary(await pendingAlerts(app, LIMIT))).toEqual(toBoth('published', CODE, 1));
    await markAll();

    // The corrigendum waits for its re-check, then becomes live.
    await prepare(CODE, 2);
    await approve(CODE, 2);
    const plan = await planPublish(admin, { driveCode: CODE, version: 2 });
    if (!plan.ok || plan.kind !== 'corrigendum') throw new Error('no corrigendum');
    const run = await collectRecheck(fakeApplicationSource({ [CODE]: recheckTestApplications() }), {
      driveCode: CODE,
      oldConfig: plan.oldConfig,
      newConfig: plan.newConfig,
    });
    await step((trx) =>
      storeRecheck(trx, {
        driveCode: CODE,
        version: 2,
        actorId: staff.preparer,
        now: NOW,
        run,
        expect: { kind: 'corrigendum' },
      }),
    );
    expect(await pendingAlerts(app, LIMIT)).toEqual([]);
    const open = await planPublish(admin, { driveCode: CODE, version: 2 });
    if (!open.ok || open.kind !== 'renew') throw new Error('no open re-check');
    await step((trx) =>
      approveRecheck(trx, {
        driveCode: CODE,
        version: 2,
        actorId: staff.prbAdmin,
        reason: null,
        now: NOW,
        marker: open.stored,
      }),
    );
    expect(summary(await pendingAlerts(app, LIMIT))).toEqual(toBoth('published', CODE, 2));
  });
});

describe('the installation of the alerts', () => {
  it('TC-R1-108-124 (1) the versions and the publishes before 0038 give no alert', async () => {
    // A world of its own: the migrations 0001 to 0037, then the rows, then 0038.
    const old = await startConfigWorld();
    const dir = await mkdtemp(join(tmpdir(), 'prb-before-0038-'));
    try {
      const root = join(
        dirname(createRequire(import.meta.url).resolve('@prb/db')),
        '..',
        'migrations',
        'central',
      );
      const names = (await readdir(root)).filter((name) => name < '0038').sort();
      expect(names.at(-1)).toMatch(/^0037_/);
      for (const name of names) await copyFile(join(root, name), join(dir, name));
      await bootstrapRoles(old.adminUrl, {
        PRB_MIGRATOR_PASSWORD: MIGRATOR_PASSWORD,
        PRB_APP_PASSWORD: APP_PASSWORD,
        PRB_ADMIN_PASSWORD: ADMIN_PASSWORD,
        PRB_OTP_DIR_PASSWORD: OTP_DIR_PASSWORD,
        PRB_RECORDER_PASSWORD: RECORDER_PASSWORD,
      });
      await migrateCentral({ url: old.migratorUrl, migrationsDir: dir });
      const seed = openDatabase<unknown>(parseConnectionUrl(old.adminGroupUrl), 1);
      const persons = await seedPublishStaff(seed, NOW);
      await seed.destroy();
      await withClient(old.admin('prb_central'), async (client) => {
        for (let n = 1; n <= 5; n += 1) {
          const code = `old_${String(n)}`;
          await client.query(
            "insert into drive_database (drive_code, host, port, database_name, state) values ($1, 'localhost', 5432, 'prb_drive_' || $1, 'ready')",
            [code],
          );
          await client.query(
            "insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, 1, $2, '{}', $1 || '.v1')",
            [code, sha256Hex(new TextEncoder().encode('{}'))],
          );
          if (n > 2) continue;
          await client.query(
            "insert into drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at, decided_by, decided_at, published_by, published_at, live_at) select drive_code, version, 'published', content_hash, $2, now(), $3, now(), $2, now(), now() from drive_config_version where drive_code = $1",
            [code, persons.preparer, persons.approver],
          );
        }
      });

      await migrateCentral({ url: old.migratorUrl });
      const db = openDatabase<CentralTables>(parseConnectionUrl(old.appUrl), 1);
      expect(await pendingAlerts(db, LIMIT)).toEqual([]);
      await db.destroy();
    } finally {
      await rm(dir, { recursive: true, force: true });
      await old.stop();
    }
  }, 300_000);
});
