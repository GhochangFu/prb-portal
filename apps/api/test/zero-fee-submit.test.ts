// The final submit of a zero-fee application (R1-69): the payment state comes from the fee of the
// rule engine (paymentStateOf), the row, the outbox, the summary and the audit event record it,
// and the draft view gives it. A fee drive keeps the behaviour of R1-16.
import { isApplicationComplete, parseDraftView } from '@prb/application';
import { checkAuditChain } from '@prb/audit';
import { F1 } from '@prb/files/test-support';
import { runSummaryCopy } from '@prb/summary';
import { driveDb, withAdmin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ApiApp, Row } from './account-world.js';
import { logTexts } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import {
  B0,
  D4_SECTIONS,
  P1,
  T1,
  applicationOf,
  cand,
  changePersonal,
  countsOf,
  digestOf,
  draftD4,
  driveChanges,
  driveEvents,
  driveRows,
  fillDraft,
  readDraft,
  saveSection,
  setAccountName,
  setClock,
  start,
  submit,
  useSubmitWorld,
} from './submit-world.js';
import { PS, Z0, ZM, draftOn, feeDrive } from './zero-fee-world.js';
import { expectNotInText } from './helpers.js';

const world = useSubmitWorld();

const DBW = 'wbp_cons_2024';

async function setup(): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  setClock(w, T1);
  await feeDrive(w, Z0);
  await feeDrive(w, ZM);
  return { w, c: await w.c() };
}

function expectOk(res: request.Response): Record<string, unknown> {
  expect(res.status, res.text).toBe(200);
  return res.body as Record<string, unknown>;
}

function expectError(res: request.Response, status: number, error: string): void {
  expect(res.status, res.text).toBe(status);
  expect(res.body).toStrictEqual({ error, requestId: res.headers['x-request-id'] });
}

// The submit of TC-R1-69-07: P1 with D4 on t_nofee_2024.
async function zeroSubmit(w: ProfileWorld, c: ApiApp) {
  const p1 = await draftOn(w, c, Z0);
  const body = expectOk(await submit(c, p1.cookie, Z0, B0(p1.version)));
  return { p1, body };
}

describe('the final submit of a zero-fee application', () => {
  it('TC-R1-69-07 zero-fee submit: complete at the submit', async () => {
    const { w, c } = await setup();
    expect(await driveRows(w, Z0, 'application')).toEqual([]);
    const { p1, body } = await zeroSubmit(w, c);
    expect(body).toMatchObject({
      state: 'submitted',
      applicationNo: 'TN240000001',
      paymentState: 'not_required',
      fee: { onlinePaise: 0 },
      submittedAt: '2024-03-10T06:30:00.000Z',
    });
    expect(await driveRows(w, Z0, 'application')).toHaveLength(1);
    const row = await applicationOf(w, Z0, p1.id);
    expect(row).toMatchObject({ state: 'submitted', fee: '0.00', payment_state: 'not_required' });
    expect((row?.submitted_at as Date).toISOString()).toBe(T1);
    expect(isApplicationComplete(row?.state as string, row?.payment_state as string)).toBe(true);
    // No payment row: the drive database has no payment table.
    const tables = await withAdmin(w.pg, driveDb(Z0), async (client) => {
      const result = await client.query<Row>(
        "select table_name from information_schema.tables where table_schema = 'public' and table_name like 'payment%'",
      );
      return result.rows;
    });
    expect(tables).toEqual([]);
  });

  it('TC-R1-69-08 fee drive: no change from R1-16', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const body = expectOk(await submit(c, p1.cookie, DBW, B0(p1.version)));
    expect(body).toMatchObject({ applicationNo: 'WC240000001', paymentState: 'pending' });
    const row = await applicationOf(w, DBW, p1.id);
    expect(row).toMatchObject({ fee: '170.00', payment_state: 'pending', state: 'submitted' });
    expect(isApplicationComplete(row?.state as string, row?.payment_state as string)).toBe(false);
  });

  it('TC-R1-69-09 the fee of the category decides (mixed drive)', async () => {
    const { w, c } = await setup();
    const p1 = await draftOn(w, c, ZM);
    expectOk(await submit(c, p1.cookie, ZM, B0(p1.version)));
    expect(await applicationOf(w, ZM, p1.id)).toMatchObject({
      application_no: 'TM240000001',
      fee: '170.00',
      payment_state: 'pending',
    });
    const ps = await draftOn(w, c, ZM, PS, 'RINA SARDAR');
    const body = expectOk(await submit(c, ps.cookie, ZM, B0(ps.version)));
    expect(body.paymentState).toBe('not_required');
    expect(await applicationOf(w, ZM, ps.id)).toMatchObject({
      application_no: 'TM240000002',
      fee: '0.00',
      payment_state: 'not_required',
    });
    // On wbp_cons_2024 the processing charge of SC is a fee.
    const cons = await draftD4(w, c, PS, 'RINA SARDAR');
    expectOk(await submit(c, cons.cookie, DBW, B0(cons.version)));
    expect(await applicationOf(w, DBW, cons.id)).toMatchObject({
      fee: '20.00',
      payment_state: 'pending',
    });
  });

  it('TC-R1-69-10 the fee comes from the values at the submit', async () => {
    const { w, c } = await setup();
    const ps = await draftOn(w, c, ZM, PS, 'RINA SARDAR');
    const d = await digestOf(c, ps.cookie, ZM);
    await changePersonal(w, ps.cookie, { category: 'UR' });
    const old = await submit(c, ps.cookie, ZM, { ...B0(ps.version), checklistDigest: d });
    expectError(old, 409, 'profile_changed');
    expect(await applicationOf(w, ZM, ps.id)).toBeUndefined();
    const saved = await saveSection(c, ps.cookie, ZM, 'personal', ps.version, {});
    expect(saved.status, saved.text).toBe(200);
    const version = (saved.body as { version: number }).version;
    const body = expectOk(await submit(c, ps.cookie, ZM, B0(version)));
    expect(body.paymentState).toBe('pending');
    expect(await applicationOf(w, ZM, ps.id)).toMatchObject({
      caste: 'G',
      fee: '170.00',
      payment_state: 'pending',
    });
  });

  it('TC-R1-69-11 a refused zero-fee submit writes nothing', async () => {
    const { w, c } = await setup();
    const made = await cand(w, c, P1);
    const p1 = await fillDraft(c, made, Z0, D4_SECTIONS, [['photo', F1]], ['photo']);
    const before = await countsOf(w, Z0, p1.id);
    const res = await submit(c, p1.cookie, Z0, B0(p1.version));
    expect(res.status, res.text).toBe(409);
    expect(res.body).toStrictEqual({
      error: 'upload_incomplete',
      slots: ['signature'],
      requestId: res.headers['x-request-id'],
    });
    expect(await countsOf(w, Z0, p1.id)).toStrictEqual(before);
    expect(await driveRows(w, Z0, 'application')).toEqual([]);
  });

  it('TC-R1-69-15 not_required reaches the summary', async () => {
    const { w, c } = await setup();
    const { p1 } = await zeroSubmit(w, c);
    // R1-23 (drive 0014, L17): the start and the submit of the draft write 2 rows of the draft key
    // (the negative draft id); the application has 1 row.
    const all = await driveRows(w, Z0, 'summary_outbox');
    expect(all).toHaveLength(3);
    expect(
      all
        .filter((row) => Number(row.application_id) < 0)
        .map((row) => [(row.payload as Row).candidate_id, (row.payload as Row).deleted]),
    ).toEqual([
      [p1.id, false],
      [null, true],
    ]);
    const outbox = all.filter((row) => Number(row.application_id) > 0);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.payload).toMatchObject({
      application_no: 'TN240000001',
      application_state: 'submitted',
      payment_state: 'not_required',
      candidate_id: p1.id,
      version: 1,
      deleted: false,
    });
    expect(outbox[0]?.processed_at).toBeNull();
    const logger = { info: () => undefined, error: () => undefined };
    await runSummaryCopy({ centralDatabaseUrl: w.pg.appUrl, logger });
    const summary = await w.central(
      async (client) =>
        (
          await client.query<Row>(
            'select * from candidate_summary where candidate_id = $1 and drive_code = $2',
            [p1.id, Z0],
          )
        ).rows,
    );
    expect(summary).toHaveLength(1);
    expect(summary[0]).toMatchObject({
      application_state: 'submitted',
      payment_state: 'not_required',
    });
    for (const row of await driveRows(w, Z0, 'summary_outbox')) {
      expect(row.processed_at).not.toBeNull();
    }
  });

  it('TC-R1-69-16 audit rows of a zero-fee submit', async () => {
    const { w, c } = await setup();
    const p1 = await draftOn(w, c, Z0);
    const before = await driveEvents(w, Z0);
    expectOk(await submit(c, p1.cookie, Z0, B0(p1.version)));
    const events = (await driveEvents(w, Z0)).slice(before.length);
    expect(events).toHaveLength(1);
    const row = await applicationOf(w, Z0, p1.id);
    expect(events[0]).toMatchObject({
      action: 'application.submitted',
      object_type: 'application',
      object_id: row?.id,
      actor_id: p1.id,
      actor_role: 'candidate',
    });
    expect(events[0]?.new_value).toMatchObject({
      applicationNo: 'TN240000001',
      paymentState: 'not_required',
      configVersion: 1,
      rulesVersion: 't_nofee_2024.v1',
    });
    const inserts = await driveChanges(w, Z0, 'application');
    expect(inserts.map((change) => change.operation)).toEqual(['INSERT']);
    const newRow = inserts[0]?.new_row as Row;
    expect(newRow.payment_state).toBe('not_required');
    expect(Number(newRow.fee)).toBe(0);
    const drafts = (await driveChanges(w, Z0, 'application_draft')).filter(
      (change) => change.txid === inserts[0]?.txid,
    );
    expect(drafts.map((change) => change.operation)).toEqual(['UPDATE']);
    await w.pg.link(driveDb(Z0));
    for (const table of ['audit_event', 'audit_change'] as const) {
      const result = await checkAuditChain({ url: w.pg.appUrl, database: driveDb(Z0), table });
      expect(result, table).toMatchObject({ status: 'ok' });
    }
  });

  it('TC-R1-69-17 audit of a fee submit', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const before = await driveEvents(w, DBW);
    expectOk(await submit(c, p1.cookie, DBW, B0(p1.version)));
    const events = (await driveEvents(w, DBW)).slice(before.length);
    expect(events).toHaveLength(1);
    expect(events[0]?.new_value).toMatchObject({
      applicationNo: 'WC240000001',
      paymentState: 'pending',
    });
  });

  it('TC-R1-69-18 a second zero-fee submit gives the same answer', async () => {
    const { w, c } = await setup();
    const { p1, body: first } = await zeroSubmit(w, c);
    const counts = await countsOf(w, Z0, p1.id);
    const again = expectOk(await submit(c, p1.cookie, Z0, B0(p1.version)));
    const other = expectOk(await submit(c, p1.cookie, Z0, { ...B0(1), place: 'Howrah' }));
    expect(again).toStrictEqual(first);
    expect(other).toStrictEqual(first);
    expect(await countsOf(w, Z0, p1.id)).toStrictEqual(counts);
    expect(await applicationOf(w, Z0, p1.id)).toMatchObject({
      payment_state: 'not_required',
      place: 'Kolkata',
    });
  });

  it('TC-R1-69-20 paymentState in the DraftView', async () => {
    const { w, c } = await setup();
    // (a) A draft that is not submitted.
    const p1 = await draftOn(w, c, Z0);
    const views: Record<string, unknown>[] = [];
    for (const res of [await readDraft(c, p1.cookie, Z0), await start(c, p1.cookie, Z0)]) {
      const body = expectOk(res);
      expect(body.paymentState).toBeNull();
      views.push(body);
    }
    // (b) After the submit.
    expectOk(await submit(c, p1.cookie, Z0, B0(p1.version)));
    for (const res of [await readDraft(c, p1.cookie, Z0), await start(c, p1.cookie, Z0)]) {
      const body = expectOk(res);
      expect(body).toMatchObject({ paymentState: 'not_required', fee: { onlinePaise: 0 } });
      views.push(body);
    }
    // (c) A fee drive after the submit.
    const d4 = await draftD4(w, c);
    expectOk(await submit(c, d4.cookie, DBW, B0(d4.version)));
    for (const res of [await readDraft(c, d4.cookie, DBW), await start(c, d4.cookie, DBW)]) {
      const body = expectOk(res);
      expect(body).toMatchObject({ paymentState: 'pending', fee: { onlinePaise: 17000 } });
      views.push(body);
    }
    for (const view of views) expect(parseDraftView(view)).not.toBeNull();
  });

  it('TC-R1-69-21 the browser cannot set the fee or the state', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const before = await countsOf(w, DBW, p1.id);
    const answers = [
      await submit(c, p1.cookie, DBW, { ...B0(p1.version), paymentState: 'not_required' }),
      await submit(c, p1.cookie, DBW, { ...B0(p1.version), fee: 0 }),
    ];
    for (const res of answers) expectError(res, 400, 'bad_request');
    const none = await submit(c, undefined, DBW, B0(p1.version));
    expect(none.status, none.text).toBe(401);
    expect(await countsOf(w, DBW, p1.id)).toStrictEqual(before);
    for (const res of [...answers, none]) {
      for (const text of ['stack', 'SQL', '23514']) expectNotInText(res.text, text);
    }
    expectOk(await submit(c, p1.cookie, DBW, B0(p1.version)));
    expect(await applicationOf(w, DBW, p1.id)).toMatchObject({
      payment_state: 'pending',
      fee: '170.00',
    });
  });

  it('TC-R1-69-22 another candidate cannot read the state', async () => {
    const { w, c } = await setup();
    await zeroSubmit(w, c);
    const p3 = await cand(w, c, P1);
    await setAccountName(w, p3.id, 'RAHUL DAS');
    const res = await readDraft(c, p3.cookie, Z0);
    expectError(res, 404, 'draft_not_found');
    for (const text of ['TN240000001', 'not_required', 'ANANYA']) {
      expect(res.text).not.toContain(text);
    }
  });

  it('R1-69 P5 a stored payment state that the portal does not know', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    expectOk(await submit(c, p1.cookie, DBW, B0(p1.version)));
    await w.pg.guardOff(driveDb(DBW), async (client) => {
      await client.query(
        "update public.application set payment_state = 'p1' where candidate_id = $1",
        [p1.id],
      );
    });
    const res = await readDraft(c, p1.cookie, DBW);
    expect(res.status, res.text).toBe(500);
    expect(res.text).not.toContain('p1');
    const events = logTexts().lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(events.filter((line) => line.event === 'application_draft_failed')).toHaveLength(1);
  });
});
