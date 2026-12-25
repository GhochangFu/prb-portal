// Tests of the preparer rule (R1-108, owner answer Q1 (a)): a person who changed or sent the draft
// of a version can never approve the version, and can also not refuse it. A person who prepared,
// approved or published a version cannot approve its re-check (owner answer Q9), also after a later
// person took the step again. The login is prb_admin.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  acceptResults,
  changedResults,
  draftBasic,
  moveDraftVersion,
  sendDraft,
} from '../src/draft-entry.js';
import type { DraftRow } from '../src/draft-entry.js';
import { draftWritersOf } from '../src/draft/writers.js';
import { recordDriveConfig } from '../src/index.js';
import {
  approveRecheck,
  approveVersion,
  collectRecheck,
  planPublish,
  prepareVersion,
  publishFirst,
  readVersionConfig,
  recheckApproverRefusal,
  refuseRecheck,
  refuseVersion,
  storeRecheck,
  versionOrigin,
  withdrawVersion,
} from '../src/publish-entry.js';
import type { RecheckMarker } from '../src/publish-entry.js';
import {
  editedVersionFiles,
  fakeApplicationSource,
  recheckTestApplications,
} from '../src/test-support/index.js';
import { fullFee } from './support/draft.js';
import { good, hashOf, names, startDraftWorld } from './support/draft-world.js';
import type { DraftWorld } from './support/draft-world.js';
import { ACTOR, REASON } from './support/record.js';
import { CODE, REPO_DRIVES_ROOT } from './support/trees.js';

const NOW = new Date('2026-12-10T10:00:00.000Z');
const CHANGED = { ok: false, code: 'approver_changed_draft' };
const TOOK_PART = 'approver_took_part';

let w: DraftWorld;
let sa3: string;
let sa4: string;

/** 1 more active super admin: a copy of SA1. */
async function superAdmin(email: string): Promise<string> {
  return w.superuser(async (client) => {
    await client.query('set session_replication_role = replica');
    const result = await client.query<{ id: string }>(
      'insert into staff_account (id, email, name, role, status, password_hash, password_must_change, first_password_expires_at, created_at, updated_at) select gen_random_uuid(), $2, name, role, status, password_hash, password_must_change, first_password_expires_at, created_at, updated_at from staff_account where id = $1 returning id::text as id',
      [w.sa1, email],
    );
    const id = result.rows[0]?.id;
    if (id === undefined) {
      throw new Error('no account');
    }
    return id;
  });
}

beforeAll(async () => {
  w = await startDraftWorld();
  sa3 = await superAdmin('seed-third@prb.example.test');
  sa4 = await superAdmin('seed-fourth@prb.example.test');
}, 600_000);

afterAll(async () => {
  await w.stop();
});

beforeEach(async () => {
  await w.clean();
});

const prepare = (version: number, actorId: string) =>
  w.step(actorId, (trx) => prepareVersion(trx, { driveCode: CODE, version, actorId, now: NOW }));

const approve = (version: number, actorId: string, contentHash: string) =>
  w.step(actorId, (trx) =>
    approveVersion(trx, { driveCode: CODE, version, actorId, contentHash, now: NOW }),
  );

const refuse = (version: number, actorId: string) =>
  w.step(actorId, (trx) =>
    refuseVersion(trx, { driveCode: CODE, version, actorId, reason: 'A wrong fee', now: NOW }),
  );

function publishRows(): Promise<unknown[]> {
  return w.superuser(async (client) => {
    const result = await client.query(
      'select (select jsonb_agg(to_jsonb(p) order by p.version) from drive_config_publish p) as publish, (select jsonb_agg(to_jsonb(r) order by r.id) from drive_config_recheck r) as rechecks',
    );
    return result.rows as unknown[];
  });
}

/** The approve and the refuse of a person give the code, and no row changes. */
async function noDecision(
  version: number,
  actorId: string,
  contentHash: string,
  code = CHANGED.code,
): Promise<void> {
  const before = await publishRows();
  await w.refused(() => approve(version, actorId, contentHash), code);
  await w.refused(() => refuse(version, actorId), code);
  expect(await publishRows()).toStrictEqual(before);
}

function send(draft: Pick<DraftRow, 'id' | 'revision'>, actorId: string) {
  const { id, revision } = draft;
  const input = { id, revision, actorId, reason: 'Order 12/2026', areaCodes: w.areaCodes };
  return w.step(actorId, (trx) => sendDraft(trx, input));
}

/** Records a version with the command, with no draft. */
async function byCommand(version: number): Promise<string> {
  const files = editedVersionFiles({
    root: REPO_DRIVES_ROOT,
    driveCode: CODE,
    version,
    edit: (config) => {
      config.advertisementNo = `KPC/COMMAND-${String(version)}`;
    },
  });
  const result = await recordDriveConfig({
    files,
    actor: ACTOR,
    reason: REASON,
    url: w.migratorUrl,
  });
  expect(result).toMatchObject({ ok: true, recorded: true });
  const read = good(await readVersionConfig(w.first, CODE, version));
  return read.contentHash;
}

/** A sent draft of CODE: SA2 did only the step of the case, and SA1 did all other steps. */
type Case = () => Promise<string>;

const started: Case = async () => {
  const draft = await w.saved(await w.started(CODE, w.sa2), names('Constable A'));
  good(await send(draft, w.sa1));
  return draft.id;
};

const accepted: Case = async () => {
  const first = await w.started(CODE);
  const draft = await w.saved(first, fullFee(draftBasic(first.config), 16000));
  const { draft: row, ...files } = await w.filesOf(draft.id);
  const { driveCode, version, config } = row;
  const { changed } = changedResults({
    driveCode,
    version,
    config,
    ...files,
    areaCodes: w.areaCodes,
  });
  const ids = (changed ?? []).map(({ id }) => id);
  expect(ids).not.toStrictEqual([]);
  const { id, revision } = draft;
  const input = { id, revision, actorId: w.sa2, ids, areaCodes: w.areaCodes };
  const { after } = good(await w.step(w.sa2, (trx) => acceptResults(trx, input)));
  good(await send(after, w.sa1));
  return id;
};

const sent: Case = async () => {
  const draft = await w.saved(await w.started(CODE), names('Constable B'));
  good(await send(draft, w.sa2));
  return draft.id;
};

const moved: Case = async () => {
  const draft = await w.saved(await w.started(CODE), names('Constable C'));
  await byCommand(2);
  const input = { id: draft.id, revision: draft.revision, actorId: w.sa2 };
  const { after } = good(await w.step(w.sa2, (trx) => moveDraftVersion(trx, input)));
  expect(after.version).toBe(3);
  good(await send(after, w.sa1));
  return draft.id;
};

const savedAndPutBack: Case = async () => {
  const mine = await w.saved(await w.started(CODE), names('Constable D'));
  const other = await w.saved(mine, names('Constable E'), w.sa2);
  const back = await w.saved(other, names('Constable D'));
  expect(back.config).toBe(mine.config);
  good(await send(back, w.sa1));
  return mine.id;
};

describe('a writer of a draft cannot decide on its version', () => {
  it('TC-R1-108-82 (store) SA2 changed the draft, SA1 wrote and prepared it, SA3 approves', async () => {
    const draft = await w.saved(await w.started(CODE), names('Constable F'), w.sa2);
    good(await send(draft, w.sa1));
    const { version, contentHash } = await w.recorded(draft.id);
    good(await prepare(version, w.sa1));

    await noDecision(version, w.sa2, contentHash);
    await noDecision(version, w.sa1, contentHash, 'approver_is_preparer');
    // The rule comes before the check of the hash that the approver saw.
    await w.refused(() => approve(version, w.sa2, hashOf('x')), CHANGED.code);
    expect(await approve(version, sa3, contentHash)).toMatchObject({ ok: true, state: 'approved' });
  });

  it('TC-R1-108-83 (store) a version of the command has no writer', async () => {
    const contentHash = await byCommand(2);
    const key = { driveCode: CODE, version: 2, contentHash };
    expect([...(await draftWritersOf(w.first, key))]).toStrictEqual([]);
    expect(await versionOrigin(w.first, key)).toBeNull();
    good(await prepare(2, w.sa1));
    await noDecision(2, w.sa1, contentHash, 'approver_is_preparer');
    expect(await approve(2, w.sa2, contentHash)).toMatchObject({ ok: true, state: 'approved' });
  });

  it('TC-R1-108-83 (store, other content) a request with another content hash does not count', async () => {
    const draft = await w.saved(await w.started(CODE, w.sa2), names('Constable G'), w.sa2);
    good(await send(draft, w.sa2));
    const contentHash = await byCommand(2);
    expect(contentHash).not.toBe(hashOf(draft.config));
    good(await prepare(2, w.sa1));
    expect(await approve(2, w.sa2, contentHash)).toMatchObject({ ok: true, state: 'approved' });
  });

  it.each([
    { name: '(1) started the draft', make: started },
    { name: '(2) accepted results', make: accepted },
    { name: '(3) sent it', make: sent },
    { name: '(4) moved it to the next version', make: moved },
    { name: '(5) saved a value that SA1 put back', make: savedAndPutBack },
    { name: '(6) sent it, and the request still runs', make: sent, request: 'running' as const },
  ])('TC-R1-108-112 $name', async ({ make, request }) => {
    const { version, contentHash } = await w.recorded(await make(), request);
    const writers = await draftWritersOf(w.first, { driveCode: CODE, version, contentHash });
    expect([...writers].sort()).toStrictEqual([w.sa1, w.sa2].sort());
    good(await prepare(version, sa3));
    await noDecision(version, w.sa2, contentHash);
    expect(await approve(version, sa4, contentHash)).toMatchObject({ ok: true, state: 'approved' });
  });

  it('TC-R1-108-112 (withdraw) a withdraw and a new prepare do not end the rule', async () => {
    const { version, contentHash } = await w.recorded(await sent());
    good(await prepare(version, sa3));
    good(await approve(version, sa4, contentHash));
    const input = { driveCode: CODE, version, actorId: sa3, reason: 'A wrong date', now: NOW };
    good(await w.step(sa3, (trx) => withdrawVersion(trx, input)));
    good(await prepare(version, sa3));
    await noDecision(version, w.sa2, contentHash);
    good(await refuse(version, sa4));
  });
});

describe('the re-check of a corrigendum', () => {
  const recheck = (version: number, actorId: string, marker: RecheckMarker) =>
    w.step(actorId, (trx) =>
      approveRecheck(trx, { driveCode: CODE, version, actorId, reason: null, now: NOW, marker }),
    );

  const refuseList = (version: number, actorId: string) => {
    const input = { driveCode: CODE, version, actorId, reason: 'A wrong date', now: NOW };
    return w.step(actorId, (trx) => refuseRecheck(trx, input));
  };

  /** Version 1 is live. */
  async function firstLive(preparer = w.sa1): Promise<void> {
    good(await prepare(1, preparer));
    good(await approve(1, sa3, hashOf(w.r.content)));
    const live = { driveCode: CODE, version: 1, actorId: w.sa1, now: NOW };
    good(await w.step(w.sa1, (trx) => publishFirst(trx, live)));
  }

  /** The publish of an approved version: it waits for its re-check. */
  async function publishList(
    version: number,
    actorId: string,
    applications = recheckTestApplications(),
  ): Promise<RecheckMarker> {
    const plan = good(await planPublish(w.first, { driveCode: CODE, version }));
    if (plan.kind === 'first') {
      throw new Error('no corrigendum');
    }
    const { oldConfig, newConfig } = plan;
    const run = await collectRecheck(fakeApplicationSource({ [CODE]: applications }), {
      driveCode: CODE,
      oldConfig,
      newConfig,
    });
    const input = {
      driveCode: CODE,
      version,
      actorId,
      now: NOW,
      run,
      expect:
        plan.kind === 'renew'
          ? { kind: 'renew' as const, stored: plan.stored }
          : { kind: 'corrigendum' as const },
    };
    good(await w.step(actorId, (trx) => storeRecheck(trx, input)));
    return run.marker;
  }

  /** Version 1 is live; version 2 from a draft of SA2 waits for its re-check. */
  async function waiting(): Promise<{
    version: number;
    contentHash: string;
    marker: RecheckMarker;
  }> {
    await firstLive();
    const draft = await w.saved(await w.started(CODE, w.sa2), names('Constable H'), w.sa2);
    good(await send(draft, w.sa2));
    const { version, contentHash } = await w.recorded(draft.id);
    good(await prepare(version, w.sa1));
    good(await approve(version, sa3, contentHash));
    return { version, contentHash, marker: await publishList(version, w.sa1) };
  }

  /** Version 2 of the command: SA1 prepared it, SA2 approved it and SA3 published it. */
  async function steps(): Promise<{ contentHash: string; marker: RecheckMarker }> {
    await firstLive(sa4);
    const contentHash = await byCommand(2);
    good(await prepare(2, w.sa1));
    good(await approve(2, w.sa2, contentHash));
    return { contentHash, marker: await publishList(2, sa3) };
  }

  const PERSONS = [
    { name: '(1) the preparer', id: () => w.sa1 },
    { name: '(2) the approver', id: () => w.sa2 },
    { name: '(3) the publisher', id: () => sa3 },
  ];

  it('TC-R1-108-130 (store) SA2 cannot make the own version live, PA1 can', async () => {
    const { version, marker } = await waiting();
    const before = await publishRows();
    await w.refused(() => recheck(version, w.sa2, marker), CHANGED.code);
    // The rule comes before the other checks: the marker, and the state of the drive.
    await w.refused(() => recheck(version, w.sa2, { count: 0, lastId: null }), CHANGED.code);
    expect(await publishRows()).toStrictEqual(before);
    expect(await recheck(version, w.pa1, marker)).toMatchObject({ ok: true, state: 'published' });
  });

  it('TC-R1-108-130 (store, refuse) SA2 can refuse the list: it makes nothing live', async () => {
    const { version } = await waiting();
    expect(await refuseList(version, w.sa2)).toStrictEqual({ ok: true, state: 'recheck_refused' });
  });

  it.each(PERSONS)('TC-R1-108-132 (store) $name cannot make the version live', async ({ id }) => {
    const { marker } = await steps();
    const before = await publishRows();
    await w.refused(() => recheck(2, id(), marker), TOOK_PART);
    // The case of the ID does not matter, and the rule comes before the check of the marker.
    await w.refused(() => recheck(2, id().toUpperCase(), marker), TOOK_PART);
    await w.refused(() => recheck(2, id(), { count: 0, lastId: null }), TOOK_PART);
    expect(await publishRows()).toStrictEqual(before);
  });

  it.each([
    { name: '(1) PA1 did no step', id: () => w.pa1 },
    { name: '(2) SA4 prepared only version 1', id: () => sa4 },
  ])('TC-R1-108-133 (store) $name: the approval is accepted', async ({ id }) => {
    const { marker } = await steps();
    expect(await recheck(2, id(), marker)).toMatchObject({ ok: true, state: 'published' });
  });

  it.each(PERSONS)('TC-R1-108-134 (store) $name can refuse the list', async ({ id }) => {
    await steps();
    expect(await refuseList(2, id())).toStrictEqual({ ok: true, state: 'recheck_refused' });
  });

  it('TC-R1-108-140 (store) the publisher of a list that another person renewed', async () => {
    await steps();
    // SA4 publishes again after a change of the applications.
    const marker = await publishList(2, sa4, recheckTestApplications().slice(1));
    const before = await publishRows();
    for (const id of [w.sa1, w.sa2, sa3, sa4]) {
      await w.refused(() => recheck(2, id, marker), TOOK_PART);
    }
    expect(await publishRows()).toStrictEqual(before);
    expect(await recheck(2, w.pa1, marker)).toMatchObject({ ok: true, state: 'published' });
  });

  it('TC-R1-108-141 (store) a new prepare after a refused re-check and after a withdraw', async () => {
    const { contentHash } = await steps();
    good(await refuseList(2, w.pa1));
    // SA4 and SA1 do the steps again, then SA4 withdraws the version and prepares it a third time.
    good(await prepare(2, sa4));
    good(await approve(2, w.sa1, contentHash));
    const input = { driveCode: CODE, version: 2, actorId: sa4, reason: 'A wrong date', now: NOW };
    good(await w.step(sa4, (trx) => withdrawVersion(trx, input)));
    good(await prepare(2, sa4));
    good(await approve(2, w.sa1, contentHash));
    const marker = await publishList(2, sa4);
    // SA2 only approved the first time, and SA3 only published the first time.
    for (const id of [w.sa2, sa3, w.sa1, sa4]) {
      await w.refused(() => recheck(2, id, marker), TOOK_PART);
    }
    expect(await recheck(2, w.pa1, marker)).toMatchObject({ ok: true, state: 'published' });
  });

  it('TC-R1-108-148 (store) a person who only refused the version can approve its re-check', async () => {
    await firstLive(sa4);
    const contentHash = await byCommand(2);
    good(await prepare(2, w.sa1));
    good(await refuse(2, sa4));
    good(await prepare(2, w.sa1));
    good(await approve(2, w.sa2, contentHash));
    const marker = await publishList(2, sa3);
    expect(await recheck(2, sa4, marker)).toMatchObject({ ok: true, state: 'published' });
  });

  it('TC-R1-108-135 (store) the refusal of a person, with no lock and no write', async () => {
    const { version, contentHash } = await waiting();
    const row = { version, contentHash };
    const refusalOf = (actorId: string) => recheckApproverRefusal(w.first, CODE, row, actorId);
    expect(await refusalOf(w.sa2)).toBe('approver_changed_draft');
    expect(await refusalOf(w.sa1)).toBe(TOOK_PART);
    expect(await refusalOf(sa3)).toBe(TOOK_PART);
    expect(await refusalOf(sa4)).toBeNull();
    // A writer who also prepared the version gets the code of the draft.
    good(await refuseList(version, w.pa1));
    good(await prepare(version, w.sa2));
    expect(await refusalOf(w.sa2)).toBe('approver_changed_draft');
    // A version with no publish row has only the rule of the draft.
    const other = { version: 3, contentHash: hashOf('x') };
    expect(await recheckApproverRefusal(w.first, CODE, other, w.sa1)).toBeNull();
  });
});

describe('the source of a version', () => {
  it('TC-R1-108-125 (store) the origin is the source of the draft of the newest request', async () => {
    // The draft of a new code: its source is another drive.
    const draft = await w.started();
    good(await send(draft, w.sa1));
    const key = {
      driveCode: draft.driveCode,
      version: draft.version,
      contentHash: hashOf(draft.config),
    };
    expect(await versionOrigin(w.first, key)).toStrictEqual({
      sourceDrive: CODE,
      sourceVersion: 1,
    });
    expect(await versionOrigin(w.first, { ...key, version: 2 })).toBeNull();
    expect(await versionOrigin(w.first, { ...key, contentHash: hashOf('x') })).toBeNull();
  });
});
