// The audit and the storage of the application draft (R1-14): each start and each save that
// changes the draft writes 1 audit event and 1 audit change in the drive database, and nothing
// else; the hash chain of the drive database stays whole; the row holds the answers and the
// confirmed profile values; a draft is not an application and has no summary row.
import { checkAuditChain } from '@prb/audit';
import { runSummaryCopy } from '@prb/summary';
import { MIGRATOR, driveDb, withAdmin, withLogin } from '@prb/test-world';
import { describe, expect, it } from 'vitest';
import type { Row } from './account-world.js';
import {
  EDU_B,
  EDU_W,
  P1,
  P1_FORM,
  SVC_H,
  SVC_N,
  T1,
  draftRow,
  driveChanges,
  driveEvents,
  driveRows,
  readDraft,
  saveSection,
  setClock,
  start,
  cand,
  useDraftWorld,
} from './draft-world.js';

const world = useDraftWorld();

const DBW = 'wbp_cons_2024';
const OTHER_DRIVES = ['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024'];
const TABLES = ['audit_event', 'audit_change'] as const;

describe('the audit and the storage of the application draft', () => {
  it('TC-R1-14-47 only a start and a save that changes the draft write an audit row', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1);
    const central = await w.auditCounts();

    expect((await start(c, p1.cookie, DBW)).status).toBe(201);
    expect((await start(c, p1.cookie, DBW)).status).toBe(200);
    expect((await readDraft(c, p1.cookie, DBW)).status).toBe(200);
    expect((await saveSection(c, p1.cookie, DBW, 'service', 1, SVC_N)).status).toBe(200);
    expect((await saveSection(c, p1.cookie, DBW, 'service', 1, SVC_N)).status).toBe(200);
    expect(
      (await saveSection(c, p1.cookie, DBW, 'service', 1, { ...SVC_N, nco: true })).status,
    ).toBe(409);
    expect(
      (await saveSection(c, p1.cookie, DBW, 'education', 2, { ...EDU_B, class_x_year: 2011 }))
        .status,
    ).toBe(422);
    expect((await saveSection(c, p1.cookie, DBW, 'education', 2, EDU_B)).status).toBe(200);

    const events = await driveEvents(w, DBW);
    expect(events.map((row) => row.action)).toEqual([
      'application.draft_started',
      'application.draft_saved',
      'application.draft_saved',
    ]);
    for (const event of events) {
      expect(event).toMatchObject({
        actor_role: 'candidate',
        actor_id: p1.id,
        object_type: 'application_draft',
        object_id: p1.id,
      });
    }
    expect(events[1]).toMatchObject({
      old_value: { section: 'service', values: {} },
      new_value: { section: 'service', values: SVC_N },
    });
    const changes = await driveChanges(w, DBW);
    // R1-23 (drive 0014): the start writes the outbox row of the draft; a save writes none.
    expect(changes.map((row) => [row.table_name, row.operation])).toEqual([
      ['application_draft', 'INSERT'],
      ['summary_outbox', 'INSERT'],
      ['application_draft', 'UPDATE'],
      ['application_draft', 'UPDATE'],
    ]);
    expect(await w.auditCounts()).toStrictEqual(central);
    for (const code of OTHER_DRIVES) {
      expect(await driveEvents(w, code), code).toEqual([]);
      expect(await driveChanges(w, code), code).toEqual([]);
    }

    // The link job and the chain check of the drive database.
    await w.pg.link(driveDb(DBW));
    for (const table of TABLES) {
      const result = await checkAuditChain({ url: w.pg.appUrl, database: driveDb(DBW), table });
      expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
    }

    // Review Focus line 3: a change with SQL is in the audit too.
    await withLogin(w.pg, MIGRATOR, driveDb(DBW), (client) =>
      client.query(
        'update application_draft set field_values = field_values || \'{"nco": true}\'::jsonb where candidate_id = $1',
        [p1.id],
      ),
    );
    const direct = (await driveChanges(w, DBW)).slice(4);
    expect(direct).toHaveLength(1);
    expect(direct[0]).toMatchObject({
      table_name: 'application_draft',
      operation: 'UPDATE',
      db_user: 'prb_migrator',
    });
  });

  it('TC-R1-14-48 the row holds the answers and the profile values; nothing else holds them', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1);
    const service = {
      ...SVC_H(3, 0, 0),
      msp: true,
      msp_from: '2021-06-01',
      msp_to: '2023-06-01',
    };

    expect((await start(c, p1.cookie, DBW)).status).toBe(201);
    expect((await saveSection(c, p1.cookie, DBW, 'personal', 1, {})).status).toBe(200);
    const saved = await saveSection(c, p1.cookie, DBW, 'service', 2, service);
    expect(saved.status, saved.text).toBe(200);
    expect((await saveSection(c, p1.cookie, DBW, 'education', 3, EDU_B)).status).toBe(200);

    const row = await draftRow(w, DBW, p1.id);
    expect(row).toMatchObject({
      candidate_id: p1.id,
      config_version: 1,
      rules_version: 'wbp_cons_2024.v1',
      version: 4,
      saved_sections: ['personal', 'service', 'education'],
    });
    expect(row?.created_at).toBeInstanceOf(Date);
    expect(row?.updated_at).toBeInstanceOf(Date);
    // Planner decision P1: the 5 profile values are stored too.
    expect(row?.field_values).toStrictEqual({ ...P1_FORM, ...service, ...EDU_W });
    expect(await driveRows(w, DBW, 'application')).toEqual([]);
    // R1-23 (drive 0014): 1 outbox row of the draft key; it holds no answer of the draft.
    const outbox = await driveRows(w, DBW, 'summary_outbox');
    expect(outbox).toHaveLength(1);
    expect(Object.keys(outbox[0]?.payload as Row).sort()).toEqual([
      'application_id',
      'application_no',
      'application_state',
      'candidate_id',
      'changed_at',
      'current_stage',
      'deleted',
      'payment_state',
      'version',
    ]);
    for (const code of OTHER_DRIVES) {
      expect(await driveRows(w, code, 'application_draft'), code).toEqual([]);
    }
    const dump = await w.dump();
    for (const value of ['2021-06-01', '2023-06-01']) expect(dump).not.toContain(value);
    const canDelete = await withAdmin(w.pg, driveDb(DBW), async (client) => {
      const result = await client.query<{ allowed: boolean }>(
        "select has_table_privilege('prb_app', 'application_draft', 'DELETE') as allowed",
      );
      return result.rows[0]?.allowed;
    });
    expect(canDelete).toBe(false);
  });

  // R1-23 (owner decision 2026-12-15, drive 0014): the draft has 1 summary row with the state
  // draft, the negative draft id and no number; still no application. A save changes nothing.
  it('TC-R1-14-09 the summary copy job finds no application in a draft', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await cand(w, c, P1);
    expect((await start(c, p1.cookie, DBW)).status).toBe(201);
    const lines: { event: unknown }[] = [];
    const logger = {
      info: (fields: object) => lines.push({ event: (fields as { event?: unknown }).event }),
      error: (fields: object) => lines.push({ event: (fields as { event?: unknown }).event }),
    };
    const summaryRows = (): Promise<Row[]> =>
      w.central(
        async (client) =>
          (
            await client.query<Row>(
              'select * from candidate_summary where candidate_id = $1 and drive_code = $2',
              [p1.id, DBW],
            )
          ).rows,
      );
    const expectNoApplication = async (): Promise<void> => {
      const outbox = await driveRows(w, DBW, 'summary_outbox');
      expect(outbox).toHaveLength(1);
      expect(Number(outbox[0]?.application_id)).toBeLessThan(0);
      expect(await driveRows(w, DBW, 'application')).toEqual([]);
      const summary = await summaryRows();
      expect(summary).toHaveLength(1);
      expect(summary[0]).toMatchObject({
        application_no: null,
        application_state: 'draft',
        version: '1',
        deleted: false,
      });
      expect(Number(summary[0]?.application_id)).toBeLessThan(0);
    };

    await runSummaryCopy({ centralDatabaseUrl: w.pg.appUrl, logger });
    await expectNoApplication();
    expect((await saveSection(c, p1.cookie, DBW, 'service', 1, SVC_N)).status).toBe(200);
    await runSummaryCopy({ centralDatabaseUrl: w.pg.appUrl, logger });
    await expectNoApplication();
    expect(lines.filter((line) => line.event === 'summary_drive_failed')).toEqual([]);
  });
});
