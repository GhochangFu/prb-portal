// The world of the tests that change, accept, send and move a draft (R1-108): version 1 of exam 32
// is recorded, and each step runs in withAudit with the login prb_admin.
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import { encodeUtf8, sha256Hex } from '@prb/drives';
import type { AreaCodes } from '@prb/drives';
import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type pg from 'pg';
import { expect } from 'vitest';
import { recordDriveConfig } from '../../src/index.js';
import { readDraft, readDraftFiles, saveDraft, startDraft } from '../../src/draft-entry.js';
import type { BasicChange, DraftRow, Trx } from '../../src/draft-entry.js';
import { DEFAULT_MASTERS_FILE, readAreaCodes } from '../../src/files.js';
import type { CentralTables } from '../../src/tables.js';
import { seedPublishStaff } from '../../src/test-support/index.js';
import { sourceOf } from './draft.js';
import type { SourceTexts } from './draft.js';
import { ACTOR, REASON, record } from './record.js';
import { CODE, REPO_DRIVES_ROOT, configPath } from './trees.js';
import { startConfigWorld, withClient } from './world.js';

export const NEW_CODE = 'kp_cons_2027';
export const NO_ID = '00000000-0000-4000-8000-000000000000';

/** A refusal of the store: the callback of withAudit throws it, so nothing is written. */
class Refused extends Error {
  constructor(readonly outcome: unknown) {
    super('refused');
  }
}

export function hashOf(text: string): string {
  return sha256Hex(encodeUtf8(text));
}

export function names(nameEn: string): BasicChange {
  return { part: 'names', nameEn, nameBn: 'কনস্টেবল', advertisementNo: 'KPC/2027-01' };
}

/** The good result of a step. */
export function good<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) {
    throw new Error(JSON.stringify(result));
  }
  return result as Extract<T, { ok: true }>;
}

export async function startDraftWorld() {
  const world = await startConfigWorld();
  await world.stateC();
  const run = await record(world.migratorUrl, REPO_DRIVES_ROOT, CODE, 1);
  expect(run.err).toEqual([]);
  const r: SourceTexts = await sourceOf(CODE);
  const masters = await readAreaCodes(DEFAULT_MASTERS_FILE);
  if (masters === null) {
    throw new Error('no masters file');
  }
  const areaCodes: AreaCodes = masters;
  const app = openDatabase<unknown>(parseConnectionUrl(world.appUrl), 1);
  const staff = await seedPublishStaff(app, new Date('2026-12-10T10:00:00.000Z'));
  await app.destroy();
  const { preparer: sa1, approver: sa2, prbAdmin: pa1 } = staff;
  const target = parseConnectionUrl(world.adminGroupUrl);
  /** 2 pools of the prb_admin login: 2 requests at the same time use 2 connections. */
  const first = openDatabase<CentralTables>(target, 2);
  const second = openDatabase<CentralTables>(target, 2);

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

  function superuser<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
    return withClient(world.admin('prb_central'), fn);
  }

  /** Statements of the test as the superuser, with the triggers off. */
  function forced(fn: (client: pg.Client) => Promise<unknown>): Promise<void> {
    return superuser(async (client) => {
      await client.query('set session_replication_role = replica');
      await fn(client);
    });
  }

  /** The rows of the draft tables and the number of the audit rows. */
  function state(): Promise<unknown> {
    return superuser(async (client) => {
      const result = await client.query(
        'select (select jsonb_agg(to_jsonb(t) order by t.id) from drive_config_draft t) as drafts, (select jsonb_agg(jsonb_build_array(t.draft_id, md5(t.candidates), md5(t.open_points)) order by t.draft_id) from drive_config_draft_test_set t) as sets, (select jsonb_agg(to_jsonb(t) order by t.draft_id, t.staff_id) from drive_config_draft_writer t) as writers, (select jsonb_agg(to_jsonb(t) order by t.id) from drive_config_record_request t) as requests, (select count(*) from audit_change)::int as changes, (select count(*) from audit_event)::int as events',
      );
      return result.rows[0] as unknown;
    });
  }

  /** Runs a step that must be refused, and checks that it writes nothing. */
  async function refused(run: () => Promise<unknown>, code: string): Promise<void> {
    const before = await state();
    expect(await run()).toStrictEqual({ ok: false, code });
    expect(await state()).toStrictEqual(before);
  }

  /** A draft that must start. */
  async function started(driveCode = NEW_CODE, actorId = sa1): Promise<DraftRow> {
    const input = { sourceDrive: CODE, sourceVersion: 1, driveCode, actorId };
    return good(await step(actorId, (trx) => startDraft(trx, input))).draft;
  }

  /** 1 save of the basic data that must be good. */
  async function saved(draft: DraftRow, change: BasicChange, actorId = sa1): Promise<DraftRow> {
    const { id, revision } = draft;
    const input = { id, revision, actorId, change };
    return good(await step(actorId, (trx) => saveDraft(trx, input))).after;
  }

  async function draftOf(id: string): Promise<DraftRow> {
    const read = await readDraft(first, id);
    if (read === undefined) {
      throw new Error('no draft');
    }
    return read.draft;
  }

  async function filesOf(id: string) {
    const files = await readDraftFiles(first, id);
    if (files === undefined) {
      throw new Error('no draft');
    }
    return files;
  }

  /** A recorded version of a drive with the content of version 1 of exam 32. */
  function addVersion(code: string, version: number): Promise<unknown> {
    return superuser((client) =>
      client.query(
        'insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, $2, $3, $4, $5)',
        [code, version, hashOf(r.content), r.content, `${code}.v${String(version)}`],
      ),
    );
  }

  /**
   * Records the version of a sent draft. The command stands for the recorder: the version row and
   * the content hash are the same. Then the request has the state `request`.
   */
  async function recorded(
    id: string,
    request: 'running' | 'recorded' = 'recorded',
  ): Promise<{ version: number; contentHash: string }> {
    const { draft, candidates, openPoints } = await filesOf(id);
    const { driveCode, version, config } = draft;
    const result = await recordDriveConfig({
      files: {
        configPath: configPath(REPO_DRIVES_ROOT, driveCode, version),
        config: encodeUtf8(config),
        candidates: encodeUtf8(candidates),
        openPoints: openPoints === null ? null : encodeUtf8(openPoints),
      },
      actor: ACTOR,
      reason: REASON,
      url: world.migratorUrl,
    });
    expect(result).toMatchObject({ ok: true, recorded: true });
    await forced(async (client) => {
      await client.query(
        "update drive_config_record_request set state = $2, attempts = 1, claimed_at = now(), finished_at = case when $2 = 'recorded' then now() end where draft_id = $1 and state = 'queued'",
        [id, request],
      );
      if (request === 'recorded') {
        await client.query("update drive_config_draft set state = 'recorded' where id = $1", [id]);
      }
    });
    return { version, contentHash: hashOf(config) };
  }

  /** The row of a drive in the drive list, with its state. */
  function setDrive(code: string, driveState: string): Promise<unknown> {
    return superuser(async (client) => {
      // The triggers stay off: they refuse a change of a drive outside `create-drive`.
      await client.query('set session_replication_role = replica');
      await client.query('delete from drive_database where drive_code = $1', [code]);
      await client.query(
        'insert into drive_database (drive_code, host, port, database_name, state) values ($1, $2, $3, $4, $5)',
        [code, world.host, world.port, `prb_drive_${code}`, driveState],
      );
    });
  }

  /** Waits until 1 statement waits for a lock. */
  async function lockWait(): Promise<void> {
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
  }

  /** Removes all drafts, and each version and drive that a test added. */
  function clean(): Promise<void> {
    return forced(async (client) => {
      await client.query('delete from drive_config_alert');
      await client.query('delete from drive_config_record_request');
      await client.query('delete from drive_config_draft_writer');
      await client.query('delete from drive_config_draft_test_set');
      await client.query('delete from drive_config_draft');
      await client.query('delete from drive_config_recheck_item');
      await client.query('delete from drive_config_recheck');
      await client.query('delete from drive_config_publish');
      await client.query(
        'delete from drive_config_test_set where drive_code <> $1 or version > 1',
        [CODE],
      );
      await client.query('delete from drive_config_version where drive_code <> $1 or version > 1', [
        CODE,
      ]);
      await client.query('delete from drive_database where drive_code <> $1', [CODE]);
    });
  }

  async function stop(): Promise<void> {
    await first.destroy();
    await second.destroy();
    await world.stop();
  }

  return {
    r,
    areaCodes,
    sa1,
    sa2,
    pa1,
    migratorUrl: world.migratorUrl,
    first,
    second,
    step,
    superuser,
    forced,
    state,
    refused,
    started,
    saved,
    draftOf,
    filesOf,
    addVersion,
    recorded,
    setDrive,
    lockWait,
    clean,
    stop,
  };
}

export type DraftWorld = Awaited<ReturnType<typeof startDraftWorld>>;
