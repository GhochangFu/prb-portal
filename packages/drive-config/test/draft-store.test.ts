// Tests of the draft store `@prb/drive-config/draft` for the prb_admin login (R1-108): the start of
// a draft from a recorded version, the save of 1 part and the reads. Each write runs in withAudit
// with the person who acts; a refusal throws in the callback, so it writes nothing.
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import { canonicalText, encodeUtf8, sha256Hex } from '@prb/drives';
import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  DRAFT_LIMITS,
  discardDraft,
  draftBasic,
  draftWarnings,
  listDriveAgeDates,
  listOpenDrafts,
  readDraft,
  readDraftFiles,
  saveDraft,
  startDraft,
} from '../src/draft-entry.js';
import type { BasicChange, DraftRow, DraftState, Trx } from '../src/draft-entry.js';
import type { CentralTables } from '../src/tables.js';
import {
  corrigendum,
  sampleWithFee,
  seedPublishStaff,
  setUnreserved,
} from '../src/test-support/index.js';
import { FULL_FEE_16000, record, removeTrees, setFullFee, tree } from './support/record.js';
import { objectOf, post, posts, sourceOf } from './support/draft.js';
import type { SourceTexts } from './support/draft.js';
import { CODE, REPO_DRIVES_ROOT } from './support/trees.js';
import { ADMIN_PASSWORD, startConfigWorld, withClient } from './support/world.js';
import type { ConfigWorld } from './support/world.js';

const NOW = new Date('2026-12-10T10:00:00.000Z');
const NEW_CODE = 'kp_cons_2027';
/** A copy of version 1 of exam 32 with no row in `drive_config_test_set`. */
const NO_SET = 't_no_set';
/** A version whose content has no `opensAt`. */
const NO_OPENING = 't_no_opening';
/** The opening of version 3 of exam 32. */
const OPENS_3 = '2024-03-02T00:00:01+05:30';

let world: ConfigWorld;
/** 2 pools of the prb_admin login: 2 requests at the same time use 2 connections. */
let first: Kysely<CentralTables>;
let second: Kysely<CentralTables>;
let sa1: string;
let sa2: string;
/** Version 1 of exam 32. */
let r: SourceTexts;

/** A refusal of the store: the callback of withAudit throws it, so nothing is written. */
class Refused extends Error {
  constructor(readonly outcome: unknown) {
    super('refused');
  }
}

/** 1 store step in withAudit with the context of a person. A refusal writes nothing. */
async function step<T extends { ok: boolean }>(
  actorId: string,
  fn: (trx: Trx) => Promise<T>,
  db: Kysely<CentralTables> = first,
): Promise<T> {
  try {
    return await withAudit(
      db,
      { actorId, actorRole: 'super_admin', action: 'test.draft_step', ip: '192.0.2.7' },
      async (trx) => {
        const result = await fn(trx);
        if (!result.ok) {
          throw new Refused(result);
        }
        return result;
      },
      { isolationLevel: 'read committed' },
    );
  } catch (error) {
    if (error instanceof Refused) {
      return error.outcome as T;
    }
    throw error;
  }
}

interface StartOptions {
  actorId?: string;
  sourceDrive?: string;
  sourceVersion?: number;
  limits?: { open: number; perDay: number };
  db?: Kysely<CentralTables>;
}

function start(driveCode: string, options: StartOptions = {}) {
  const { actorId = sa1, sourceDrive = CODE, sourceVersion = 1, limits, db } = options;
  return step(
    actorId,
    (trx) => startDraft(trx, { sourceDrive, sourceVersion, driveCode, actorId }, limits),
    db,
  );
}

function save(
  id: string,
  revision: number,
  change: BasicChange,
  actorId = sa1,
  db?: Kysely<CentralTables>,
) {
  return step(actorId, (trx) => saveDraft(trx, { id, revision, actorId, change }), db);
}

/** A draft that must start. */
async function started(driveCode = NEW_CODE, options: StartOptions = {}): Promise<DraftRow> {
  const result = await start(driveCode, options);
  if (!result.ok) {
    throw new Error(result.code);
  }
  return result.draft;
}

async function draftOf(id: string): Promise<DraftRow> {
  const read = await readDraft(first, id);
  if (read === undefined) {
    throw new Error('no draft');
  }
  return read.draft;
}

function names(nameEn: string): BasicChange {
  return { part: 'names', nameEn, nameBn: 'কনস্টেবল', advertisementNo: 'KPC/2027-01' };
}

function superuser<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  return withClient(world.admin('prb_central'), fn);
}

/** Statements of the test as the superuser, with the triggers off. */
async function forced(fn: (client: pg.Client) => Promise<unknown>): Promise<void> {
  await superuser(async (client) => {
    await client.query('set session_replication_role = replica');
    await fn(client);
  });
}

function setState(id: string, state: DraftState): Promise<void> {
  return forced((client) =>
    client.query('update drive_config_draft set state = $2 where id = $1', [id, state]),
  );
}

function discard(id: string): Promise<void> {
  return setState(id, 'discarded');
}

interface Counts {
  drafts: number;
  sets: number;
  writers: number;
  changes: number;
  events: number;
}

function counts(): Promise<Counts> {
  return superuser(async (client) => {
    const result = await client.query<Counts>(
      'select (select count(*) from drive_config_draft)::int as drafts, (select count(*) from drive_config_draft_test_set)::int as sets, (select count(*) from drive_config_draft_writer)::int as writers, (select count(*) from audit_change)::int as changes, (select count(*) from audit_event)::int as events',
    );
    const [row] = result.rows;
    if (row === undefined) {
      throw new Error('no count row');
    }
    return row;
  });
}

/** Runs a step that must be refused, and checks that it writes nothing. */
async function refused(run: () => Promise<unknown>, outcome: object): Promise<void> {
  const before = await counts();
  expect(await run()).toStrictEqual({ ok: false, ...outcome });
  expect(await counts()).toStrictEqual(before);
}

/** The `audit_change` rows after an ID. */
function changesAfter(
  id: string,
): Promise<{ table_name: string; operation: string; text: string }[]> {
  return superuser(async (client) => {
    const result = await client.query<{ table_name: string; operation: string; text: string }>(
      'select table_name, operation, row_to_json(c)::text as text from audit_change c where id > $1 order by id',
      [id],
    );
    return result.rows;
  });
}

function lastChange(): Promise<string> {
  return superuser(async (client) => {
    const result = await client.query<{ id: string }>(
      'select coalesce(max(id), 0)::text as id from audit_change',
    );
    return result.rows[0]?.id ?? '0';
  });
}

/** Adds a drive to the drive list with the migration login. */
async function addDrive(code: string, state: string): Promise<void> {
  await withClient(
    world.as(
      'prb_migrator',
      decodeURIComponent(new URL(world.migratorUrl).password),
      'prb_central',
    ),
    (client) =>
      client.query(
        'insert into drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5)',
        [code, world.host, world.port, `prb_drive_${code}`, state],
      ),
  );
}

/** Adds version 1 of a drive with no test set. */
async function addVersion(code: string, content: string): Promise<void> {
  await addDrive(code, 'ready');
  await superuser((client) =>
    client.query(
      'insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, 1, $2, $3, $4)',
      [code, sha256Hex(encodeUtf8(content)), content, `${code}.v1`],
    ),
  );
}

beforeAll(async () => {
  world = await startConfigWorld();
  await world.stateC();
  for (const code of [CODE, 'kp_si_2023']) {
    const run = await record(world.migratorUrl, REPO_DRIVES_ROOT, code, 1);
    expect(run.err).toEqual([]);
  }
  const root = await tree([
    {},
    corrigendum(),
    {
      version: 3,
      edit: (config) => {
        config.opensAt = OPENS_3;
        setFullFee(config, 16000);
      },
      candidates: [sampleWithFee(FULL_FEE_16000)],
    },
  ]);
  for (const version of [2, 3]) {
    const run = await record(world.migratorUrl, root, CODE, version);
    expect(run.err).toEqual([]);
  }
  r = await sourceOf(CODE);
  const copy = objectOf(r.content);
  copy.driveCode = NO_SET;
  await addVersion(NO_SET, canonicalText(copy as Parameters<typeof canonicalText>[0]));
  await addVersion(NO_OPENING, '{}');

  const app = openDatabase<unknown>(parseConnectionUrl(world.appUrl), 1);
  const staff = await seedPublishStaff(app, NOW);
  await app.destroy();
  sa1 = staff.preparer;
  sa2 = staff.approver;
  const target = parseConnectionUrl(world.urlFor('prb_admin', ADMIN_PASSWORD, 'prb_central'));
  first = openDatabase<CentralTables>(target, 2);
  second = openDatabase<CentralTables>(target, 2);
}, 600_000);

afterAll(async () => {
  await first.destroy();
  await second.destroy();
  await removeTrees();
  await world.stop();
});

beforeEach(async () => {
  await forced(async (client) => {
    await client.query('delete from drive_config_alert');
    await client.query('delete from drive_config_record_request');
    await client.query('delete from drive_config_draft_writer');
    await client.query('delete from drive_config_draft_test_set');
    await client.query('delete from drive_config_draft');
  });
});

describe('the start of a draft', () => {
  it('TC-R1-108-08 (store) a new code gives version 1 with the content of the source', async () => {
    const result = await start(NEW_CODE);
    if (!result.ok) {
      throw new Error(result.code);
    }
    const { draft, sourceContent } = result;
    expect(sourceContent).toBe(r.content);
    expect(draft).toMatchObject({
      driveCode: NEW_CODE,
      version: 1,
      state: 'open',
      revision: 1,
      source: { driveCode: CODE, version: 1, contentHash: sha256Hex(encodeUtf8(r.content)) },
      createdBy: sa1,
      updatedBy: sa1,
      writers: [sa1],
    });
    expect(draft.createdAt).toBeInstanceOf(Date);
    expect(draft.updatedAt).toStrictEqual(draft.createdAt);

    const expected = objectOf(r.content);
    setUnreserved(expected);
    expected.driveCode = NEW_CODE;
    (expected.rules as Record<string, unknown>).version = `${NEW_CODE}.v1`;
    expect(objectOf(draft.config)).toStrictEqual(expected);
    expect(await readDraft(first, draft.id)).toStrictEqual({ draft, sourceContent });

    const files = await readDraftFiles(first, draft.id);
    expect(files).toStrictEqual({
      draft,
      candidates: files?.candidates,
      openPoints: r.openPoints,
      source: r,
    });
    expect(objectOf(files?.candidates ?? '')).toStrictEqual({
      ...objectOf(r.candidates),
      driveCode: NEW_CODE,
      version: 1,
    });
    expect(await counts()).toMatchObject({ drafts: 1, sets: 1, writers: 1 });
  });

  it('TC-R1-108-08 (store, list) the open drafts, newest change first', async () => {
    const one = await started('kp_a_2027');
    const two = await started('kp_b_2027');
    const three = await started('kp_c_2027');
    await discard(three.id);
    expect((await listOpenDrafts(first)).map(({ id }) => id)).toStrictEqual([two.id, one.id]);
    await save(one.id, 1, names('KP A'), sa2);
    expect(await listOpenDrafts(first)).toStrictEqual([await draftOf(one.id), two]);

    const other = '00000000-0000-4000-8000-000000000000';
    expect(await readDraft(first, other)).toBeUndefined();
    expect(await readDraftFiles(first, other)).toBeUndefined();
  });

  it('TC-R1-108-94 (store) a sent draft is a live draft, a recorded one is not', async () => {
    const sent = await started();
    await setState(sent.id, 'sent');
    expect(await listOpenDrafts(first)).toStrictEqual([{ ...sent, state: 'sent' }]);
    await refused(() => start(NEW_CODE, { actorId: sa2 }), {
      code: 'config_draft_exists',
      draftId: sent.id,
    });
    const limits = { open: 1, perDay: 99 };
    await refused(() => start('kp_a_2027', { actorId: sa2, limits }), {
      code: 'config_draft_open_limit',
    });

    await setState(sent.id, 'recorded');
    expect(await listOpenDrafts(first)).toStrictEqual([]);
    expect(await start(NEW_CODE, { limits })).toMatchObject({ ok: true });
  });

  it('TC-R1-108-101 (check, store) the 3 texts of the source of a draft', async () => {
    const draft = await started();
    await forced((client) =>
      client.query(
        "update drive_config_draft_test_set set candidates = '{}', open_points = null where draft_id = $1",
        [draft.id],
      ),
    );
    expect(await readDraftFiles(first, draft.id)).toStrictEqual({
      draft,
      candidates: '{}',
      openPoints: null,
      source: r,
    });
  });

  it('TC-R1-108-10 (store) the same code gives the next version of the drive', async () => {
    const draft = await started(CODE);
    expect(draft.version).toBe(4);
    const expected = objectOf(r.content);
    setUnreserved(expected);
    expected.version = 4;
    (expected.rules as Record<string, unknown>).version = `${CODE}.v4`;
    expect(objectOf(draft.config)).toStrictEqual(expected);
  });

  it('TC-R1-108-11 (store) the form of the drive code', async () => {
    expect((await started('a')).driveCode).toBe('a');
    const long = `a${'1'.repeat(52)}`;
    expect((await started(long)).driveCode).toBe(long);
    for (const code of [
      `${long}1`,
      '',
      'KP_2027',
      '1kp',
      'kp-cons',
      'kp cons',
      'kp_২০২৭',
      `${NEW_CODE}\n`,
    ]) {
      await refused(() => start(code), { code: 'config_draft_code_invalid' });
    }
  });

  it('TC-R1-108-12 (store) the code of another drive', async () => {
    await refused(() => start('kp_si_2023'), { code: 'drive_exists' });
    // A drive with a database and no recorded version (P5).
    await addDrive('kp_new_2027', 'ready');
    await addDrive('kp_new_2028', 'failed');
    expect((await started('kp_new_2027')).version).toBe(1);
    expect((await started('kp_new_2028')).version).toBe(1);
  });

  it('TC-R1-108-13 (store) a source that is not there', async () => {
    for (const source of [
      { sourceVersion: 9 },
      { sourceDrive: 'no_drive' },
      { sourceDrive: `${CODE}'--` },
      { sourceVersion: 0 },
      { sourceVersion: 1.5 },
      { sourceVersion: 1_000_000 },
    ]) {
      await refused(() => start(NEW_CODE, source), { code: 'version_not_found' });
    }
  });

  it('TC-R1-108-13 (store, unreadable) a source with another hash', async () => {
    // The table refuses such a row, so the test removes the check.
    await superuser(async (client) => {
      await client.query(
        'alter table drive_config_version drop constraint drive_config_version_content_hash_check',
      );
    });
    await addDrive('t_bad_hash', 'ready');
    await superuser((client) =>
      client.query(
        "insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ('t_bad_hash', 1, $1, '{}', 't_bad_hash.v1')",
        ['0'.repeat(64)],
      ),
    );
    await refused(() => start(NEW_CODE, { sourceDrive: 't_bad_hash' }), {
      code: 'version_unreadable',
    });
  });

  it('TC-R1-108-14 (store) a source with no test candidates', async () => {
    await refused(() => start(NEW_CODE, { sourceDrive: NO_SET }), {
      code: 'test_candidates_missing',
    });
  });

  it('TC-R1-108-15 (store) 2 starts at the same time give 1 draft', async () => {
    const results = await Promise.all([
      start(NEW_CODE),
      start(NEW_CODE, { actorId: sa2, db: second }),
    ]);
    const [draft] = await listOpenDrafts(first);
    const exists = { ok: false, code: 'config_draft_exists', draftId: draft?.id };
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toStrictEqual([exists]);
    await refused(() => start(NEW_CODE), { code: 'config_draft_exists', draftId: draft?.id });
    expect(await counts()).toMatchObject({ drafts: 1, sets: 1, writers: 1 });
  });

  it('TC-R1-108-15 (store, index) an open draft that comes after the check', async () => {
    await superuser(async (client) => {
      // A writer without the lock of the store: its row is not committed when the start reads.
      await client.query('begin');
      await client.query("select set_config('prb.actor_id', $1, true)", [sa2]);
      const inserted = await client.query<{ id: string }>(
        "insert into drive_config_draft (drive_code, version, config, source_drive_code, source_version, source_content_hash, created_by, updated_by) values ($1, 1, '{}', $2, 1, $3, $4, $4) returning id",
        [NEW_CODE, CODE, '0'.repeat(64), sa2],
      );
      const late = start(NEW_CODE);
      await expect
        .poll(
          async () => {
            const waits = await sql<{
              n: number;
            }>`select count(*)::int as n from pg_locks where not granted`.execute(second);
            return waits.rows[0]?.n;
          },
          { timeout: 20_000 },
        )
        .toBe(1);
      await client.query('commit');
      expect(await late).toStrictEqual({
        ok: false,
        code: 'config_draft_exists',
        draftId: inserted.rows[0]?.id,
      });
    });
    expect(await counts()).toMatchObject({ drafts: 1, sets: 0 });
  });
});

describe('the limits of the start', () => {
  it('TC-R1-108-90 (open limit) the number of open drafts', async () => {
    expect(DRAFT_LIMITS).toStrictEqual({ open: 20, perDay: 20, sendsPerDay: 20 });
    const limits = { open: 2, perDay: 99 };
    const one = await started('kp_a_2027', { actorId: sa2, limits });
    await started('kp_b_2027', { actorId: sa2, limits });
    await refused(() => start(NEW_CODE, { limits }), { code: 'config_draft_open_limit' });
    // The open draft of the code has the first word.
    await refused(() => start('kp_a_2027', { limits }), {
      code: 'config_draft_exists',
      draftId: one.id,
    });
    await discard(one.id);
    expect(await start(NEW_CODE, { limits })).toMatchObject({ ok: true });
  });

  it('TC-R1-108-90 (day limit) the starts of 1 person in 24 hours', async () => {
    const limits = { open: 99, perDay: 2 };
    const one = await started('kp_a_2027', { limits });
    await started('kp_b_2027', { limits });
    await discard(one.id);
    await refused(() => start(NEW_CODE, { limits }), { code: 'config_draft_day_limit' });
    expect(await start('kp_c_2027', { actorId: sa2, limits })).toMatchObject({ ok: true });
    await forced((client) =>
      client.query(
        "update drive_config_draft set created_at = now() - interval '25 hours' where created_by = $1",
        [sa1],
      ),
    );
    expect(await start(NEW_CODE, { limits })).toMatchObject({ ok: true });
  });

  it('TC-R1-108-90 (race) 2 starts at the same time do not pass the limit', async () => {
    const limits = { open: 1, perDay: 99 };
    const results = await Promise.all([
      start('kp_a_2027', { limits }),
      start('kp_b_2027', { actorId: sa2, limits, db: second }),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toStrictEqual([
      { ok: false, code: 'config_draft_open_limit' },
    ]);
  });
});

describe('the save of 1 part', () => {
  it('TC-R1-108-17 (store) a save with an old revision changes nothing', async () => {
    const draft = await started();
    const saved = await save(draft.id, 1, names('KP Constable 2027'));
    if (!saved.ok) {
      throw new Error(saved.code);
    }
    expect(saved.sourceContent).toBe(r.content);
    expect(saved.before).toStrictEqual(draft);
    expect(saved.after).toStrictEqual(await draftOf(draft.id));
    expect(saved.after).toMatchObject({ revision: 2, updatedBy: sa1, createdBy: sa1 });
    expect(saved.after.updatedAt.getTime()).toBeGreaterThan(draft.updatedAt.getTime());
    expect(draftBasic(saved.after.config).names.en).toBe('KP Constable 2027');

    await refused(() => save(draft.id, 1, names('Other name'), sa2), {
      code: 'config_draft_changed',
    });
    expect(await draftOf(draft.id)).toStrictEqual(saved.after);
  });

  it('TC-R1-108-17 (store, refusals) each other refusal of a save', async () => {
    const { id } = await started();
    await refused(() => save('00000000-0000-4000-8000-000000000000', 1, names('A')), {
      code: 'config_draft_not_found',
    });
    await refused(() => save(id, 1, posts(post(5, 'si'))), { code: 'config_draft_invalid' });
    // 1 Bengali letter has 3 bytes: the limit counts bytes.
    await refused(() => save(id, 1, names('ক'.repeat(400_000))), {
      code: 'config_draft_too_large',
    });
    await discard(id);
    await refused(() => save(id, 1, names('A')), { code: 'config_draft_closed' });
  });

  it('TC-R1-108-18 (store) 2 saves at the same time: exactly 1 is stored', async () => {
    const { id } = await started();
    for (let round = 1; round <= 20; round += 1) {
      const results = await Promise.all([
        save(id, round, names(`Name A ${String(round)}`), sa1),
        save(id, round, names(`Name B ${String(round)}`), sa2, second),
      ]);
      expect(results.filter((result) => result.ok)).toHaveLength(1);
      expect(results.filter((result) => !result.ok)).toStrictEqual([
        { ok: false, code: 'config_draft_changed' },
      ]);
      const [winner, letter] = results[0].ok ? [sa1, 'A'] : [sa2, 'B'];
      const draft = await draftOf(id);
      expect(draft).toMatchObject({ revision: round + 1, updatedBy: winner });
      expect(draftBasic(draft.config).names.en).toBe(`Name ${letter} ${String(round)}`);
    }
  });

  it('TC-R1-108-19 (store) the same save 2 times', async () => {
    const { id } = await started();
    expect(await save(id, 1, names('KP 2027'))).toMatchObject({ ok: true });
    await refused(() => save(id, 1, names('KP 2027')), { code: 'config_draft_changed' });
    // With the present revision, a save with no change also raises the revision.
    const again = await save(id, 2, names('KP 2027'));
    expect(again).toMatchObject({ ok: true, after: { revision: 3 } });
    expect(again.ok && again.after.config === again.before.config).toBe(true);
  });

  it('TC-R1-108-23 (store) the audit rows of a save have no candidate file', async () => {
    expect(r.candidates.length).toBeGreaterThan(80 * 1024);
    const { candidates } = JSON.parse(r.candidates) as { candidates: { id: string }[] };
    expect(candidates.length).toBeGreaterThan(5);
    const { id } = await started();
    const tables = async (run: () => Promise<{ ok: boolean }>) => {
      const last = await lastChange();
      expect((await run()).ok).toBe(true);
      const rows = await changesAfter(last);
      for (const { text } of rows) {
        expect(candidates.filter((candidate) => text.includes(`"${candidate.id}`))).toEqual([]);
        expect(text).not.toContain('gapFields');
      }
      return rows.map((row) => `${row.table_name} ${row.operation.toLowerCase()}`).sort();
    };
    expect(await tables(() => save(id, 1, names('One')))).toStrictEqual([
      'drive_config_draft update',
    ]);
    expect(await tables(() => save(id, 2, names('Two'), sa2))).toStrictEqual([
      'drive_config_draft update',
      'drive_config_draft_writer insert',
    ]);
  });

  it('TC-R1-108-24 (store) the writers of a draft', async () => {
    const { id } = await started();
    await save(id, 1, names('One'), sa2);
    const last = await save(id, 2, names('Two'), sa1);
    expect(last).toMatchObject({ ok: true, after: { writers: [sa1, sa2], updatedBy: sa1 } });
    expect((await draftOf(id)).writers).toStrictEqual([sa1, sa2]);
  });

  it('TC-R1-108-24 (store, actor) a writer who is not the person of the audit context', async () => {
    const draft = await started();
    const before = await counts();
    await expect(
      step(sa1, (trx) =>
        saveDraft(trx, { id: draft.id, revision: 1, actorId: sa2, change: names('One') }),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      step(sa1, (trx) =>
        startDraft(trx, {
          sourceDrive: CODE,
          sourceVersion: 1,
          driveCode: 'kp_a_2027',
          actorId: sa2,
        }),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    expect(await counts()).toStrictEqual(before);
    expect(await draftOf(draft.id)).toStrictEqual(draft);
  });
});

describe('the discard of a draft', () => {
  const discarded = (id: string, revision: number, actorId = sa1, db?: Kysely<CentralTables>) =>
    step(actorId, (trx) => discardDraft(trx, { id, revision, actorId }), db);

  it('TC-R1-108-58 (store) the draft is closed, and only its state and last writer change', async () => {
    const draft = await started();
    await refused(() => discarded('00000000-0000-4000-8000-000000000000', 1), {
      code: 'config_draft_not_found',
    });
    await refused(() => discarded(draft.id, 9), { code: 'config_draft_changed' });

    const result = await discarded(draft.id, 1, sa2);
    if (!result.ok) {
      throw new Error(result.code);
    }
    const { before, after } = result;
    expect(before).toStrictEqual(draft);
    expect(result.sourceContent).toBe(r.content);
    expect(after).toStrictEqual({
      ...draft,
      state: 'discarded',
      revision: 2,
      updatedBy: sa2,
      updatedAt: after.updatedAt,
      writers: [sa1, sa2],
    });
    expect(after.updatedAt.getTime()).toBeGreaterThan(draft.updatedAt.getTime());
    expect(await draftOf(draft.id)).toStrictEqual(after);

    await refused(() => discarded(draft.id, 2), { code: 'config_draft_closed' });
    await refused(() => save(draft.id, 2, names('A')), { code: 'config_draft_closed' });
    expect((await started()).id).not.toBe(draft.id);
  });

  it('TC-R1-108-58 (store, race) 2 discards at the same time: exactly 1 is stored', async () => {
    const { id } = await started();
    const results = await Promise.all([discarded(id, 1), discarded(id, 1, sa2, second)]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toStrictEqual([
      { ok: false, code: 'config_draft_closed' },
    ]);
    expect(await draftOf(id)).toMatchObject({ state: 'discarded', revision: 2 });
  });
});

describe('the reads for the warnings', () => {
  it('TC-R1-108-52 (store) the content of the source version', async () => {
    const { id } = await started();
    const warnings = async () => {
      const read = await readDraft(first, id);
      expect(read?.sourceContent).toBe(r.content);
      return draftWarnings({
        config: read?.draft.config ?? '',
        sourceContent: read?.sourceContent ?? '',
        now: new Date('2024-01-01T00:00:00Z'),
      });
    };
    expect(await warnings()).not.toContain('source_years');
    const dates: BasicChange = {
      part: 'dates',
      opensAt: '2027-03-01T00:00:01+05:30',
      closesAt: '2027-03-31T23:59:59+05:30',
      ageReferenceDate: '2027-01-01',
    };
    expect(await save(id, 1, dates)).toMatchObject({ ok: true });
    expect(await warnings()).toContain('source_years');
  });

  it('TC-R1-108-46 (store) the age date of the highest version of each drive', async () => {
    const ageDate = async (code: string) =>
      draftBasic((await sourceOf(code)).content).ageReferenceDate;
    // A draft is not a recorded version.
    await started();
    const dates = await listDriveAgeDates(first);
    expect(dates.filter(({ driveCode }) => driveCode !== NO_SET)).toStrictEqual([
      { driveCode: CODE, ageReferenceDate: await ageDate(CODE) },
      { driveCode: 'kp_si_2023', ageReferenceDate: await ageDate('kp_si_2023') },
    ]);
    expect(dates).toHaveLength(3);
  });
});
