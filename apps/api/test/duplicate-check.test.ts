// The duplicate check of a save of the father's name (R1-08): the trigger writes 1 work item in
// the transaction of the save, and the worker step W8 compares the account and writes the queue
// entries. A match never blocks the candidate.
import { checkAuditChain, type AuditTable } from '@prb/audit';
import { pairOf } from '@prb/duplicates';
import { describe, expect, it } from 'vitest';
import { ACCOUNT, type Row } from './account-world.js';
import {
  CANDIDATE_PASSWORD,
  SESSION,
  T0,
  useDuplicateWorld,
  type Candidate,
  type DuplicateWorld,
} from './duplicate-world.js';
import { expectNotInText } from './helpers.js';

const world = useDuplicateWorld();

const CENTRAL = 'prb_central';
const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
const ALL_TRUE = { name: true, dateOfBirth: true, fatherName: true, motherName: true };

async function setInsertRight(w: DuplicateWorld, grant: boolean): Promise<void> {
  await w.central((c) =>
    grant
      ? c.query('grant insert on public.duplicate_entry to prb_app')
      : c.query('revoke insert on public.duplicate_entry from prb_app'),
  );
}

// The pair {X, Y} of the test-case file as the 2 columns of a row.
function pairRow(x: Candidate, y: Candidate): { account_a: string; account_b: string } {
  const { accountA, accountB } = pairOf(x.account.id, y.account.id);
  return { account_a: accountA, account_b: accountB };
}

async function accountRow(w: DuplicateWorld, id: string): Promise<Row | undefined> {
  return w.central(
    async (c) =>
      (await c.query<Row>('select * from public.candidate_account where id = $1', [id])).rows[0],
  );
}

// The audit_change rows (table and operation) of the transaction of an audit_event row.
async function changesOf(w: DuplicateWorld, event: Row): Promise<Row[]> {
  return w.central(
    async (c) =>
      (
        await c.query<Row>(
          'select table_name, operation from public.audit_change where txid = $1 order by id',
          [event.txid],
        )
      ).rows,
  );
}

async function expectChain(w: DuplicateWorld): Promise<void> {
  await w.pg.link();
  for (const table of TABLES) {
    const result = await checkAuditChain({ url: w.pg.appUrl, database: CENTRAL, table });
    expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
  }
}

const failedLines = (w: DuplicateWorld) =>
  w.workerLog.lines.filter((line) => line.fields.event === 'duplicate_check_failed');

// The steps of TC-R1-08-21: C1 has saved its father (and is checked), C2 saves its father.
async function stepsOf21(w: DuplicateWorld): Promise<{ c1: Candidate; c2: Candidate }> {
  const c1 = await w.candidate('C1');
  await w.settle();
  const c2 = await w.candidate('C2', { saved: false });
  w.at(0);
  const res = await w.saveFather(c2, 'SUBRATA MANDAL');
  expect(res.status).toBe(200);
  await w.settle();
  return { c1, c2 };
}

// The steps of TC-R1-08-23: the first run of W8 fails, the next runs make the entry.
async function stepsOf23(w: DuplicateWorld): Promise<{ c1: Candidate; c2: Candidate }> {
  const c1 = await w.candidate('C1');
  await w.settle();
  const c2 = await w.candidate('C2', { saved: false });
  await setInsertRight(w, false);
  try {
    const res = await w.saveFather(c2, 'SUBRATA MANDAL');
    expect(res.status).toBe(200);
    const profile = await w.getProfile(c2.cookie);
    expect(profile.status).toBe(200);
    expect(JSON.stringify(profile.body)).toContain('SUBRATA MANDAL');
    const run = await w.runW8();
    expect(run.failed).toBe(1);
    const failed = failedLines(w);
    expect(failed).toHaveLength(1);
    expect(failed[0]?.fields).toMatchObject({ accountId: c2.account.id });
    expect(typeof failed[0]?.fields.errorCode).toBe('string');
    w.expectNoPersonalData(JSON.stringify(failed[0]));
    expect(await w.entries()).toHaveLength(0);
    const work = (await w.workRows()).filter((row) => row.account_id === c2.account.id);
    expect(work).toHaveLength(1);
    expect(work[0]?.processed_at).toBeNull();
  } finally {
    await setInsertRight(w, true);
  }
  await w.settle();
  return { c1, c2 };
}

describe('the duplicate check of a save of the father name', () => {
  it('TC-R1-08-21 a save of the father name makes 1 open entry and 1 audit event of the check', async () => {
    const w = world();
    const { c1, c2 } = await stepsOf21(w);

    const entries = await w.entries();
    expect(entries).toHaveLength(1);
    const entry = entries[0] ?? {};
    expect(entry).toMatchObject({
      ...pairRow(c1, c2),
      status: 'open',
      match_fields: ALL_TRUE,
      decided_at: null,
    });
    expect((entry.detected_at as Date).getTime()).toBeGreaterThanOrEqual(T0);
    const events = (await w.auditEvents('duplicate.check')).filter(
      (row) => row.object_id === c2.account.id,
    );
    expect(events).toHaveLength(1);
    const event = events[0] ?? {};
    expect(event).toMatchObject({
      actor_role: 'system',
      actor_id: 'duplicate-check',
      object_id: c2.account.id,
      new_value: { entries: 1 },
    });
    const inserts = (await changesOf(w, event)).filter(
      (row) => row.table_name === 'duplicate_entry' && row.operation === 'INSERT',
    );
    expect(inserts).toHaveLength(1);
    await expectChain(w);
  });

  it('TC-R1-08-22 a match does not block the candidate', async () => {
    const w = world();
    const c1 = await w.candidate('C1');
    await w.settle();
    const c2 = await w.candidate('C2', { saved: false });
    const c5 = await w.candidate('C5', { saved: false });
    const before = await accountRow(w, c2.account.id);

    const puts = [
      await w.saveFather(c2, 'SUBRATA MANDAL'),
      await w.saveFather(c5, 'SUBRATA MONDAL'),
    ];
    await w.settle();
    expect(await w.entries()).toHaveLength(1);
    const c = await w.c();
    const profile = await c.send('get', '/candidate/v1/profile', { cookie: c2.cookie });
    const account = await c.send('get', ACCOUNT, { cookie: c2.cookie });
    const logout = await c.send('delete', SESSION, { cookie: c2.cookie });
    const login = await c.send('post', SESSION, {
      body: { login: c2.mobile, password: CANDIDATE_PASSWORD },
    });

    expect(puts.map((res) => res.status)).toStrictEqual([200, 200]);
    const keys = puts.map((res) => Object.keys(res.body as object).sort());
    expect(keys[0]).toStrictEqual(keys[1]);
    const headers = puts.map((res) => Object.keys(res.headers).sort());
    expect(headers[0]).toStrictEqual(headers[1]);
    for (const res of [...puts, profile, account, logout, login]) {
      expect(res.status).toBeLessThan(300);
      expect(res.text).not.toContain('duplicate');
      expect(res.text).not.toContain('link');
      expect(res.text).not.toContain(c1.account.id);
    }
    expect((profile.body as { personal: { fatherName: string } }).personal.fatherName).toBe(
      'SUBRATA MANDAL',
    );
    expect(login.status).toBe(200);
    expect(await accountRow(w, c2.account.id)).toStrictEqual(before);
  });

  it('TC-R1-08-23 a failed check does not fail the save, and the next run makes the entry', async () => {
    const w = world();
    const { c1, c2 } = await stepsOf23(w);

    const entries = await w.entries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ ...pairRow(c1, c2), status: 'open' });
  });

  it('TC-R1-08-24 an account with no father name is not compared', async () => {
    const w = world();
    const c1 = await w.candidate('C1', { saved: false });
    const c10 = await w.candidate('C10', { saved: false });

    expect((await w.saveFather(c10, 'SUBRATA MONDAL')).status).toBe(200);
    await w.settle();
    expect(await w.entries()).toHaveLength(0);
    expect((await w.saveFather(c1, 'SUBRATA MONDAL')).status).toBe(200);
    await w.settle();

    const entries = await w.entries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ ...pairRow(c1, c10), status: 'open' });
  });

  it('TC-R1-08-25 a candidate is never matched to itself', async () => {
    const w = world();
    const c1 = await w.candidate('C1');
    await w.settle();

    expect((await w.saveFather(c1, 'SUBRATA MANDAL')).status).toBe(200);
    await w.settle();
    expect((await w.saveFather(c1, 'SUBRATA MONDAL')).status).toBe(200);
    await w.settle();

    expect(await w.entries()).toHaveLength(0);
    expect(await w.links()).toHaveLength(0);
    const events = await w.auditEvents('duplicate.check');
    expect(events).toHaveLength((await w.workRows()).length);
    expect(events.length).toBeGreaterThanOrEqual(2);
    for (const event of events) expect(event.new_value).toStrictEqual({ entries: 0 });
  });

  it('TC-R1-08-26 a repeated check makes no second entry for the pair', async () => {
    const w = world();
    const c1 = await w.candidate('C1');
    const c2 = await w.candidate('C2');
    await w.settle();
    const [e12] = await w.entries();
    const known = new Set((await w.auditEvents('duplicate.check')).map((row) => row.id));

    expect((await w.saveFather(c2, 'SUBRATA MONDAL')).status).toBe(200);
    await w.settle();
    expect((await w.saveFather(c1, 'SUBRATA K. MONDAL')).status).toBe(200);
    await w.settle();

    const entries = await w.entries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      id: e12?.id,
      status: 'open',
      detected_at: e12?.detected_at,
    });
    const events = (await w.auditEvents('duplicate.check')).filter((row) => !known.has(row.id));
    expect(events).toHaveLength(2);
    for (const event of events) {
      expect(event.new_value).toStrictEqual({ entries: 0 });
      const inserts = (await changesOf(w, event)).filter(
        (row) => row.table_name === 'duplicate_entry' && row.operation === 'INSERT',
      );
      expect(inserts).toHaveLength(0);
    }
  });

  it('TC-R1-08-28 the pair in the other order is the same pair', async () => {
    const w = world();
    const c1 = await w.candidate('C1', { saved: false });
    const c2 = await w.candidate('C2', { saved: false });

    expect((await w.saveFather(c2, 'SUBRATA MANDAL')).status).toBe(200);
    await w.settle();
    expect(await w.entries()).toHaveLength(0);
    expect((await w.saveFather(c1, 'SUBRATA MONDAL')).status).toBe(200);
    await w.settle();
    expect(await w.entries()).toHaveLength(1);
    expect((await w.saveFather(c2, 'SUBRATA MONDAL')).status).toBe(200);
    await w.settle();

    const entries = await w.entries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject(pairRow(c1, c2));
  });

  it('TC-R1-08-29 2 saves and 2 runs at the same time make 1 entry', async () => {
    const w = world();
    const c1 = await w.candidate('C1', { saved: false });
    const c2 = await w.candidate('C2', { saved: false });

    const puts = await Promise.all([
      w.saveFather(c1, 'SUBRATA MONDAL'),
      w.saveFather(c2, 'SUBRATA MANDAL'),
    ]);
    expect(puts.map((res) => res.status)).toStrictEqual([200, 200]);
    for (let round = 0; round < 20; round += 1) {
      const pending = (await w.workRows()).filter((row) => row.processed_at === null);
      if (pending.length === 0) break;
      await Promise.all([w.runW8(), w.runW8()]);
    }

    expect((await w.workRows()).filter((row) => row.processed_at === null)).toHaveLength(0);
    const entries = await w.entries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject(pairRow(c1, c2));
    expect(await w.auditChanges('duplicate_entry')).toHaveLength(1);
    expect(failedLines(w)).toHaveLength(0);
    const text = w.workerLog.text();
    expectNotInText(text, '23505');
    expect(text).not.toContain('duplicate key');
  });

  it('TC-R1-08-34 a save with no change of the father name and the mother name starts no check', async () => {
    const w = world();
    const c1 = await w.candidate('C1');
    await w.settle();
    const before = (await w.workRows()).length;

    const same = await w.saveFather(c1, 'SUBRATA MONDAL');
    const gender = await w.saveFather(c1, 'SUBRATA MONDAL', { gender: 'male' });

    expect([same.status, gender.status]).toStrictEqual([200, 200]);
    expect(await w.workRows()).toHaveLength(before);
  });

  it('TC-R1-08-78 a save of a new mother name makes exactly 1 work row', async () => {
    const w = world();
    const c1 = await w.candidate('C1');
    await w.settle();
    const before = (await w.workRows()).length;
    const workInserts = async (): Promise<Row[]> =>
      (await w.auditChanges('duplicate_check_work')).filter((row) => row.operation === 'INSERT');
    const insertsBefore = (await workInserts()).length;

    const mother = await w.saveFather(c1, 'SUBRATA MONDAL', { motherName: 'MITA MANDAL' });
    expect(mother.status).toBe(200);
    expect(await w.workRows(), 'new mother').toHaveLength(before + 1);
    const inserts = await workInserts();
    expect(inserts).toHaveLength(insertsBefore + 1);
    const saves = await w.auditEvents('profile.personal_update');
    const last = saves.at(-1) ?? {};
    expect(inserts.at(-1)?.txid).toBe(last.txid);

    const both = await w.saveFather(c1, 'SUBRATA MANDAL', { motherName: 'MITA MONDAL' });
    expect(both.status).toBe(200);
    expect(await w.workRows(), 'both new').toHaveLength(before + 2);

    const again = await w.saveFather(c1, 'SUBRATA MANDAL', { motherName: 'MITA MONDAL' });
    expect(again.status).toBe(200);
    expect(await w.workRows(), 'the same values').toHaveLength(before + 2);
  });

  it('TC-R1-08-36 the log lines and the audit values of the check have no personal data', async () => {
    const w = world();
    await stepsOf21(w);
    await stepsOf23WithExisting(w);

    expect(w.workerLog.lines.length).toBeGreaterThan(0);
    w.expectNoPersonalData(w.workerLog.text());
    const events = await w.auditEvents('duplicate.check');
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) {
      w.expectNoPersonalData(JSON.stringify([event.old_value, event.new_value]));
    }
  });
});

// The steps of TC-R1-08-23 for the candidates of TC-R1-08-21 (TC-R1-08-36): C2 saves a new
// father while W8 cannot write an entry, then the next runs make the entry.
async function stepsOf23WithExisting(w: DuplicateWorld): Promise<void> {
  const c3 = await w.candidate('C3');
  await w.settle();
  const c4 = await w.candidate('C4', { saved: false });
  await setInsertRight(w, false);
  try {
    expect((await w.saveFather(c4, 'ABDUL KARIM')).status).toBe(200);
    expect((await w.runW8()).failed).toBe(1);
  } finally {
    await setInsertRight(w, true);
  }
  await w.settle();
  expect(await w.entryOf(c3, c4)).toBeDefined();
}
