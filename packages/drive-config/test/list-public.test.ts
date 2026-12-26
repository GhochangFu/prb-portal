// Tests of the list of the published drives with their live date for the prb_app login (R1-97):
// the public read route uses it. A drive is listed only in the state `ready` with a published
// version; `replacesEarlier` is true only when the drive has a superseded version.
import { readFileSync } from 'node:fs';
import { encodeUtf8, sha256Hex } from '@prb/drives';
import { Kysely, PostgresDialect, sql } from 'kysely';
import type { LogEvent } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listPublicDrives, listReadyDrives, withStatementLimit } from '../src/read-entry.js';
import { publishForTest, seedPublishStaff } from '../src/test-support/index.js';
import type { PublishStaff } from '../src/test-support/index.js';
import { corrigendum, record, removeTrees, thirdVersion, tree } from './support/record.js';
import { CODE, configPath } from './support/trees.js';
import { startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld } from './support/world.js';

const LIVE_1 = new Date('2024-02-20T04:30:00.000Z');
const LIVE_2 = new Date('2024-03-10T04:30:00.000Z');

/** The test drives with no database: the state and the only version. */
const TEST_DRIVES = [
  { code: 't_creating', state: 'creating', version: 1 },
  { code: 't_failed', state: 'failed', version: 1 },
  { code: 't_second', state: 'ready', version: 2 },
] as const;

/** The states of a version that is not published, with the columns that the checks need. */
const HIDDEN_STATES = [
  { state: 'prepared', decided: false, withdrawn: false },
  { state: 'approved', decided: true, withdrawn: false },
  { state: 'awaiting_recheck', decided: true, withdrawn: false },
  { state: 'recheck_refused', decided: true, withdrawn: false },
  { state: 'refused', decided: true, withdrawn: false },
  { state: 'withdrawn', decided: true, withdrawn: true },
] as const;

let world: ConfigWorld;
/** A Kysely of the prb_app login on prb_central that keeps each query. */
let app: Kysely<unknown>;
const queries: LogEvent[] = [];
let staff: PublishStaff;

/** Runs `fn` as the superuser with no trigger (a seed). */
async function seed(fn: (client: pg.Client) => Promise<unknown>): Promise<void> {
  await withClient(world.admin('prb_central'), async (client) => {
    await client.query('set session_replication_role = replica');
    await fn(client);
  });
}

beforeAll(async () => {
  world = await startConfigWorld();
  await world.stateC();
  const root = await tree([{}, corrigendum(), thirdVersion()]);
  for (const version of [1, 2, 3]) {
    const run = await record(world.migratorUrl, root, CODE, version);
    expect(run.err).toEqual([]);
    expect(run.code).toBe(0);
  }
  for (const { code, state, version } of TEST_DRIVES) {
    const copies = await tree([{ code, version }]);
    const content = readFileSync(configPath(copies, code, version), 'utf8');
    await seed((client) =>
      client.query(
        'insert into drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5)',
        [code, world.host, world.port, `prb_drive_${code}`, state],
      ),
    );
    await seed((client) =>
      client.query(
        'insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, $2, $3, $4, $5)',
        [code, version, sha256Hex(encodeUtf8(content)), content, `${code}.v${String(version)}`],
      ),
    );
  }
  const pool = new pg.Pool({ connectionString: world.appUrl, max: 2 });
  pool.on('error', () => undefined);
  app = new Kysely<unknown>({
    dialect: new PostgresDialect({ pool }),
    log: (event) => {
      queries.push(event);
    },
  });
  staff = await seedPublishStaff(app, LIVE_1);
}, 600_000);

afterAll(async () => {
  await app.destroy();
  await removeTrees();
  await world.stop();
});

describe('list of the published drives with their live date (prb_app)', () => {
  it('TC-R1-97-91 and TC-R1-131-35 listPublicDrives gives only ready drives with a published version', async () => {
    // Each version is only recorded.
    expect(await listPublicDrives(app)).toStrictEqual([]);

    await publishForTest(app, { driveCode: CODE, version: 1, now: LIVE_1 });
    const first = {
      driveCode: CODE,
      version: 1,
      liveAt: LIVE_1,
      firstLiveAt: LIVE_1,
      replacesEarlier: false,
    };
    expect(await listPublicDrives(app)).toStrictEqual([first]);

    // A database state that is not ready: no row, also with a published version.
    await publishForTest(app, { driveCode: 't_creating', version: 1, now: LIVE_1 });
    await publishForTest(app, { driveCode: 't_failed', version: 1, now: LIVE_1 });
    expect(await listPublicDrives(app)).toStrictEqual([first]);

    // The first published version of a drive is version 2: it replaced nothing.
    await publishForTest(app, { driveCode: 't_second', version: 2, now: LIVE_2 });
    const second = {
      driveCode: 't_second',
      version: 2,
      liveAt: LIVE_2,
      firstLiveAt: LIVE_2,
      replacesEarlier: false,
    };
    expect(await listPublicDrives(app)).toStrictEqual([first, second]);

    // Version 2 of CODE in each state that is not published: version 1 stays in the list.
    for (const { state, decided, withdrawn } of HIDDEN_STATES) {
      await seed((client) =>
        client.query(
          'insert into drive_config_publish (drive_code, version, state, content_hash, prepared_by, prepared_at, decided_by, decided_at, withdrawn_by, withdrawn_at, withdrawal_reason) select drive_code, version, $2, content_hash, $3, $4, $5, $6, $7, $8, $9 from drive_config_version where drive_code = $1 and version = 2',
          [
            CODE,
            state,
            staff.preparer,
            LIVE_2,
            decided ? staff.approver : null,
            decided ? LIVE_2 : null,
            withdrawn ? staff.preparer : null,
            withdrawn ? LIVE_2 : null,
            withdrawn ? 'test' : null,
          ],
        ),
      );
      expect(await listPublicDrives(app), state).toStrictEqual([first, second]);
      await seed((client) =>
        client.query('delete from drive_config_publish where drive_code = $1 and version = 2', [
          CODE,
        ]),
      );
    }

    // The publish of version 2 (version 3 is only recorded).
    await publishForTest(app, { driveCode: CODE, version: 2, now: LIVE_2 });
    const next = {
      driveCode: CODE,
      version: 2,
      liveAt: LIVE_2,
      firstLiveAt: LIVE_1,
      replacesEarlier: true,
    };
    expect(await listPublicDrives(app)).toStrictEqual([next, second]);
    // The same drives and versions as the list of the candidates; also in a transaction.
    expect(await listReadyDrives(app)).toStrictEqual([
      { driveCode: CODE, version: 2 },
      { driveCode: 't_second', version: 2 },
    ]);
    expect(await app.transaction().execute((trx) => listPublicDrives(trx))).toStrictEqual([
      next,
      second,
    ]);

    // 1 query with a fixed text and no parameter.
    queries.length = 0;
    await listPublicDrives(app);
    await listPublicDrives(app);
    expect(queries).toHaveLength(2);
    expect(queries[0]?.query.parameters).toStrictEqual([]);
    expect(queries[1]?.query.sql).toBe(queries[0]?.query.sql);
  });
  it('TC-R1-97-91 (limit) the database stops a slow statement; the limit does not stay', async () => {
    expect(await withStatementLimit(app, 5000, (db) => listPublicDrives(db))).toHaveLength(2);
    const limit = () => sql<{ statement_timeout: string }>`show statement_timeout`.execute(app);
    const before = await limit();
    await expect(
      withStatementLimit(app, 100, (db) => sql`select pg_sleep(20)`.execute(db)),
    ).rejects.toMatchObject({ code: '57014' });
    expect((await limit()).rows).toStrictEqual(before.rows);
  });
});
