// R1-84 and R1-86: the edit count and the config version of an application in the candidate
// summary: the copy job, the rebuild job and the 2 reads. All values are invented test data.
import { F1, F2, driveDb, insertApplications, withAdmin, type AuditWorld } from '@prb/test-world';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  readApplicationsOfCandidates,
  readCandidateApplications,
  runSummaryCopy,
  runSummaryRebuild,
} from '../src/index.js';
import {
  recordingLogger,
  startSummaryWorld,
  type SummaryRow,
  type SummaryWorld,
} from './support/world.js';

const CENTRAL = 'prb_central';
const DRIVE_A = driveDb('drive_a');

let sw: SummaryWorld;
let world: AuditWorld;

beforeAll(async () => {
  sw = await startSummaryWorld();
  world = sw.world;
});

afterAll(async () => {
  await world.stop();
});

// 1 application of drive_a, copied: the summary row has version 1.
beforeEach(async () => {
  await sw.stateB();
  await insertApplications(sw.change, DRIVE_A, F1.slice(0, 1));
  await setApplication({ configVersion: 1 });
  await copy();
});

const deps = () => ({ centralDatabaseUrl: world.appUrl, logger: recordingLogger().logger });

async function copy(): Promise<{ processed: number; written: number }> {
  const { entries } = await runSummaryCopy(deps());
  const entry = entries.find((e) => e.drive === 'drive_a');
  expect(entry?.status).toBe('copied');
  return { processed: entry?.processed ?? -1, written: entry?.written ?? -1 };
}

// A change of the application, as the edit of R1-22 or the move of R1-54.
function setApplication(values: { editCount?: number; configVersion?: number }): Promise<void> {
  return sw.change(DRIVE_A, 'edit', async (trx) => {
    await sql`update application set
      edit_count = coalesce(${values.editCount ?? null}::integer, edit_count),
      config_version = coalesce(${values.configVersion ?? null}::integer, config_version)`.execute(
      trx,
    );
  });
}

async function row(): Promise<SummaryRow> {
  const found = (await sw.summaryRows()).find((r) => r.drive_code === 'drive_a');
  if (found === undefined) throw new Error('no summary row');
  return found;
}

// The 2 values of the summary row, changed as the superuser.
function setSummary(editCount: number | null, configVersion: number | null): Promise<unknown> {
  return withAdmin(world, CENTRAL, (client) =>
    client.query(
      "update candidate_summary set edit_count = $1, config_version = $2 where drive_code = 'drive_a'",
      [editCount, configVersion],
    ),
  );
}

// 1 more outbox row: the payload of the last row, changed.
function addPayload(change: (payload: Record<string, unknown>) => Record<string, unknown>) {
  return withAdmin(world, DRIVE_A, async (client) => {
    const last = await client.query<{ payload: Record<string, unknown> }>(
      'select payload from summary_outbox order by id desc limit 1',
    );
    const payload = change(last.rows[0]?.payload ?? {});
    await client.query(
      'insert into summary_outbox (application_id, version, payload) values ($1, $2, $3::jsonb)',
      [payload.application_id, payload.version, JSON.stringify(payload)],
    );
  });
}

function withoutCount(payload: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(payload).filter(([key]) => key !== 'edit_count' && key !== 'config_version'),
  );
}

describe('the edit count and the config version in the summary', () => {
  it('TC-R1-84-06 the copy writes the 2 values, then the new count after an edit', async () => {
    expect(await row()).toMatchObject({ edit_count: 0, config_version: 1 });
    await setApplication({ editCount: 1 });
    expect(await copy()).toEqual({ processed: 1, written: 1 });
    expect(await row()).toMatchObject({ edit_count: 1, config_version: 1 });
    await setApplication({ configVersion: 2 });
    await copy();
    expect(await row()).toMatchObject({ edit_count: 1, config_version: 2 });
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
  });

  it('TC-R1-84-07 the payload of the migration (equal version) fills a row that has no count', async () => {
    await setSummary(null, null);
    const before = await row();
    await addPayload((payload) => payload);
    expect(await copy()).toEqual({ processed: 1, written: 1 });
    const after = await row();
    expect(after).toMatchObject({ edit_count: 0, config_version: 1 });
    // The other columns stay; only the time of the copy can be new.
    const known = { edit_count: 0, config_version: 1, copied_at: after.copied_at };
    expect(after).toEqual({ ...before, ...known });
    await addPayload((payload) => payload);
    expect(await copy(), 'a second run').toEqual({ processed: 1, written: 0 });
  });

  it('TC-R1-84-07 the old payload and the payload of the migration in 1 batch: the later one counts', async () => {
    await setSummary(null, null);
    await addPayload(withoutCount);
    await addPayload((payload) => ({ ...payload, edit_count: 1, config_version: 3 }));
    expect(await copy()).toEqual({ processed: 2, written: 1 });
    expect(await row()).toMatchObject({ edit_count: 1, config_version: 3 });
  });

  it('TC-R1-84-08 an old payload of the same version does not clear the count', async () => {
    await addPayload(withoutCount);
    expect(await copy()).toEqual({ processed: 1, written: 0 });
    expect(await row()).toMatchObject({ edit_count: 0, config_version: 1 });
    // The same payload with an other value repairs the row and keeps the count.
    await withAdmin(world, CENTRAL, (client) =>
      client.query(
        "update candidate_summary set payment_state = 'wrong' where drive_code = 'drive_a'",
      ),
    );
    await addPayload(withoutCount);
    expect(await copy()).toEqual({ processed: 1, written: 1 });
    expect(await row()).toMatchObject({ edit_count: 0, config_version: 1 });
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
  });

  it('TC-R1-84-09 the rebuild gives each row the values of its application', async () => {
    const rebuilt = async () => {
      const { entries } = await runSummaryRebuild(deps(), { driveCode: 'drive_a' });
      return entries[0];
    };
    for (const [editCount, configVersion] of [
      [null, null],
      [7, 1],
      [0, 9],
    ] as const) {
      const wrong = `${String(editCount)} and ${String(configVersion)}`;
      await setSummary(editCount, configVersion);
      expect(await rebuilt(), wrong).toMatchObject({ status: 'rebuilt', written: 1 });
      expect(await row(), wrong).toMatchObject({ edit_count: 0, config_version: 1 });
    }
    expect(await rebuilt()).toMatchObject({ written: 0, unchanged: 1 });
    expect(await sw.summaryMismatches('drive_a')).toBe(0);
  });

  it('TC-R1-84-10 the 2 reads give editCount and configVersion', async () => {
    await insertApplications(sw.change, driveDb('drive_b'), F2.slice(0, 1));
    await setApplication({ editCount: 1 });
    await copy();
    const candidateId = (await row()).candidate_id ?? '';
    const db = world.appDb(CENTRAL);
    const list = await readCandidateApplications(db, candidateId);
    expect(list.find((r) => r.driveCode === 'drive_a')).toMatchObject({
      editCount: 1,
      configVersion: 1,
    });
    const map = await readApplicationsOfCandidates(db, [candidateId]);
    expect(map.get(candidateId)).toEqual(list);
  });
});
