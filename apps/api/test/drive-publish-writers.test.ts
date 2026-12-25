// The preparer rule for a version from a draft (R1-108, owner answer Q1 (a), design §8.4 step 1): a
// person who changed or sent the draft can never approve the version, and can also not refuse it.
// The version view shows the rule before the decision, and the source of the draft. A person who
// prepared, approved or published a version cannot approve its re-check (owner answer Q9).
import { join } from 'node:path';
import { openDatabase, parseConnectionUrl, withAudit } from '@prb/audit';
import { DEFAULT_DRIVES_ROOT, recordDriveConfig } from '@prb/drive-config';
import { sendDraft } from '@prb/drive-config/draft';
import type { CentralTables } from '@prb/drive-config/publish';
import { CODE } from '@prb/drive-config/test-support';
import { encodeUtf8 } from '@prb/drives';
import { listAreaMasters } from '@prb/profile';
import type { Kysely } from 'kysely';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { VersionBody } from '../src/drive-publish/drive-publish.dto.js';
import {
  draftRows,
  editor,
  names,
  nothingWritten,
  started,
  stateOf,
  useDraftWorld,
} from './drive-draft-world.js';
import { versionOf, type PublishName, type PublishWorld } from './publish-world.js';
import { IPA, expectError } from './staff-world.js';

const world = useDraftWorld();

const CENTRAL = 'prb_central';
const REASON = 'The fee row does not match the order';
// The versions 1 to 3 of exam 32 are in `G`, so a draft of the same drive has the version 4.
const NEXT = 4;

// A draft of the next version of exam 32: the first person starts it, each other person saves.
async function draftBy(w: PublishWorld, first: PublishName, ...more: PublishName[]) {
  const draft = editor(w, await started(w, { driveCode: CODE }, first));
  expect(draft.body.version).toBe(NEXT);
  for (const [index, name] of [first, ...more].entries()) {
    await draft.save(names(`KP Constable ${String(index)}`), name);
  }
  return draft.id;
}

// Sends the draft with the login of the admin group, and records it. The command stands for the
// process that records a version: the version row has the same content hash. The request has the
// state `queued`: the rule does not read it.
async function sendAndRecord(w: PublishWorld, id: string, name: PublishName): Promise<void> {
  const row = (await draftRows(w)).drafts.find((draft) => draft.id === id);
  if (row === undefined) throw new Error('no draft row');
  const { version, revision, config } = row as {
    version: number;
    revision: number;
    config: string;
  };
  const actorId = w.account(name).account.id;
  const db = openDatabase<CentralTables>(parseConnectionUrl(w.pg.adminGroupUrl), 1);
  try {
    await withAudit(
      db,
      { actorId, actorRole: 'super_admin', action: 'test.draft_send', ip: IPA },
      async (trx) => {
        const masters = await listAreaMasters(trx as unknown as Kysely<unknown>);
        const sent = await sendDraft(trx, {
          id,
          revision,
          actorId,
          reason: 'Order 12/2026',
          areaCodes: {
            districts: new Set(masters.districts.map((item) => item.code)),
            subdivisions: new Set(masters.subdivisions.map((item) => item.code)),
          },
        });
        if (!sent.ok) throw new Error(`send: ${sent.code}`);
      },
      { isolationLevel: 'read committed' },
    );
  } finally {
    await db.destroy();
  }
  const set = (await draftRows(w)).testSets.find((item) => item.draft_id === id) as
    { candidates: string; open_points: string | null } | undefined;
  if (set === undefined) throw new Error('no test set');
  const result = await recordDriveConfig({
    files: {
      configPath: join(DEFAULT_DRIVES_ROOT, CODE, `v${String(version)}.json`),
      config: encodeUtf8(config),
      candidates: encodeUtf8(set.candidates),
      openPoints: set.open_points === null ? null : encodeUtf8(set.open_points),
    },
    actor: 'staff-0001',
    reason: 'R1-108 test',
    url: w.pg.migratorUrl,
  });
  if (!result.ok) throw new Error(`record: ${result.code}`);
}

async function decide(
  w: PublishWorld,
  name: PublishName,
  act: 'approve' | 'refuse',
  version = NEXT,
): Promise<request.Response> {
  const body =
    act === 'approve' ? { contentHash: await w.hashOf(CODE, version) } : { reason: REASON };
  return w.send(name, 'post', `${versionOf(CODE, version)}/${act}`, { body });
}

async function view(w: PublishWorld, name: PublishName, version = NEXT): Promise<VersionBody> {
  const res = await w.send(name, 'get', versionOf(CODE, version));
  expect(res.status, res.text).toBe(200);
  return res.body as VersionBody;
}

describe('the decision on a version from a draft', () => {
  it('TC-R1-108-82 a person who changed the draft cannot decide; the preparer check stays', async () => {
    const w = world();
    const id = await draftBy(w, 'SA1', 'SA2');
    await sendAndRecord(w, id, 'SA1');
    await w.prepareAs('SA1', CODE, NEXT);

    const before = await stateOf(w);
    for (const act of ['approve', 'refuse'] as const) {
      expectError(await decide(w, 'SA2', act), 403, 'approver_changed_draft');
      expectError(await decide(w, 'SA1', act), 403, 'approver_is_preparer');
    }
    await nothingWritten(w, before);
    const res = await decide(w, 'SA3', 'approve');
    expect(res.status, res.text).toBe(200);
    expect(res.body).toStrictEqual({ driveCode: CODE, version: NEXT, state: 'approved' });
  });

  it('TC-R1-108-83 a version from the command with no draft: the second person approves', async () => {
    const w = world();
    await w.prepareAs('SA1', CODE, 1);
    expectError(await decide(w, 'SA1', 'approve', 1), 403, 'approver_is_preparer');
    const res = await decide(w, 'SA2', 'approve', 1);
    expect(res.status, res.text).toBe(200);
  });

  it('TC-R1-108-112 (recheck) SA2 sent the draft; PA1, who did not change it, approves the re-check', async () => {
    const w = world();
    await w.P(CODE, 1);
    await sendAndRecord(w, await draftBy(w, 'SA1'), 'SA2');
    await w.prepareAs('SA1', CODE, NEXT);
    const before = await stateOf(w);
    expectError(await decide(w, 'SA2', 'approve'), 403, 'approver_changed_draft');
    await nothingWritten(w, before);
    await w.approveAs('SA3', CODE, NEXT);
    await w.publishAs('SA1', CODE, NEXT);
    const path = `${versionOf(CODE, NEXT)}/recheck/approve`;
    const res = await w.send('PA1', 'post', path, { body: {} });
    expect(res.status, res.text).toBe(200);
    expect(res.body).toStrictEqual({ driveCode: CODE, version: NEXT, state: 'published' });
  });

  it('TC-R1-108-130 a writer with the new role PRB admin cannot approve the re-check', async () => {
    const w = world();
    await w.P(CODE, 1);
    await sendAndRecord(w, await draftBy(w, 'SA2'), 'SA2');
    await w.prepareAs('SA1', CODE, NEXT);
    await w.approveAs('SA3', CODE, NEXT);
    await w.publishAs('SA1', CODE, NEXT);
    const sa2 = w.account('SA2');
    const changed = await w.send('SA1', 'put', `/admin/v1/staff/${sa2.account.id}/role`, {
      body: { role: 'prb_admin', reason: 'Order 15/2026' },
    });
    expect(changed.status, changed.text).toBe(200);
    // A new session with a new code: the change of the role ended the sessions of SA2.
    w.at(60);
    const cookie = await w.login(w.M, sa2);
    const path = `${versionOf(CODE, NEXT)}/recheck`;

    const before = await stateOf(w);
    const own = await w.M.send('post', `${path}/approve`, { cookie, body: {} });
    expectError(own, 403, 'approver_changed_draft');
    await nothingWritten(w, before);

    const res = await w.send('PA1', 'post', `${path}/approve`, { body: {} });
    expect(res.status, res.text).toBe(200);
    expect(res.body).toStrictEqual({ driveCode: CODE, version: NEXT, state: 'published' });
  });
});

describe('the persons of a version and its re-check', () => {
  const pathOf = (version: number, act: 'approve' | 'refuse') =>
    `${versionOf(CODE, version)}/recheck/${act}`;

  // Version 2 of `G` has no draft: SA1 prepared it, SA2 approved it and SA3 published it.
  async function waiting(w: PublishWorld): Promise<void> {
    await w.P(CODE, 1);
    await w.prepareAs('SA1', CODE, 2);
    await w.approveAs('SA2', CODE, 2);
    await w.publishAs('SA3', CODE, 2);
  }

  // The person gets the role PRB admin and signs in again: the change ends the old sessions.
  async function asPrbAdmin(w: PublishWorld, name: PublishName): Promise<string> {
    const person = w.account(name);
    const by = name === 'SA1' ? 'SA2' : 'SA1';
    const changed = await w.send(by, 'put', `/admin/v1/staff/${person.account.id}/role`, {
      body: { role: 'prb_admin', reason: 'Order 15/2026' },
    });
    expect(changed.status, changed.text).toBe(200);
    w.at(60);
    return w.login(w.M, person);
  }

  const PERSONS: { step: string; name: PublishName }[] = [
    { step: '(1) the preparer', name: 'SA1' },
    { step: '(2) the approver', name: 'SA2' },
    { step: '(3) the publisher', name: 'SA3' },
  ];

  it.each(PERSONS)(
    'TC-R1-108-132, -133, -135 $step, now a PRB admin, cannot approve; PA1 can',
    async ({ name }) => {
      const w = world();
      await waiting(w);
      const cookie = await asPrbAdmin(w, name);
      const approve = () => w.M.send('post', pathOf(2, 'approve'), { cookie, body: {} });

      const before = await stateOf(w);
      const calls = w.fake.calls.length;
      expectError(await approve(), 403, 'approver_took_part');
      // A port that fails does not hide the refusal: no page of the applications is read.
      w.fake.failNext(1);
      expectError(await approve(), 403, 'approver_took_part');
      w.fake.failNext(0);
      expect(w.fake.calls).toHaveLength(calls);
      await nothingWritten(w, before);

      const res = await w.send('PA1', 'post', pathOf(2, 'approve'), { body: {} });
      expect(res.status, res.text).toBe(200);
      expect(res.body).toStrictEqual({ driveCode: CODE, version: 2, state: 'published' });
    },
  );

  it.each(PERSONS)('TC-R1-108-134 $step, now a PRB admin, can refuse', async ({ name }) => {
    const w = world();
    await waiting(w);
    const cookie = await asPrbAdmin(w, name);
    const body = { reason: REASON };
    const res = await w.M.send('post', pathOf(2, 'refuse'), { cookie, body });
    expect(res.status, res.text).toBe(200);
    expect(res.body).toStrictEqual({ driveCode: CODE, version: 2, state: 'recheck_refused' });
    expect(await view(w, 'PA1', 1)).toMatchObject({ state: 'published' });
  });

  it('TC-R1-108-135 the code of the person comes before the port and the state of the drive', async () => {
    const w = world();
    await w.P(CODE, 1);
    await sendAndRecord(w, await draftBy(w, 'SA2'), 'SA2');
    await w.prepareAs('SA1', CODE, NEXT);
    await w.approveAs('SA3', CODE, NEXT);
    await w.publishAs('SA1', CODE, NEXT);
    const writer = await asPrbAdmin(w, 'SA2');
    const before = await stateOf(w);
    const calls = w.fake.calls.length;
    const setState = (state: string) =>
      w.pg.guardOff(CENTRAL, (c) =>
        c.query('update public.drive_database set state = $2 where drive_code = $1', [CODE, state]),
      );
    const approve = () => w.M.send('post', pathOf(NEXT, 'approve'), { cookie: writer, body: {} });
    w.fake.failNext(1);
    expectError(await approve(), 403, 'approver_changed_draft');
    w.fake.failNext(0);
    await setState('failed');
    try {
      expectError(await approve(), 403, 'approver_changed_draft');
    } finally {
      await setState('ready');
    }
    expect(w.fake.calls).toHaveLength(calls);
    await nothingWritten(w, before);
  });
});

describe('the version view', () => {
  it('TC-R1-108-125 (view) the source of the draft, and null for a version from the command', async () => {
    const w = world();
    await sendAndRecord(w, await draftBy(w, 'SA1'), 'SA1');
    const origin = { sourceDrive: CODE, sourceVersion: 1 };
    // For each state, and also for a reader.
    expect(await view(w, 'PA1')).toMatchObject({ state: 'recorded', origin, decision: null });
    await w.prepareAs('SA3', CODE, NEXT);
    expect(await view(w, 'PA1')).toMatchObject({ state: 'prepared', origin });
    expect(await view(w, 'SA1', 3)).toMatchObject({ origin: null, decision: null });
  });

  it('TC-R1-108-113 (view) the decision of the caller, and whether a person can still decide', async () => {
    const w = world();
    await sendAndRecord(w, await draftBy(w, 'SA2'), 'SA2');
    await w.prepareAs('SA1', CODE, NEXT);
    const decision = async (name: PublishName) => (await view(w, name)).decision;
    expect(await decision('SA1')).toStrictEqual({ mine: 'preparer', anySuperAdminLeft: true });
    expect(await decision('SA2')).toStrictEqual({ mine: 'writer', anySuperAdminLeft: true });
    expect(await decision('SA3')).toStrictEqual({ mine: null, anySuperAdminLeft: true });

    // Each other super admin is not active, so SA1 (preparer) and SA2 (writer) are left.
    await w.pg.guardOff(CENTRAL, (c) =>
      c.query(
        "update public.staff_account set status = 'disabled' where role = 'super_admin' and id <> all($1::uuid[])",
        [[w.account('SA1').account.id, w.account('SA2').account.id]],
      ),
    );
    expect(await decision('SA2')).toStrictEqual({ mine: 'writer', anySuperAdminLeft: false });
    expect(await decision('PA1')).toStrictEqual({ mine: null, anySuperAdminLeft: false });
  });
});
