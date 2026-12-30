// The unlink of a confirmed duplicate (R1-50) in the admin group M: the link row stays for the
// history with the 4 unlink columns, the entry gets the status not_duplicate, and the audit log
// keeps the first decision and the unlink. The R1-08 routes show the unlinked entry as a normal
// not_duplicate decision.
import { checkAuditChain, type AuditTable } from '@prb/audit';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { Row } from './account-world.js';
import {
  CANDIDATE_PASSWORD,
  R1,
  SESSION,
  dd,
  dg,
  dl,
  loggedIn,
  useDuplicateWorld,
  type DuplicateWorld,
} from './duplicate-world.js';
import { IPA, expectActor, expectError } from './staff-world.js';
import {
  U1,
  UL1,
  at50,
  entryRow,
  iso50,
  isoOf,
  linkOf,
  linkRows,
  linkedWorld,
  lk,
  one,
  session,
  ub,
  unlinkEvents,
} from './unlink-world.js';

const world = useDuplicateWorld();

const CENTRAL = 'prb_central';
const TABLES: readonly AuditTable[] = ['audit_event', 'audit_change'];
const BENGALI_1000 = 'কি'.repeat(500);
const SQL_TEXT = "x'); DROP TABLE candidate_link;--";
const BENGALI_REASON = 'ভিন্ন ব্যক্তি: ভিন্ন ছবি ও ভিন্ন ঠিকানা';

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

// The audit_change rows of the transaction of the event, order by id.
async function changesOf(w: DuplicateWorld, event: Row): Promise<Row[]> {
  return w.central(
    async (c) =>
      (
        await c.query<Row>(
          'select table_name, operation, old_row, new_row from public.audit_change where txid = $1 order by id',
          [event.txid],
        )
      ).rows,
  );
}

const NULL_UNLINK = {
  unlinked_at: null,
  unlinked_by: null,
  unlink_reason_code: null,
  unlink_reason: null,
};

describe('the unlink of a confirmed duplicate', () => {
  it('TC-R1-50-11 an unlink keeps the link row and sets the entry to not_duplicate', async () => {
    const w = world();
    const { m, pu4, made, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']], []);
    const c1 = one(made, 'C1');
    const c2 = one(made, 'C2');
    const e12 = await e('C1', 'C2');
    const ids = [c1.account.id, c2.account.id];
    const keptPersons = await personRows(w, ids);
    const keptLink = await linkOf(w, e12);
    const keptEntry = await entryRow(w, e12);
    at50(w, 900);
    const pa1 = await loggedIn(w, 'PA1', m);

    const res = await ub(m, e12, UL1, { cookie: pa1.cookie });

    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({
      id: e12,
      status: 'not_duplicate',
      unlinkedAt: '2026-12-10T10:15:00.000Z',
      stillLinked: false,
    });
    for (const id of ids) expect(res.text).not.toContain(id);
    w.expectNoPersonalData(res.text);
    const link = await linkOf(w, e12);
    expect(isoOf(link?.unlinked_at)).toBe(iso50(900));
    expect(link).toMatchObject({
      unlinked_by: pa1.seeded.account.id,
      unlink_reason_code: 'different_person',
      unlink_reason: U1,
      id: keptLink?.id,
      account_a: keptLink?.account_a,
      account_b: keptLink?.account_b,
      entry_id: keptLink?.entry_id,
      linked_by: pu4.seeded.account.id,
    });
    expect(isoOf(link?.linked_at)).toBe(iso50(600));
    expect(link?.linked_at).toStrictEqual(keptLink?.linked_at);
    const entry = await entryRow(w, e12);
    expect(entry).toMatchObject({
      status: 'not_duplicate',
      decided_by: pa1.seeded.account.id,
      decision_reason: U1,
    });
    expect(isoOf(entry?.decided_at)).toBe(iso50(900));
    for (const key of ['account_a', 'account_b', 'score', 'match_fields', 'detected_at']) {
      expect(entry?.[key], key).toStrictEqual(keptEntry?.[key]);
    }
    expect(await linkRows(w)).toHaveLength(1);
    expect(await w.entries()).toHaveLength(1);
    expect(await lk(w, c1)).toStrictEqual([]);
    expect(await lk(w, c2)).toStrictEqual([]);
    expect(await personRows(w, ids)).toStrictEqual(keptPersons);
    const c = await w.c();
    for (const person of [c1, c2]) {
      const login = await c.send('post', SESSION, {
        body: { login: person.mobile, password: CANDIDATE_PASSWORD },
      });
      expect(login.status).toBe(200);
    }
  });

  it('TC-R1-50-13 an unlink writes 1 audit event and 4 audit changes', async () => {
    const w = world();
    const { m, pu4, sessions, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']]);
    const e12 = await e('C1', 'C2');
    const pa1 = session(sessions, 'PA1');
    const before = await w.auditCounts();
    const accountChanges = (await w.auditChanges('candidate_account')).length;
    const profileChanges = (await w.auditChanges('candidate_profile')).length;

    const res = await ub(m, e12, UL1, { cookie: pa1.cookie });

    expect(res.status).toBe(200);
    expect(await w.auditCounts()).toStrictEqual({
      event: before.event + 1,
      // R1-68 (central 0024): plus 2 work rows of the hold re-check.
      change: before.change + 4,
    });
    const events = await unlinkEvents(w);
    expect(events).toHaveLength(1);
    const event = events[0] ?? {};
    expectActor(event, pa1.seeded.account, IPA, res);
    expect(event).toMatchObject({
      action: 'duplicate.unlink',
      object_type: 'duplicate_entry',
      object_id: e12,
      old_value: { status: 'duplicate', linked: true },
      new_value: { status: 'not_duplicate', linked: false, reasonCode: 'different_person' },
      reason: U1,
    });
    const changes = await changesOf(w, event);
    expect(changes.map((row) => [row.table_name, row.operation])).toStrictEqual([
      ['candidate_link', 'UPDATE'],
      ['hold_check_work', 'INSERT'],
      ['hold_check_work', 'INSERT'],
      ['duplicate_entry', 'UPDATE'],
    ]);
    expect(changes[0]?.old_row).toMatchObject(NULL_UNLINK);
    expect(changes[0]?.new_row).toMatchObject({
      unlinked_by: pa1.seeded.account.id,
      unlink_reason_code: 'different_person',
      unlink_reason: U1,
    });
    // The audit row holds the JSON text of the time: the unlinkedAt of the answer.
    const unlinkedAt = (changes[0]?.new_row as Row).unlinked_at;
    expect(new Date(String(unlinkedAt)).toISOString()).toBe(
      (res.body as { unlinkedAt: string }).unlinkedAt,
    );
    expect(changes[3]?.old_row).toMatchObject({
      status: 'duplicate',
      decided_by: pu4.seeded.account.id,
      decision_reason: R1,
    });
    expect(changes[3]?.new_row).toMatchObject({
      status: 'not_duplicate',
      decided_by: pa1.seeded.account.id,
      decision_reason: U1,
    });
    expect(await w.auditChanges('candidate_account')).toHaveLength(accountChanges);
    expect(await w.auditChanges('candidate_profile')).toHaveLength(profileChanges);
    await w.pg.link();
    for (const table of TABLES) {
      const result = await checkAuditChain({ url: w.pg.appUrl, database: CENTRAL, table });
      expect(result, table).toMatchObject({ status: 'ok', firstBrokenSeq: null, reason: null });
    }
  });

  it('TC-R1-50-14 the audit log keeps the first decision and the unlink, in this order', async () => {
    const w = world();
    const { m, pu4, sessions, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']]);
    const e12 = await e('C1', 'C2');
    const pa1 = session(sessions, 'PA1');

    expect((await ub(m, e12, UL1, { cookie: pa1.cookie })).status).toBe(200);

    const events = (await w.auditEvents()).filter(
      (row) =>
        row.object_id === e12 &&
        (row.action === 'duplicate.decide' || row.action === 'duplicate.unlink'),
    );
    expect(events.map((row) => row.action)).toStrictEqual(['duplicate.decide', 'duplicate.unlink']);
    expect(events[0]).toMatchObject({
      actor_id: pu4.seeded.account.id,
      new_value: { status: 'duplicate' },
      reason: R1,
    });
    expect(events[1]).toMatchObject({ actor_id: pa1.seeded.account.id, reason: U1 });
    const link = await linkOf(w, e12);
    expect(link?.linked_by).toBe(pu4.seeded.account.id);
    expect(isoOf(link?.linked_at)).toBe(iso50(600));
    const update = (await changesOf(w, events[1] ?? {})).find(
      (row) => row.table_name === 'duplicate_entry' && row.operation === 'UPDATE',
    );
    expect(update?.old_row).toMatchObject({
      decided_by: pu4.seeded.account.id,
      decision_reason: R1,
    });
  });

  it('TC-R1-50-15 each reason code of the list is accepted', async () => {
    const w = world();
    const { m, sessions, e } = await linkedWorld(
      w,
      ['C1', 'C2', 'C10', 'C11'],
      [
        ['C1', 'C2'],
        ['C1', 'C10'],
        ['C1', 'C11'],
        ['C2', 'C10'],
      ],
    );
    const pa1 = session(sessions, 'PA1');
    const sent: [string, string][] = [
      [await e('C1', 'C2'), 'different_person'],
      [await e('C1', 'C10'), 'wrong_decision'],
      [await e('C1', 'C11'), 'data_entry_error'],
      [await e('C2', 'C10'), 'other'],
    ];

    for (const [id, reasonCode] of sent) {
      expect((await ub(m, id, { reasonCode, reason: U1 }, { cookie: pa1.cookie })).status).toBe(
        200,
      );
    }

    for (const [id, reasonCode] of sent) {
      expect((await linkOf(w, id))?.unlink_reason_code).toBe(reasonCode);
      const events = await unlinkEvents(w, id);
      expect(events).toHaveLength(1);
      expect((events[0]?.new_value as Row).reasonCode).toBe(reasonCode);
    }
  });

  it('TC-R1-50-35 the R1-08 routes show an unlinked entry as not_duplicate', async () => {
    const w = world();
    const { m, pu4, made, e } = await linkedWorld(w, ['C1', 'C2'], [['C1', 'C2']], []);
    const e12 = await e('C1', 'C2');
    at50(w, 900);
    const pa1 = await loggedIn(w, 'PA1', m);
    expect((await ub(m, e12, UL1, { cookie: pa1.cookie })).status).toBe(200);
    const sa1 = await loggedIn(w, 'SA1', m);
    const cookie = pu4.cookie;

    const notDuplicate = await dl(m, { cookie }, '?status=not_duplicate');
    const duplicate = await dl(m, { cookie }, '?status=duplicate');
    const read = await dg(m, e12, { cookie });

    expect(notDuplicate.status).toBe(200);
    const items = (notDuplicate.body as { items: Row[] }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: e12, status: 'not_duplicate' });
    expect(duplicate.status).toBe(200);
    expect((duplicate.body as { items: Row[] }).items).toHaveLength(0);
    expect(read.status).toBe(200);
    const body = read.body as Row;
    expect(body.status).toBe('not_duplicate');
    // R1-26 (lead decision Q6): the decision is the confirm that made the link, and the unlink
    // is next to it.
    expect(body.decision).toStrictEqual({
      decision: 'duplicate',
      reason: R1,
      decidedAt: '2026-12-10T10:10:00.000Z',
      decidedBy: { name: pu4.seeded.account.name },
    });
    expect(body.unlink).toStrictEqual({
      reasonCode: 'different_person',
      reason: U1,
      unlinkedAt: '2026-12-10T10:15:00.000Z',
      unlinkedBy: { name: pa1.seeded.account.name },
    });
    expect(Object.keys(body).sort()).toStrictEqual([
      'accounts',
      'decision',
      'detectedAt',
      'fields',
      'id',
      'reopened',
      'score',
      'status',
      'unlink',
    ]);
    for (const staffCookie of [pu4.cookie, sa1.cookie]) {
      expectError(
        await dd(m, e12, { decision: 'duplicate', reason: R1 }, { cookie: staffCookie }),
        409,
        'duplicate_already_decided',
      );
    }
    expect(await linkRows(w)).toHaveLength(1);
    expect((await linkOf(w, e12))?.unlinked_at).not.toBeNull();
    expect(await lk(w, one(made, 'C1'))).toStrictEqual([]);
  });

  it('TC-R1-50-36 each unlink writes 1 log line with no personal data', async () => {
    const w = world();
    // The unlinks of TC-R1-50-11, TC-R1-50-18 (c) and TC-R1-50-19. e(1,2) has the unlink of
    // TC-R1-50-11, so the unlink with the SQL text of TC-R1-50-19 goes to e(2,10).
    const { m, sessions, e } = await linkedWorld(
      w,
      ['C1', 'C2', 'C10', 'C11', 'C8', 'C9'],
      [
        ['C1', 'C2'],
        ['C1', 'C11'],
        ['C2', 'C10'],
        ['C8', 'C9'],
      ],
    );
    const pa1 = session(sessions, 'PA1');
    const sent: [string, { reasonCode: string; reason: string }][] = [
      [await e('C1', 'C2'), UL1],
      [await e('C1', 'C11'), { reasonCode: 'other', reason: BENGALI_1000 }],
      [await e('C2', 'C10'), { reasonCode: 'other', reason: SQL_TEXT }],
      [await e('C8', 'C9'), { reasonCode: 'different_person', reason: BENGALI_REASON }],
    ];

    const answers: request.Response[] = [];
    for (const [id, body] of sent) answers.push(await ub(m, id, body, { cookie: pa1.cookie }));

    expect(answers.map((res) => res.status)).toStrictEqual([200, 200, 200, 200]);
    const lines = m.logs.lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    const unlinked = lines.filter((line) => line.event === 'duplicate_unlinked');
    expect(unlinked).toHaveLength(4);
    // The base fields of the logger: the keys of each line of the app.
    const base = Object.keys(lines[0] ?? {}).filter((key) => lines.every((line) => key in line));
    unlinked.forEach((line, index) => {
      expect(line).toMatchObject({
        entryId: sent[index]?.[0].toLowerCase(),
        reasonCode: sent[index]?.[1].reasonCode,
        actorId: pa1.seeded.account.id,
        requestId: answers[index]?.headers['x-request-id'],
      });
      const own = Object.keys(line)
        .filter((key) => !base.includes(key) && key !== 'event')
        .sort();
      expect(own).toStrictEqual(['actorId', 'entryId', 'reasonCode', 'requestId']);
    });
    const text = m.logs.text;
    for (const word of [U1, BENGALI_1000, BENGALI_REASON, 'DROP TABLE']) {
      expect(text).not.toContain(word);
    }
    const token = pa1.cookie.split('=')[1] ?? '';
    expect(token.length).toBeGreaterThan(0);
    expect(text).not.toContain(token);
    w.expectNoPersonalData(text);
  });
});
