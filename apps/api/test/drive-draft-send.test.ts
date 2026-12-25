// The send of a configuration draft and its cancel through the API (R1-108, design §8.4, §10, §14):
// the check of the send, the sent draft that nobody changes, the cancel and the limit of a day.
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import type { Transaction } from 'kysely';
import { sql } from 'kysely';
import { describe, expect, it } from 'vitest';
import {
  NO_ID,
  accept,
  cancelOf,
  cancelSend,
  d1,
  d2,
  discard,
  draftRows,
  editor,
  fullFee,
  getDraft,
  matrixInput,
  names,
  nextVersion,
  nothingWritten,
  requestRows,
  save,
  saveMatrix,
  sendDraft,
  sent,
  started,
  stateOf,
  useDraftWorld,
} from './drive-draft-world.js';
import type { PublishName, PublishWorld } from './publish-world.js';
import { both, split } from './race-helpers.js';
import {
  IPA,
  eventsOf,
  expectActor,
  expectError,
  withBlockedAudit,
  type Row,
} from './staff-world.js';

const world = useDraftWorld();

const CENTRAL = 'prb_central';
const REASON = 'Order 12/2026: send the new fee';

// Sets the state of a request as the process does it, as the superuser with no guard.
function setRequest(w: PublishWorld, id: string, state: string, code: string | null = null) {
  return w.pg.guardOff(CENTRAL, (c) =>
    c.query(
      "update public.drive_config_record_request set state = $2, claimed_at = now(), finished_at = case when $2 = 'running' then null else now() end, result_code = $3 where id = $1",
      [id, state, code],
    ),
  );
}

const personOf = (w: PublishWorld, name: PublishName) => {
  const { id, name: text } = w.account(name).account;
  return { id, name: text };
};

describe('the send of a draft', () => {
  it('TC-R1-108-72 a super admin sends a draft that passes the check', async () => {
    const w = world();
    const good = editor(w, await d1(w));
    await good.save(names('KP Constable 2027'));
    const error = editor(w, await started(w, { driveCode: 'kp_cons_2028' }));
    await error.save(names('KP 2028', ''));
    const change = editor(w, await started(w, { driveCode: 'kp_cons_2029' }));
    await change.save(fullFee(change.body, 16_000));
    expect(good.body).toMatchObject({ request: null, database: 'none', newerVersion: null });
    const { contentHash } = await good.check();

    for (const name of ['SA1', 'PA1', 'PU1'] as const) await w.cookie(name);
    const before = await stateOf(w);
    const body = { revision: 2, reason: REASON };
    for (const { id } of [good, error, change]) {
      for (const name of ['PA1', 'PU1'] as const) {
        expectError(await sendDraft(w, id, body, name), 403, 'forbidden');
      }
    }
    for (const { id } of [error, change]) {
      expectError(await sendDraft(w, id, body), 422, 'config_draft_not_passed');
    }
    for (const [reason, code] of [
      [undefined, 'reason_required'],
      [' \n ', 'reason_required'],
      ['😀'.repeat(1001), 'reason_too_long'],
    ] as const) {
      expectError(await sendDraft(w, good.id, { ...body, reason }), 422, code);
    }
    for (const wrong of [
      { reason: REASON },
      { ...body, revision: 0 },
      { ...body, revision: '2' },
      { ...body, reason: 'a\u0000b' },
      { ...body, contentHash },
      { ...body, version: 1 },
    ]) {
      expectError(await sendDraft(w, good.id, wrong), 400, 'bad_request');
    }
    expectError(await sendDraft(w, NO_ID, body), 404, 'config_draft_not_found');
    expectError(await sendDraft(w, good.id, { ...body, revision: 1 }), 409, 'config_draft_changed');
    await nothingWritten(w, before);

    const res = await sendDraft(w, good.id, { ...body, reason: ' Order\u2028\n12/2026 ' });
    expect(res.status, res.text).toBe(200);
    const [row, ...rest] = await requestRows(w);
    if (row === undefined) throw new Error('no request row');
    expect(rest).toStrictEqual([]);
    expect(row).toMatchObject({
      draft_id: good.id,
      drive_code: 'kp_cons_2027',
      version: 1,
      draft_revision: 2,
      content_hash: contentHash,
      reason: 'Order 12/2026',
      state: 'queued',
    });
    expect(res.body).toStrictEqual({
      ...good.body,
      state: 'sent',
      request: {
        id: row.id,
        state: 'queued',
        version: 1,
        requestedBy: personOf(w, 'SA1'),
        requestedAt: (row.requested_at as Date).toISOString(),
        finishedAt: null,
        resultCode: null,
        expectedVersion: null,
        versionStored: false,
      },
    });
    expect(await getDraft(w, good.id, 'PA1')).toStrictEqual(res.body);
    const lines = eventsOf(w.M, 'drive_draft_sent');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ draftId: good.id });
    expect(w.M.logs.lines.join('\n')).not.toContain('Order 12/2026');
  });

  it('TC-R1-108-125 (sent) the event has the content hash and the source of the draft', async () => {
    const w = world();
    const draft = await d2(w);
    const res = await sendDraft(w, draft.id, { revision: 1, reason: REASON }, 'SA2');
    expect(res.status, res.text).toBe(200);
    const [row] = await requestRows(w);
    const [event, ...rest] = await w.auditEvents('drive_config_draft.sent');
    if (event === undefined) throw new Error('no event');
    expect(rest).toStrictEqual([]);
    expectActor(event, w.account('SA2').account, IPA, res);
    expect(event).toMatchObject({
      object_type: 'drive_config_draft',
      object_id: draft.id,
      reason: REASON,
    });
    expect(event.new_value).toStrictEqual({
      requestId: row?.id,
      driveCode: 'kp_cons_2024',
      version: 4,
      revision: 1,
      contentHash: row?.content_hash,
      sourceDrive: 'kp_cons_2024',
      sourceVersion: 1,
    });
    // The versions 2 and 3 are not in the draft.
    expect(res.body).toMatchObject({ database: 'ready', newerVersion: 3 });
  });

  it('TC-R1-108-72 (race) of 2 sends at the same time, exactly 1 is stored', async () => {
    const w = world();
    const draft = await d1(w);
    for (const name of ['SA1', 'SA2'] as const) await w.cookie(name);
    const body = { revision: 1, reason: REASON };
    const answers = await both(
      () => sendDraft(w, draft.id, body, 'SA1'),
      () => sendDraft(w, draft.id, body, 'SA2'),
    );
    const { lost } = split(answers, 'send');
    expectError(lost, 409, 'config_draft_closed');
    expect(await requestRows(w)).toHaveLength(1);
    expect(await w.auditEvents('drive_config_draft.sent')).toHaveLength(1);

    const other = await started(w, { driveCode: 'kp_cons_2028' });
    const before = await stateOf(w);
    const blocked = await withBlockedAudit(w, 'drive_config_draft.sent', () =>
      sendDraft(w, other.id, body),
    );
    expectError(blocked, 500, 'internal_error');
    await nothingWritten(w, before);
  });

  it('TC-R1-108-76 nobody changes a sent draft', async () => {
    const w = world();
    const draft = await sent(w, await d1(w));
    await w.cookie('SA2');
    const before = await stateOf(w);
    const { id } = draft;
    const reason = REASON;
    for (const [label, send] of [
      ['names', () => save(w, id, { revision: 1, ...names('KP') }, 'SA2')],
      ['matrix', () => saveMatrix(w, id, { revision: 1, ...matrixInput() }, 'SA2')],
      ['accept', () => accept(w, id, { revision: 1, reason, candidateIds: ['c1'] }, 'SA2')],
      ['discard', () => discard(w, id, { revision: 1, reason }, 'SA2')],
      ['next version', () => nextVersion(w, id, 1, 'SA2')],
      ['send', () => sendDraft(w, id, { revision: 1, reason }, 'SA2')],
    ] as const) {
      const res = await send();
      expect(res.status, `${label} ${res.text}`).toBe(409);
      expectError(res, 409, 'config_draft_closed');
    }

    // The login of the admin group with no store function.
    const db = openDatabase<object>(parseConnectionUrl(w.pg.adminGroupUrl), 1);
    try {
      const update = (query: (trx: Transaction<object>) => Promise<unknown>) =>
        withAudit(
          db,
          {
            actorId: w.account('SA2').account.id,
            actorRole: 'super_admin',
            action: 'test.direct_update',
            ip: IPA,
          },
          query,
        );
      const direct = [
        sql`update drive_config_draft set config = config || ' ', revision = 2 where id = ${id}`,
        sql`update drive_config_draft set version = 2, revision = 2 where id = ${id}`,
        sql`update drive_config_draft set revision = 2 where id = ${id}`,
        sql`update drive_config_draft_test_set set candidates = candidates || ' '
          where draft_id = ${id}`,
      ];
      for (const [index, query] of direct.entries()) {
        await expect(
          update((trx) => query.execute(trx)),
          `update ${String(index)}`,
        ).rejects.toMatchObject({ code: '42501', message: 'drive_config_draft_not_open' });
      }
    } finally {
      await db.destroy();
    }
    await nothingWritten(w, before);
    // A read of a sent draft is possible.
    const list = await w.send('PA1', 'get', '/admin/v1/drive-drafts');
    expect(list.body).toMatchObject({ drafts: [{ id, state: 'sent' }] });
  });
});

describe('the cancel of a send', () => {
  it('TC-R1-108-106 a super admin cancels a request that waits', async () => {
    const w = world();
    const start = await d1(w);
    const draft = await sent(w, start);
    const { id, request } = draft;
    for (const name of ['SA2', 'PA1', 'PU1', 'VO1'] as const) await w.cookie(name);
    const before = await stateOf(w);
    const rows = await draftRows(w);
    for (const name of ['PA1', 'PU1'] as const) {
      expectError(await cancelSend(w, id, request.id, name), 403, 'forbidden');
    }
    expectError(await cancelSend(w, id, request.id, 'VO1'), 401, 'unauthorized');
    expectError(await cancelSend(w, NO_ID, request.id), 404, 'config_draft_not_found');
    expectError(await cancelSend(w, id, NO_ID), 409, 'config_draft_send_closed');
    for (const body of [
      {},
      { requestId: null },
      { requestId: 'x' },
      { requestId: `${request.id}\n` },
      { requestId: [request.id] },
      { requestId: request.id, reason: REASON },
    ]) {
      expectError(await w.send('SA1', 'post', cancelOf(id), { body }), 400, 'bad_request');
    }
    await nothingWritten(w, before);

    // The cancel needs no reason and no new second factor.
    w.at(400);
    const res = await cancelSend(w, id, request.id.toUpperCase(), 'SA2');
    expect(res.status, res.text).toBe(200);
    const [row] = await requestRows(w);
    expect(row).toMatchObject({ id: request.id, state: 'cancelled' });
    expect(row?.finished_at).toBeInstanceOf(Date);
    expect(res.body).toStrictEqual({
      ...start,
      request: {
        ...request,
        state: 'cancelled',
        finishedAt: (row?.finished_at as Date).toISOString(),
      },
    });
    const open = rows.drafts.map((item): Row => ({ ...item, state: 'open' }));
    expect(await draftRows(w)).toStrictEqual({ ...rows, drafts: open });
    const events = await w.auditEvents('drive_config_draft.send_cancelled');
    expect(events).toHaveLength(1);
    const [event] = events;
    if (event === undefined) throw new Error('no event');
    expectActor(event, w.account('SA2').account, IPA, res);
    expect(event).toMatchObject({ object_id: id, new_value: { requestId: request.id } });
    expect(eventsOf(w.M, 'drive_draft_send_cancelled')).toHaveLength(1);

    const after = await stateOf(w);
    expectError(await cancelSend(w, id, request.id, 'SA2'), 409, 'config_draft_send_closed');
    await nothingWritten(w, after);
  });

  it('TC-R1-108-106 (again) a new send makes a new request, and only a waiting one is cancelled', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    const old = await sent(w, draft.body);
    expect((await cancelSend(w, draft.id, old.request.id)).status).toBe(200);
    await draft.save(names('KP Constable 2027'));
    expect((await draft.check()).status).toBe('passed');
    const { request } = await sent(w, draft.body);
    expect(request.id).not.toBe(old.request.id);
    expect((await requestRows(w)).map((row) => row.state)).toStrictEqual(['cancelled', 'queued']);
    // An old page names the old request.
    expectError(await cancelSend(w, draft.id, old.request.id), 409, 'config_draft_send_closed');

    for (const [state, code] of [
      ['running', null],
      ['recorded', null],
      ['refused', 'invalid_config'],
      ['failed', 'too_many_attempts'],
    ] as const) {
      await setRequest(w, request.id, state, code);
      const before = await stateOf(w);
      expectError(await cancelSend(w, draft.id, request.id), 409, 'config_draft_send_closed');
      await nothingWritten(w, before);
      const body = await getDraft(w, draft.id, 'PA1');
      expect(body.request).toMatchObject({ id: request.id, state, resultCode: code });
      expect(body.request?.finishedAt === null).toBe(state === 'running');
    }
  });

  it('TC-R1-108-137 (API) the answer tells of a stored version, and its cancel is refused', async () => {
    const w = world();
    const { id, request } = await sent(w, await d1(w));
    await w.pg.guardOff(CENTRAL, (c) =>
      c.query(
        "insert into public.drive_config_version (drive_code, version, content_hash, content, rules_version) select drive_code, version, encode(sha256(convert_to(config, 'UTF8')), 'hex'), config, drive_code || '.v1' from public.drive_config_draft where id = $1",
        [id],
      ),
    );
    expect((await getDraft(w, id)).request).toStrictEqual({ ...request, versionStored: true });
    const before = await stateOf(w);
    expectError(await cancelSend(w, id, request.id), 409, 'config_draft_send_closed');
    await nothingWritten(w, before);
  });

  it('TC-R1-108-106 (audit) a cancel with no audit event changes nothing', async () => {
    const w = world();
    const { id, request } = await sent(w, await d1(w));
    const before = await stateOf(w);
    const res = await withBlockedAudit(w, 'drive_config_draft.send_cancelled', () =>
      cancelSend(w, id, request.id),
    );
    expectError(res, 500, 'internal_error');
    await nothingWritten(w, before);
  });
});

describe('the limit of the sends', () => {
  it('TC-R1-108-129 a person sends at most 20 times in 24 hours', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    const sa1 = w.account('SA1').account.id;
    await w.pg.guardOff(CENTRAL, (c) =>
      c.query(
        "insert into public.drive_config_record_request (draft_id, drive_code, version, draft_revision, content_hash, candidates_hash, requested_by, requested_at, reason, state, finished_at, result_code) select $1, 'kp_cons_2027', 1, 1, repeat('a', 64), repeat('b', 64), $2, now() - interval '23 hours' + n * interval '1 minute', 'Order 12/2026', case when n % 2 = 0 then 'cancelled' else 'refused' end, now(), case when n % 2 = 0 then null else 'invalid_config' end from generate_series(1, 20) n",
        [draft.id, sa1],
      ),
    );
    // With an error in the draft, a check that runs gives config_draft_not_passed.
    await draft.save(names('KP 2027', ''));
    await w.cookie('SA2');
    const before = await stateOf(w);
    const send = (name: PublishName) =>
      sendDraft(w, draft.id, { revision: draft.body.revision, reason: REASON }, name);
    const limited = await send('SA1');
    expectError(limited, 429, 'config_draft_send_limit');
    expect(limited.headers['retry-after']).toBe('3600');
    expectError(await send('SA2'), 422, 'config_draft_not_passed');
    await nothingWritten(w, before);

    await draft.save(names('KP 2027'));
    expectError(await send('SA1'), 429, 'config_draft_send_limit');
    const res = await send('SA2');
    expect(res.status, res.text).toBe(200);
    const { request } = await getDraft(w, draft.id);
    expect((await cancelSend(w, draft.id, request?.id ?? '')).status).toBe(200);

    // The first of the 20 is older than 24 hours now.
    await w.pg.guardOff(CENTRAL, (c) =>
      c.query(
        "update public.drive_config_record_request set requested_at = requested_at - interval '2 hours' where id = (select id from public.drive_config_record_request where requested_by = $1 order by requested_at limit 1)",
        [sa1],
      ),
    );
    const later = await send('SA1');
    expect(later.status, later.text).toBe(200);
  });
});
