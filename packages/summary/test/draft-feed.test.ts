// R1-23 Task 2b (owner decision of 2026-12-15, item plan L10 to L17): drafts reach the candidate
// summary. Drive migration 0014 writes an outbox row for the start of a draft (insert), its delete
// and its submit (the update that sets submitted_at); a save writes no row. The key of a draft is
// the negative draft id. Central migration 0017 permits a null application number for a negative
// id. The copy never lets a draft row take the candidate of an application row (L14), and the
// rebuild reads the drafts that are not submitted (L15).
import { driveDb, withAdmin, type AuditWorld } from '@prb/test-world';
import { sql, type Kysely } from 'kysely';
import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  readCandidateApplications,
  runDriveStatistics,
  runSummaryCopy,
  runSummaryRebuild,
  type SummaryCopyEntry,
} from '../src/index.js';
import {
  recordingLogger,
  startSummaryWorld,
  type SummaryRow,
  type SummaryWorld,
} from './support/world.js';

const CENTRAL = 'prb_central';
const DRIVE = 'drive_a';
const DRIVE_A = driveDb(DRIVE);
const P1 = 'cand-p1';
const P2 = 'cand-p2';
const P3 = 'cand-p3';

let sw: SummaryWorld;
let world: AuditWorld;
let central: Kysely<unknown>;

beforeAll(async () => {
  sw = await startSummaryWorld();
  world = sw.world;
});

afterAll(async () => {
  await world.stop();
});

beforeEach(async () => {
  await sw.stateB();
  central = world.appDb(CENTRAL);
});

// The R1-14 start: 1 audited insert of application_draft as prb_app. Returns the draft id.
async function startDraft(candidateId: string): Promise<number> {
  let id = 0;
  await sw.change(DRIVE_A, 'draft', async (trx) => {
    const made = await sql<{ id: number }>`insert into application_draft
        (candidate_id, config_version, rules_version)
      values (${candidateId}, ${1}, ${'rules-1'})
      returning id::int as id`.execute(trx);
    id = made.rows[0]?.id ?? 0;
  });
  return id;
}

// 1 save of the draft (the R1-14 save): the values, the saved sections and the version change.
function saveDraft(candidateId: string): Promise<void> {
  return sw.change(DRIVE_A, 'draft', async (trx) => {
    await sql`update application_draft
      set field_values = pg_catalog.jsonb_build_object('n', version),
        saved_sections = array['personal'], version = version + 1, updated_at = pg_catalog.now()
      where candidate_id = ${candidateId}`.execute(trx);
  });
}

// The R1-16 submit in 1 audited transaction: the insert of the application (state submitted),
// then the update of the draft that sets submitted_at and application_id. Returns the
// application id.
async function submit(candidateId: string, applicationNo: string): Promise<number> {
  let id = 0;
  await sw.change(DRIVE_A, applicationNo, async (trx) => {
    const made = await sql<{ id: number }>`insert into application
        (application_no, name, candidate_id, state, stage, payment_state)
      values (${applicationNo}, ${'Test applicant'}, ${candidateId}, ${'submitted'},
        ${'application'}, ${'not_required'})
      returning id::int as id`.execute(trx);
    id = made.rows[0]?.id ?? 0;
    await sql`update application_draft
      set submitted_at = pg_catalog.now(), application_id = ${id}
      where candidate_id = ${candidateId} and submitted_at is null`.execute(trx);
  });
  return id;
}

// A delete of the draft as the privileged login, with the reason of the delete guard (R1-42).
function deleteDraft(candidateId: string): Promise<void> {
  return sw.privilegedChange(DRIVE_A, 'draft', async (trx) => {
    await sql`delete from application_draft where candidate_id = ${candidateId}`.execute(trx);
  });
}

async function copy(batchSize?: number): Promise<SummaryCopyEntry> {
  const { logger } = recordingLogger();
  const result = await runSummaryCopy({
    centralDatabaseUrl: world.appUrl,
    logger,
    ...(batchSize === undefined ? {} : { batchSize }),
  });
  const entry = result.entries.find((e) => e.drive === DRIVE);
  if (entry === undefined) throw new Error('no entry for drive_a');
  return entry;
}

async function rebuild(): Promise<{ written: number; deleted: number; status: string }> {
  const { logger } = recordingLogger();
  const result = await runSummaryRebuild(
    { centralDatabaseUrl: world.appUrl, logger },
    { driveCode: DRIVE },
  );
  const entry = result.entries[0];
  if (entry === undefined) throw new Error('no entry for drive_a');
  return { written: entry.written, deleted: entry.deleted, status: entry.status };
}

async function driveRows(): Promise<SummaryRow[]> {
  return (await sw.summaryRows()).filter((row) => row.drive_code === DRIVE);
}

async function rowOf(applicationId: number): Promise<SummaryRow | undefined> {
  return (await driveRows()).find((row) => row.application_id === applicationId);
}

// The summary rows of the drive that hold the candidate.
async function rowsOfCandidate(candidateId: string): Promise<SummaryRow[]> {
  return (await driveRows()).filter((row) => row.candidate_id === candidateId);
}

// The created_at of the draft as the text of the timestamptz (the same session time zone as the
// summary rows of sw.summaryRows()).
function createdAtOf(draftId: number): Promise<string> {
  return withAdmin(world, DRIVE_A, async (client) => {
    const found = await client.query<{ t: string }>(
      'select created_at::text as t from application_draft where id = $1',
      [draftId],
    );
    return found.rows[0]?.t ?? '';
  });
}

// True when the changed_at of the outbox row is the created_at of the draft (as timestamptz).
function payloadTimeIsCreatedAt(outboxId: number, draftId: number): Promise<boolean> {
  return withAdmin(world, DRIVE_A, async (client) => {
    const found = await client.query<{ same: boolean }>(
      "select (o.payload->>'changed_at')::timestamptz = d.created_at as same from summary_outbox o, application_draft d where o.id = $1 and d.id = $2",
      [outboxId, draftId],
    );
    return found.rows[0]?.same ?? false;
  });
}

// The draft payload of the outbox, without changed_at.
function draftPayload(
  draftId: number,
  candidateId: string | null,
  version: number,
  deleted: boolean,
): Record<string, unknown> {
  return {
    application_id: -draftId,
    application_no: null,
    candidate_id: candidateId,
    application_state: 'draft',
    payment_state: null,
    current_stage: null,
    version,
    deleted,
  };
}

function withoutTime(payload: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...payload };
  delete rest.changed_at;
  return rest;
}

// Locks 1 outbox row in an open transaction of its own (a copy run skips it). release() commits.
async function lockOutboxRow(id: number): Promise<{ release(): Promise<void> }> {
  const client: pg.Client = await world.admin(DRIVE_A);
  await client.query('begin');
  await client.query('select id from summary_outbox where id = $1 for update', [id]);
  return {
    async release() {
      await client.query('commit');
      await client.end();
    },
  };
}

describe('R1-23 the draft feed (owner decision 2026-12-15)', () => {
  it('TC-R1-23-40 TC-R1-84-06 the start of a draft writes 1 outbox row and the copy makes the draft row', async () => {
    const before = await sw.outboxRows(DRIVE_A);
    const draftId = await startDraft(P1);
    const after = await sw.outboxRows(DRIVE_A);
    expect(after).toHaveLength(before.length + 1);
    const row = after.at(-1);
    expect(row?.application_id).toBe(-draftId);
    expect(row?.version).toBe(1);
    expect(withoutTime(row?.payload ?? {})).toStrictEqual(draftPayload(draftId, P1, 1, false));
    expect(await payloadTimeIsCreatedAt(row?.id ?? 0, draftId)).toBe(true);

    expect((await copy()).status).toBe('copied');
    const rows = await rowsOfCandidate(P1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      application_id: -draftId,
      candidate_id: P1,
      application_no: null,
      application_state: 'draft',
      payment_state: null,
      current_stage: null,
      version: 1,
      deleted: false,
      changed_at: await createdAtOf(draftId),
      // R1-84: a draft has no edit count and no config version in the summary.
      edit_count: null,
      config_version: null,
    });
  });

  it('TC-R1-23-41 a save of the draft writes no outbox row and does not change the summary row', async () => {
    const draftId = await startDraft(P1);
    await copy();
    const outbox = await sw.outboxRows(DRIVE_A);
    const row = await rowOf(-draftId);
    expect(row).toBeDefined();

    for (let i = 0; i < 3; i += 1) await saveDraft(P1);

    expect(await sw.outboxRows(DRIVE_A)).toHaveLength(outbox.length);
    await copy();
    expect(await rowOf(-draftId)).toStrictEqual(row);
  });

  it('TC-R1-23-42 a delete of the draft writes the delete payload and marks the draft row deleted', async () => {
    const draftId = await startDraft(P1);
    await copy();
    await saveDraft(P1);
    await saveDraft(P1);
    const before = await sw.outboxRows(DRIVE_A);

    await deleteDraft(P1);

    const after = await sw.outboxRows(DRIVE_A);
    expect(after).toHaveLength(before.length + 1);
    const row = after.at(-1);
    expect(row?.application_id).toBe(-draftId);
    expect(row?.version).toBe(4);
    expect(withoutTime(row?.payload ?? {})).toStrictEqual(draftPayload(draftId, null, 4, true));

    await copy();
    expect(await rowOf(-draftId)).toMatchObject({
      candidate_id: null,
      deleted: true,
      version: 4,
      application_state: 'draft',
    });
    expect(await readCandidateApplications(central, P1)).toStrictEqual([]);
  });

  it('TC-R1-23-43 the submit of a copied draft gives 1 row of the candidate (submitted)', async () => {
    const draftId = await startDraft(P1);
    await copy();
    const applicationId = await submit(P1, 'A-0001');

    expect((await copy()).status).toBe('copied');

    const rows = await rowsOfCandidate(P1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      application_id: applicationId,
      application_no: 'A-0001',
      application_state: 'submitted',
      deleted: false,
    });
    expect(applicationId).toBeGreaterThan(0);
    expect(await rowOf(-draftId)).toMatchObject({ candidate_id: null, deleted: true });
    expect(await readCandidateApplications(central, P1)).toMatchObject([
      { driveCode: DRIVE, applicationNo: 'A-0001', applicationState: 'submitted' },
    ]);
  });

  it('TC-R1-23-44 a draft and its submit in 1 copy batch commit with 1 row of the candidate', async () => {
    const draftId = await startDraft(P1);
    const applicationId = await submit(P1, 'A-0001');
    expect(await sw.outboxRows(DRIVE_A)).toHaveLength(3);

    const entry = await copy();
    expect(entry.status).toBe('copied');
    expect(entry.processed).toBe(3);

    const rows = await rowsOfCandidate(P1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      application_id: applicationId,
      application_state: 'submitted',
      deleted: false,
    });
    expect(await rowOf(-draftId)).toMatchObject({ candidate_id: null, deleted: true });
  });

  // Item plan L14 (a): with batches of 2 the first batch has the start of the draft and the
  // application of the same candidate, and not the end of the draft.
  it('TC-R1-23-44 (batch of 2) the start of the draft and the application in 1 batch commit', async () => {
    const draftId = await startDraft(P1);
    const applicationId = await submit(P1, 'A-0001');

    const entry = await copy(2);
    expect(entry.status).toBe('copied');
    expect(entry.processed).toBe(3);

    expect(await rowsOfCandidate(P1)).toMatchObject([
      { application_id: applicationId, application_state: 'submitted', deleted: false },
    ]);
    expect(await rowOf(-draftId)).toMatchObject({ candidate_id: null, deleted: true });
  });

  it('TC-R1-23-45 an application payload copied before the draft payload keeps its candidate', async () => {
    const draftId = await startDraft(P1);
    const applicationId = await submit(P1, 'A-0001');
    const outbox = await sw.outboxRows(DRIVE_A);
    const start = outbox.find((row) => row.application_id === -draftId && row.version === 1);
    const end = outbox.find((row) => row.application_id === -draftId && row.version > 1);
    expect(start).toBeDefined();
    expect(end).toBeDefined();
    // The 2 draft rows are locked by other transactions: the first run copies the application.
    const lockStart = await lockOutboxRow(start?.id ?? 0);
    const lockEnd = await lockOutboxRow(end?.id ?? 0);
    try {
      expect((await copy()).processed).toBe(1);
      expect(await rowsOfCandidate(P1)).toMatchObject([{ application_id: applicationId }]);
      // The start of the draft comes after the application: the draft row gets no candidate.
      await lockStart.release();
      const second = await copy();
      expect(second.status).toBe('copied');
      expect(second.processed).toBe(1);
      expect(await rowOf(-draftId)).toMatchObject({ candidate_id: null, deleted: false });
      expect(await rowsOfCandidate(P1)).toMatchObject([{ application_id: applicationId }]);
    } finally {
      await lockStart.release().catch(() => undefined);
      await lockEnd.release();
    }
    expect((await copy()).processed).toBe(1);

    const rows = await rowsOfCandidate(P1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      application_id: applicationId,
      application_state: 'submitted',
      deleted: false,
    });
    expect(await rowOf(-draftId)).toMatchObject({ candidate_id: null, deleted: true });
  });

  it('TC-R1-23-46 the rebuild makes the rows of the drafts that are not submitted', async () => {
    const draft1 = await startDraft(P1);
    const draft2 = await startDraft(P2);
    const application2 = await submit(P2, 'A-0002');
    await copy();
    await world.guardOff(CENTRAL, async (admin) => {
      await admin.query('delete from candidate_summary');
    });

    expect((await rebuild()).status).toBe('rebuilt');

    const rows = await driveRows();
    expect(rows.map((row) => row.application_id)).toStrictEqual([-draft1, application2]);
    expect(rows[0]).toMatchObject({
      candidate_id: P1,
      application_no: null,
      application_state: 'draft',
      payment_state: null,
      current_stage: null,
      version: 1,
      deleted: false,
      changed_at: await createdAtOf(draft1),
    });
    expect(rows[1]).toMatchObject({
      candidate_id: P2,
      application_no: 'A-0002',
      application_state: 'submitted',
      deleted: false,
    });
    expect(rows.some((row) => row.application_id === -draft2)).toBe(false);
    for (const candidate of [P1, P2]) {
      expect(await rowsOfCandidate(candidate)).toHaveLength(1);
    }
    expect(await rebuild()).toMatchObject({ written: 0, deleted: 0 });

    // The orphan step: the draft of P1 is submitted and the draft of P3 is gone, and the copy has
    // not run (the outbox rows are marked). The rebuild marks both draft rows deleted.
    const draft3 = await startDraft(P3);
    await copy();
    const application1 = await submit(P1, 'A-0001');
    await deleteDraft(P3);
    await world.guardOff(DRIVE_A, async (admin) => {
      await admin.query(
        'update summary_outbox set processed_at = now() where processed_at is null',
      );
    });

    expect(await rebuild()).toMatchObject({ status: 'rebuilt', deleted: 2 });

    expect(await rowOf(-draft1)).toMatchObject({ candidate_id: null, deleted: true });
    expect(await rowOf(-draft3)).toMatchObject({ candidate_id: null, deleted: true });
    expect(await rowsOfCandidate(P1)).toMatchObject([
      { application_id: application1, application_state: 'submitted', deleted: false },
    ]);
    expect(await rowsOfCandidate(P3)).toStrictEqual([]);
    expect(await rebuild()).toMatchObject({ written: 0, deleted: 0 });
  });

  // Item plan L14 (b) in the rebuild: an application of the candidate without the submit of the
  // draft (for example a row of an import). The draft row does not take the candidate.
  it('TC-R1-23-46 (guard) the rebuild gives a draft row no candidate of an application', async () => {
    const draftId = await startDraft(P1);
    await sw.change(DRIVE_A, 'A-0001', async (trx) => {
      await sql`insert into application (application_no, name, candidate_id, state, stage)
        values (${'A-0001'}, ${'Test applicant'}, ${P1}, ${'submitted'}, ${'application'})`.execute(
        trx,
      );
    });
    await world.guardOff(DRIVE_A, async (admin) => {
      await admin.query(
        'update summary_outbox set processed_at = now() where processed_at is null',
      );
    });

    expect(await rebuild()).toMatchObject({ status: 'rebuilt' });

    expect(await rowsOfCandidate(P1)).toMatchObject([
      { application_no: 'A-0001', application_state: 'submitted' },
    ]);
    expect(await rowOf(-draftId)).toMatchObject({ candidate_id: null, deleted: false });
  });

  it('TC-R1-23-49 the submit ends the draft row (lead answer L17)', async () => {
    const draftId = await startDraft(P1);
    await copy();
    await saveDraft(P1);
    await saveDraft(P1);
    const before = await sw.outboxRows(DRIVE_A);

    const applicationId = await submit(P1, 'A-0001');

    const added = (await sw.outboxRows(DRIVE_A)).slice(before.length);
    expect(added).toHaveLength(2);
    const draftRow = added.find((row) => row.application_id === -draftId);
    expect(draftRow?.version).toBe(4);
    expect(withoutTime(draftRow?.payload ?? {})).toStrictEqual(
      draftPayload(draftId, null, 4, true),
    );
    const applicationRow = added.find((row) => row.application_id === applicationId);
    expect(applicationRow?.payload).toMatchObject({ candidate_id: P1, deleted: false, version: 1 });

    await copy();
    const rows = await rowsOfCandidate(P1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      application_id: applicationId,
      application_state: 'submitted',
      deleted: false,
    });
    expect(await rowOf(-draftId)).toMatchObject({ candidate_id: null, deleted: true, version: 4 });

    const { logger } = recordingLogger();
    await runDriveStatistics({ centralDatabaseUrl: world.appUrl, logger });
    const counted = await withAdmin(world, CENTRAL, async (client) => {
      const found = await client.query<{ n: number }>(
        'select application_count as n from drive_statistic_run where drive_code = $1',
        [DRIVE],
      );
      return found.rows[0]?.n;
    });
    expect(counted).toBe(1);
  });

  it('TC-R1-23-47 (database) the trigger function and the check of the summary', async () => {
    const fn = await withAdmin(world, DRIVE_A, async (client) => {
      const found = await client.query<{ secdef: boolean; config: string[] | null }>(
        "select prosecdef as secdef, proconfig as config from pg_proc where proname = 'draft_summary_outbox_write'",
      );
      return found.rows;
    });
    expect(fn).toHaveLength(1);
    expect(fn[0]?.secdef).toBe(true);
    expect(fn[0]?.config).toEqual(
      expect.arrayContaining(['search_path=public, pg_temp', 'TimeZone=UTC']),
    );
    const rights = await withAdmin(world, DRIVE_A, async (client) => {
      const found = await client.query<{ insert: boolean; execute: boolean }>(
        "select has_table_privilege('prb_app', 'summary_outbox', 'insert') as insert, has_function_privilege('prb_app', 'draft_summary_outbox_write()', 'execute') as execute",
      );
      return found.rows[0];
    });
    expect(rights).toStrictEqual({ insert: false, execute: false });

    // A positive id with a null number breaks the check; a negative id with a null number does
    // not. As the superuser with no trigger (a test write).
    await world.guardOff(CENTRAL, async (admin: pg.Client) => {
      await admin.query(
        "insert into candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, changed_at, version) values ('drive_a', -7, 'cand-x', null, 'draft', now(), 1)",
      );
      await expect(
        admin.query(
          "insert into candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, changed_at, version) values ('drive_a', 7, 'cand-y', null, 'submitted', now(), 1)",
        ),
      ).rejects.toMatchObject({
        code: '23514',
        constraint: 'candidate_summary_application_no_check',
      });
    });
  });
});
