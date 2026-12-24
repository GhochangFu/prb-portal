// The decision route of the duplicate queue (R1-08) in the admin group M: duplicate (the 2
// accounts are linked, nothing is merged) or not_duplicate, with a reason, in 1 withAudit
// transaction. A decided entry takes no second decision.
import { randomUUID } from 'node:crypto';
import { checkAuditChain, type AuditTable } from '@prb/audit';
import { linkedAccountsOf, pairOf } from '@prb/duplicates';
import { describe, expect, it } from 'vitest';
import { ACCOUNT, SESSION, type Row } from './account-world.js';
import {
  CANDIDATE_PASSWORD,
  R1,
  T0,
  dd,
  dg,
  loggedIn,
  useDuplicateWorld,
  withE12,
  type Candidate,
  type DuplicateWorld,
  type StaffApiApp,
} from './duplicate-world.js';
import { IPA, expectActor, expectError } from './staff-world.js';
import { expectNotInText } from './helpers.js';
import { useStaffLocks } from './staff-lock-world.js';

const world = useDuplicateWorld();
const locks = useStaffLocks();

const CENTRAL = 'prb_central';
const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
const iso = (seconds: number): string => new Date(T0 + seconds * 1000).toISOString();

function pairRow(x: Candidate, y: Candidate): { account_a: string; account_b: string } {
  const { accountA, accountB } = pairOf(x.account.id, y.account.id);
  return { account_a: accountA, account_b: accountB };
}

async function entryRow(w: DuplicateWorld, id: string): Promise<Row | undefined> {
  return (await w.entries()).find((row) => row.id === id);
}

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

async function setLinkRight(w: DuplicateWorld, grant: boolean): Promise<void> {
  await w.central((c) =>
    grant
      ? c.query('grant insert on public.candidate_link to prb_app')
      : c.query('revoke insert on public.candidate_link from prb_app'),
  );
}

// The rows of the account and of the profile (all columns).
async function personRows(w: DuplicateWorld, ids: readonly string[]): Promise<unknown> {
  return w.central(async (c) => ({
    accounts: (
      await c.query(
        'select * from public.candidate_account where id = any($1::uuid[]) order by id',
        [ids],
      )
    ).rows,
    profiles: (
      await c.query(
        'select * from public.candidate_profile where account_id = any($1::uuid[]) order by account_id',
        [ids],
      )
    ).rows,
  }));
}

// The entry of the pair, made by the seed helper.
async function openEntry(w: DuplicateWorld, x: Candidate, y: Candidate): Promise<string> {
  return w.seedEntry(x, y);
}

// "The entry stays open and the audit counts do not change" after fn.
async function expectNoChange(
  w: DuplicateWorld,
  id: string,
  fn: () => Promise<void>,
): Promise<void> {
  const before = await w.auditCounts();
  await fn();
  expect((await entryRow(w, id))?.status).toBe('open');
  expect(await w.links()).toHaveLength(0);
  expect(await w.auditCounts()).toStrictEqual(before);
}

async function decideEvents(w: DuplicateWorld, entryId?: string): Promise<Row[]> {
  const events = await w.auditEvents('duplicate.decide');
  return entryId === undefined ? events : events.filter((row) => row.object_id === entryId);
}

const accepted = (m: StaffApiApp, cookie: string, id: string, decision: string, reason = R1) =>
  dd(m, id, { decision, reason }, { cookie });

describe('the decision of an entry', () => {
  it('TC-R1-08-58 a confirmed duplicate links the 2 accounts and is in the audit log', async () => {
    const w = world();
    const { c1, c2, e12 } = await withE12(w);
    const { m, seeded, cookie } = await loggedIn(w, 'PU4');
    w.at(600);

    const res = await accepted(m, cookie, e12, 'duplicate');

    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ id: e12, status: 'duplicate', decidedAt: iso(600) });
    const row = await entryRow(w, e12);
    expect(row).toMatchObject({
      status: 'duplicate',
      decided_by: seeded.account.id,
      decision_reason: R1,
    });
    expect((row?.decided_at as Date).toISOString()).toBe(iso(600));
    const links = await w.links();
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      ...pairRow(c1, c2),
      entry_id: e12,
      linked_by: seeded.account.id,
    });
    const events = await decideEvents(w);
    expect(events).toHaveLength(1);
    const event = events[0] ?? {};
    expectActor(event, seeded.account, IPA, res);
    expect(event).toMatchObject({
      object_type: 'duplicate_entry',
      object_id: e12,
      old_value: { status: 'open' },
      new_value: { status: 'duplicate' },
      reason: R1,
    });
    // R1-68 (central 0024): the new link makes 1 work row of the hold re-check for each account.
    expect(await changesOf(w, event)).toStrictEqual([
      { table_name: 'duplicate_entry', operation: 'UPDATE' },
      { table_name: 'candidate_link', operation: 'INSERT' },
      { table_name: 'hold_check_work', operation: 'INSERT' },
      { table_name: 'hold_check_work', operation: 'INSERT' },
    ]);
    await w.pg.link();
    for (const table of TABLES) {
      const result = await checkAuditChain({ url: w.pg.appUrl, database: CENTRAL, table });
      expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
    }
  });

  it('TC-R1-116-41 (pair) a staff lock of an account does not stop the decision', async () => {
    const w = world();
    const { c1, e12 } = await withE12(w);
    await locks.lock(w, c1.account.id);
    const { m, cookie } = await loggedIn(w, 'PU4');
    const res = await accepted(m, cookie, e12, 'duplicate');
    expect(res.status, res.text).toBe(200);
    expect(await w.links()).toHaveLength(1);
  });

  it('TC-R1-08-58 (path in capital letters) the answer, the event and the log have the stored ID', async () => {
    const w = world();
    const { e12 } = await withE12(w);
    const { m, cookie } = await loggedIn(w, 'PU4');
    w.at(600);

    const res = await accepted(m, cookie, e12.toUpperCase(), 'not_duplicate');

    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ id: e12, status: 'not_duplicate', decidedAt: iso(600) });
    expect((await decideEvents(w)).map((row) => row.object_id)).toStrictEqual([e12]);
  });

  it('TC-R1-08-59 a link merges nothing and blocks nothing', async () => {
    const w = world();
    const { c1, c2, e12 } = await withE12(w);
    const { m, cookie } = await loggedIn(w, 'PU4');
    const ids = [c1.account.id, c2.account.id];
    const kept = await personRows(w, ids);
    const accountChanges = (await w.auditChanges('candidate_account')).length;
    const profileChanges = (await w.auditChanges('candidate_profile')).length;

    expect((await accepted(m, cookie, e12, 'duplicate')).status).toBe(200);

    expect(await linkedAccountsOf(w.w8Db(), c1.account.id)).toStrictEqual([c2.account.id]);
    expect(await linkedAccountsOf(w.w8Db(), c2.account.id)).toStrictEqual([c1.account.id]);
    expect(await personRows(w, ids)).toStrictEqual(kept);
    expect(await w.auditChanges('candidate_account')).toHaveLength(accountChanges);
    expect(await w.auditChanges('candidate_profile')).toHaveLength(profileChanges);
    const c = await w.c();
    for (const one of [c1, c2]) {
      const login = await c.send('post', SESSION, {
        body: { login: one.mobile, password: CANDIDATE_PASSWORD },
      });
      expect(login.status).toBe(200);
      const cookieOf = (login.headers['set-cookie'] as unknown as string[])
        .map((text) => text.split(';')[0] ?? '')
        .join('; ');
      const account = await c.send('get', ACCOUNT, { cookie: cookieOf });
      expect(account.status).toBe(200);
      expect(account.body).toMatchObject({
        registrationNumber: one.account.registrationNo,
        name: one.account.name,
      });
    }
  });

  it('TC-R1-08-60 not_duplicate makes no link', async () => {
    const w = world();
    const { c1, e12 } = await withE12(w);
    const { m, seeded, cookie } = await loggedIn(w, 'PU4');
    const reason = 'Different persons: different photos';

    const res = await accepted(m, cookie, e12, 'not_duplicate', reason);

    expect(res.status).toBe(200);
    expect((res.body as { status: string }).status).toBe('not_duplicate');
    expect(await entryRow(w, e12)).toMatchObject({
      status: 'not_duplicate',
      decision_reason: reason,
    });
    expect(await w.links()).toHaveLength(0);
    const events = await decideEvents(w);
    expect(events).toHaveLength(1);
    const event = events[0] ?? {};
    expectActor(event, seeded.account, IPA, res);
    expect(event).toMatchObject({
      old_value: { status: 'open' },
      new_value: { status: 'not_duplicate' },
    });
    expect(await changesOf(w, event)).toStrictEqual([
      { table_name: 'duplicate_entry', operation: 'UPDATE' },
    ]);
    expect(await linkedAccountsOf(w.w8Db(), c1.account.id)).toStrictEqual([]);
  });

  it('TC-R1-08-61 the reason is necessary, and has at most 1000 code points', async () => {
    const w = world();
    const { c1, e12 } = await withE12(w);
    const c3 = await w.candidate('C3', { saved: false });
    const c4 = await w.candidate('C4', { saved: false });
    const c5 = await w.candidate('C5', { saved: false });
    const f = await openEntry(w, c3, c4);
    const g = await openEntry(w, c1, c5);
    const { m, cookie } = await loggedIn(w, 'PU4');

    const refused: [unknown, string][] = [
      [{ decision: 'duplicate' }, 'reason_required'],
      [{ decision: 'duplicate', reason: '' }, 'reason_required'],
      [{ decision: 'duplicate', reason: '   ' }, 'reason_required'],
      [{ decision: 'duplicate', reason: null }, 'reason_required'],
      [{ decision: 'duplicate', reason: 'a'.repeat(1001) }, 'reason_too_long'],
    ];
    for (const [body, code] of refused) {
      await expectNoChange(w, e12, async () => {
        expectError(await dd(m, e12, body, { cookie }), 422, code);
      });
    }

    const latin = 'a'.repeat(1000);
    const bengali = 'ক'.repeat(1000);
    for (const [id, reason] of [
      [e12, 'x'],
      [f, latin],
      [g, bengali],
    ] as const) {
      const res = await accepted(m, cookie, id, 'duplicate', reason);
      expect(res.status).toBe(200);
      expect((await entryRow(w, id))?.decision_reason).toBe(reason);
    }
  });

  it('TC-R1-08-62 the decision is 1 of 2 fixed values', async () => {
    const w = world();
    const { e12 } = await withE12(w);
    const { m, cookie } = await loggedIn(w, 'PU4');

    const bodies: unknown[] = [
      { decision: 'DUPLICATE', reason: R1 },
      { decision: 'merge', reason: R1 },
      { decision: 'open', reason: R1 },
      { reason: R1 },
      { decision: null, reason: R1 },
      { decision: 1, reason: R1 },
      { decision: ['duplicate'], reason: R1 },
    ];
    await expectNoChange(w, e12, async () => {
      for (const body of bodies)
        expectError(await dd(m, e12, body, { cookie }), 400, 'bad_request');
      const broken = await dd(m, e12, '{decision:', {
        cookie,
        headers: { 'Content-Type': 'application/json' },
      });
      expectError(broken, 400, 'bad_request');
    });
  });

  it('TC-R1-08-63 the accounts and the actor come from the server', async () => {
    const w = world();
    const { c1, c2, e12 } = await withE12(w);
    const c5 = await w.candidate('C5', { saved: false });
    const sa1 = await w.staff('SA1');
    const { m, seeded, cookie } = await loggedIn(w, 'PU4');
    const base = { decision: 'duplicate', reason: R1 };
    const u5 = c5.account.id;

    await expectNoChange(w, e12, async () => {
      for (const more of [
        { accountA: u5 },
        { accounts: [c1.account.id, u5] },
        { decidedBy: sa1.account.id },
        { status: 'duplicate' },
      ]) {
        expectError(await dd(m, e12, { ...base, ...more }, { cookie }), 400, 'bad_request');
      }
    });
    const res = await dd(m, e12, base, { cookie, headers: { 'X-Staff-Id': sa1.account.id } });

    expect(res.status).toBe(200);
    const links = await w.links();
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ ...pairRow(c1, c2), linked_by: seeded.account.id });
    expect(JSON.stringify([links, await w.entries()])).not.toContain(u5);
    expect((await entryRow(w, e12))?.decided_by).toBe(seeded.account.id);
    expect((await decideEvents(w))[0]?.actor_id).toBe(seeded.account.id);
  });

  it('TC-R1-08-64 a decided entry takes no second decision', async () => {
    const w = world();
    const { c1, c2, e12 } = await withE12(w);
    const c3 = await w.candidate('C3');
    const c4 = await w.candidate('C4');
    await w.settle();
    const e34 = (await w.entryOf(c3, c4))?.id as string;
    const { m, cookie } = await loggedIn(w, 'PU4');
    const sa1 = await loggedIn(w, 'SA1', m);

    // (a)
    expect((await accepted(m, cookie, e12, 'duplicate')).status).toBe(200);
    expectError(await accepted(m, cookie, e12, 'duplicate'), 409, 'duplicate_already_decided');
    // (b)
    expect((await accepted(m, cookie, e34, 'not_duplicate')).status).toBe(200);
    expectError(await accepted(m, cookie, e34, 'duplicate'), 409, 'duplicate_already_decided');
    expect((await entryRow(w, e34))?.status).toBe('not_duplicate');
    // (c)
    expectError(
      await accepted(m, sa1.cookie, e12, 'not_duplicate'),
      409,
      'duplicate_already_decided',
    );

    const links = await w.links();
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject(pairRow(c1, c2));
    expect(await decideEvents(w)).toHaveLength(2);
  });

  it('TC-R1-08-65 2 opposite decisions at the same time: 1 wins', async () => {
    const w = world();
    const pu4 = await loggedIn(w, 'PU4');
    const m = pu4.m;
    const sa1 = await loggedIn(w, 'SA1', m);
    const answers: string[] = [];

    for (let round = 0; round < 20; round += 1) {
      const n = String(round).padStart(2, '0');
      const x = await w.register({
        name: 'ANANYA MONDAL',
        dateOfBirth: '2003-08-14',
        mobile: `98765310${n}`,
      });
      const y = await w.register({
        name: 'ANANYA MANDAL',
        dateOfBirth: '2003-08-14',
        mobile: `98765320${n}`,
      });
      const id = await w.seedEntry(x, y);

      const [first, second] = await Promise.all([
        accepted(m, pu4.cookie, id, 'duplicate'),
        accepted(m, sa1.cookie, id, 'not_duplicate'),
      ]);
      const pairs = [
        { res: first, decision: 'duplicate', actor: pu4.seeded.account.id },
        { res: second, decision: 'not_duplicate', actor: sa1.seeded.account.id },
      ];
      answers.push(first.text, second.text);
      expect(pairs.map((one) => one.res.status).sort()).toStrictEqual([200, 409]);
      const winner = pairs.find((one) => one.res.status === 200);
      const loser = pairs.find((one) => one.res.status === 409);
      if (winner === undefined || loser === undefined) throw new Error('no winner');
      expectError(loser.res, 409, 'duplicate_already_decided');
      expect((await entryRow(w, id))?.status).toBe(winner.decision);
      const links = (await w.links()).filter((row) => row.entry_id === id);
      expect(links).toHaveLength(winner.decision === 'duplicate' ? 1 : 0);
      const events = await decideEvents(w, id);
      expect(events).toHaveLength(1);
      expect(events[0]?.actor_id).toBe(winner.actor);
    }
    const text = `${answers.join('\n')}\n${m.logs.text}`;
    for (const word of ['23505', '40001', 'deadlock']) expectNotInText(text, word);
  });

  it('TC-R1-08-66 the same decision 2 times at the same time: 1 link', async () => {
    const w = world();
    const { e12 } = await withE12(w);
    w.at(0);
    const { m, seeded, cookie } = await loggedIn(w, 'PU4');
    // The second login of the same account needs a new TOTP step: a code is used only 1 time.
    w.at(30);
    const other = await w.staffLogin(m, seeded);

    const answers = await Promise.all([
      accepted(m, cookie, e12, 'duplicate'),
      accepted(m, other, e12, 'duplicate'),
    ]);

    expect(answers.map((res) => res.status).sort()).toStrictEqual([200, 409]);
    const loser = answers.find((res) => res.status === 409);
    if (loser !== undefined) expectError(loser, 409, 'duplicate_already_decided');
    expect(await w.links()).toHaveLength(1);
    expect(await decideEvents(w)).toHaveLength(1);
  });

  it('TC-R1-08-67 the entry ID of the path of a decision', async () => {
    const w = world();
    const { c1, e12 } = await withE12(w);
    const { m, cookie } = await loggedIn(w, 'PU4');
    const body = { decision: 'duplicate', reason: R1 };

    await expectNoChange(w, e12, async () => {
      expectError(await dd(m, randomUUID(), body, { cookie }), 404, 'duplicate_not_found');
      expectError(await dd(m, 'abc', body, { cookie }), 400, 'bad_request');
      expectError(
        await dd(m, encodeURIComponent("1' OR '1'='1"), body, { cookie }),
        400,
        'bad_request',
      );
      expectError(await dd(m, c1.account.id, body, { cookie }), 404, 'duplicate_not_found');
    });
  });

  it('TC-R1-08-68 a link goes through other accounts, and the third entry stays open', async () => {
    const w = world();
    const c1 = await w.candidate('C1');
    const c2 = await w.candidate('C2');
    const c10 = await w.candidate('C10');
    await w.settle();
    const id = async (x: Candidate, y: Candidate) => (await w.entryOf(x, y))?.id as string;
    const { m, cookie } = await loggedIn(w, 'PU4');

    expect((await accepted(m, cookie, await id(c1, c2), 'duplicate')).status).toBe(200);
    expect((await accepted(m, cookie, await id(c2, c10), 'duplicate')).status).toBe(200);

    const sorted = (...ids: string[]) => [...ids].sort();
    expect(await linkedAccountsOf(w.w8Db(), c1.account.id)).toStrictEqual(
      sorted(c2.account.id, c10.account.id),
    );
    expect(await linkedAccountsOf(w.w8Db(), c10.account.id)).toStrictEqual(
      sorted(c1.account.id, c2.account.id),
    );
    expect(await w.links()).toHaveLength(2);
    expect((await w.entryOf(c1, c10))?.status).toBe('open');
  });

  it('TC-R1-08-69 the decision and the link are 1 change', async () => {
    const w = world();
    const { e12 } = await withE12(w);
    const { m, cookie } = await loggedIn(w, 'PU4');

    await setLinkRight(w, false);
    try {
      await expectNoChange(w, e12, async () => {
        expectError(await accepted(m, cookie, e12, 'duplicate'), 500, 'internal_error');
      });
    } finally {
      await setLinkRight(w, true);
    }
    const res = await accepted(m, cookie, e12, 'duplicate');

    expect(res.status).toBe(200);
    expect(await w.links()).toHaveLength(1);
    expect(await decideEvents(w)).toHaveLength(1);
  });

  it('TC-R1-08-70 a reason with SQL text and a reason in Bengali are only data', async () => {
    const w = world();
    const { e12 } = await withE12(w);
    const c3 = await w.candidate('C3');
    const c4 = await w.candidate('C4');
    await w.settle();
    const e34 = (await w.entryOf(c3, c4))?.id as string;
    const { m, cookie } = await loggedIn(w, 'PU4');
    const sqlText = "x'); DROP TABLE candidate_link;--";
    const bengali = 'একই ব্যক্তি: একই ছবি';

    expect((await accepted(m, cookie, e12, 'not_duplicate', sqlText)).status).toBe(200);
    expect((await accepted(m, cookie, e34, 'duplicate', bengali)).status).toBe(200);

    const table = await w.central(
      async (c) =>
        (
          await c.query<{ name: string | null }>(
            "select to_regclass('public.candidate_link')::text as name",
          )
        ).rows[0]?.name,
    );
    expect(table).toBe('candidate_link');
    expect(await w.links()).toHaveLength(1);
    const same = (stored: unknown, sent: string) => {
      expect(Buffer.from(String(stored), 'utf8').equals(Buffer.from(sent, 'utf8'))).toBe(true);
    };
    same((await entryRow(w, e12))?.decision_reason, sqlText);
    same((await entryRow(w, e34))?.decision_reason, bengali);
    same((await decideEvents(w, e12))[0]?.reason, sqlText);
    same((await decideEvents(w, e34))[0]?.reason, bengali);
    const reasonOf = async (id: string) =>
      ((await dg(m, id, { cookie })).body as { decision: { reason: string } }).decision.reason;
    same(await reasonOf(e12), sqlText);
    same(await reasonOf(e34), bengali);
  });

  it('TC-R1-08-31 a decided pair stays decided after a new check', async () => {
    const w = world();
    const { c2, e12 } = await withE12(w);
    const c3 = await w.candidate('C3');
    const c4 = await w.candidate('C4');
    await w.settle();
    const e34 = (await w.entryOf(c3, c4))?.id as string;
    const { m, cookie } = await loggedIn(w, 'PU4');
    expect((await accepted(m, cookie, e12, 'not_duplicate')).status).toBe(200);
    expect((await accepted(m, cookie, e34, 'duplicate')).status).toBe(200);
    const entryChanges = (await w.auditChanges('duplicate_entry')).length;
    const linkChanges = (await w.auditChanges('candidate_link')).length;

    expect((await w.saveFather(c2, 'SUBRATA MONDAL')).status).toBe(200);
    expect((await w.saveFather(c4, 'ABDUL KARIM SHEIKH')).status).toBe(200);
    await w.settle();

    const entries = await w.entries();
    const byId = (pairs: string[][]) =>
      [...pairs].sort((x, y) => String(x[0]).localeCompare(String(y[0])));
    expect(byId(entries.map((row) => [String(row.id), String(row.status)]))).toStrictEqual(
      byId([
        [e12, 'not_duplicate'],
        [e34, 'duplicate'],
      ]),
    );
    expect(await w.links()).toHaveLength(1);
    expect(await w.auditChanges('duplicate_entry')).toHaveLength(entryChanges);
    expect(await w.auditChanges('candidate_link')).toHaveLength(linkChanges);
  });

  it('TC-R1-08-72 each decision writes 1 log line with no personal data', async () => {
    const w = world();
    const { e12 } = await withE12(w);
    const c3 = await w.candidate('C3');
    const c4 = await w.candidate('C4');
    const c5 = await w.candidate('C5', { saved: false });
    const c6 = await w.candidate('C6', { saved: false });
    await w.settle();
    const e34 = (await w.entryOf(c3, c4))?.id as string;
    const e56 = await w.seedEntry(c5, c6);
    const { m, seeded, cookie } = await loggedIn(w, 'PU4');

    const ok = [await accepted(m, cookie, e12, 'duplicate')];
    ok.push(await accepted(m, cookie, e34, 'not_duplicate', 'Different persons: different photos'));
    await setLinkRight(w, false);
    try {
      expect((await accepted(m, cookie, e56, 'duplicate')).status).toBe(500);
    } finally {
      await setLinkRight(w, true);
    }
    ok.push(await accepted(m, cookie, e56, 'duplicate'));

    expect(ok.map((res) => res.status)).toStrictEqual([200, 200, 200]);
    const lines = m.logs.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    const decided = lines.filter((line) => line.event === 'duplicate_decided');
    expect(decided).toHaveLength(3);
    // The base fields of the logger: the keys of each line of the app.
    const base = Object.keys(lines[0] ?? {}).filter((key) => lines.every((line) => key in line));
    decided.forEach((line, index) => {
      expect(line).toMatchObject({
        entryId: [e12, e34, e56][index],
        decision: ['duplicate', 'not_duplicate', 'duplicate'][index],
        actorId: seeded.account.id,
        requestId: ok[index]?.headers['x-request-id'],
      });
      const own = Object.keys(line)
        .filter((key) => !base.includes(key) && key !== 'event')
        .sort();
      expect(own).toStrictEqual(['actorId', 'decision', 'entryId', 'requestId']);
    });
    w.expectNoPersonalData(m.logs.text);
    const token = cookie.split('=')[1] ?? '';
    expect(token.length).toBeGreaterThan(0);
    expect(m.logs.text).not.toContain(token);
  });
});
