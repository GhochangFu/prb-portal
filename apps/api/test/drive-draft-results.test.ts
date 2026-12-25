// The changed results of the test candidates of a draft (R1-108, design §8.4, §10, §14): the list
// with the old and the new value, and the accept with 1 reason and 1 audit event.
import type { JsonObject } from '@prb/drive-config/test-support';
import { describe, expect, it } from 'vitest';
import type { DraftResultsBody } from '../src/drive-draft/drive-draft.dto.js';
import {
  NO_ID,
  accept,
  d1,
  draftRows,
  editor,
  fullFee,
  getDraft,
  idsOf,
  names,
  nothingWritten,
  putSource,
  results,
  resultsOf,
  started,
  stateOf,
  useDraftWorld,
  type Editor,
} from './drive-draft-world.js';
import type { PublishWorld } from './publish-world.js';
import { both, split } from './race-helpers.js';
import { IPA, eventsOf, expectActor, expectError, withBlockedAudit } from './staff-world.js';

const world = useDraftWorld();

const REASON = 'Order 12/2026: the fee is 160 rupees';
const CANDIDATE_BYTES = 8_388_608;

type Entry = JsonObject & { id: string; expected: Record<string, unknown> };

// A draft of R whose changes are all open: the fee 160 rupees in fee_full.
async function withChanges(w: PublishWorld, driveCode?: string): Promise<Editor> {
  const body = driveCode === undefined ? await d1(w) : await started(w, { driveCode });
  const draft = editor(w, body);
  await draft.save(fullFee(draft.body, 16_000));
  return draft;
}

async function textOf(w: PublishWorld, id: string): Promise<string> {
  const row = (await draftRows(w)).testSets.find((set) => set.draft_id === id);
  return row?.candidates as string;
}

async function entriesOf(w: PublishWorld, id: string): Promise<Entry[]> {
  return (JSON.parse(await textOf(w, id)) as { candidates: Entry[] }).candidates;
}

function first<T>(list: readonly T[]): T {
  const [entry] = list;
  if (entry === undefined) throw new Error('an empty list');
  return entry;
}

// The changed results of the answer: a list.
function listOf({ changed }: DraftResultsBody): NonNullable<DraftResultsBody['changed']> {
  if (changed === null) throw new Error('no list of the changed results');
  return changed;
}

describe('the changed results', () => {
  it('TC-R1-108-66 a super admin and a PRB admin read the old and the new results', async () => {
    const w = world();
    const draft = await withChanges(w);
    const entries = new Map((await entriesOf(w, draft.id)).map((entry) => [entry.id, entry]));
    const body = await results(w, draft.id);
    expect(body).toMatchObject({ revision: 2, total: 195, gaps: 0 });
    const list = listOf(body);
    expect(list).toHaveLength(150);
    for (const { id, note, changes } of list) {
      const entry = entries.get(id);
      const fee = entry?.expected.fee as { online: number; esahaj?: number };
      // Some candidates have no note.
      expect(note, id).toBe(entry?.note ?? '');
      const old = [fee.esahaj, fee.online].filter((amount) => amount !== undefined);
      expect(
        changes.map((change) => change.old),
        id,
      ).toStrictEqual(old);
      expect(
        changes.every(({ path }) => path === 'fee.online' || path === 'fee.esahaj'),
        id,
      ).toBe(true);
      expect(new Set(changes.map((change) => Number(change.new) - Number(change.old))).size).toBe(
        1,
      );
    }
    expect(await results(w, draft.id, 'PA1')).toStrictEqual(body);
    const reads = await w.auditEvents('drive_config_draft.results_read');
    expect(reads.map((event) => event.actor_id)).toStrictEqual([
      w.account('SA1').account.id,
      w.account('PA1').account.id,
    ]);
    expect(reads.at(-1)).toMatchObject({
      object_type: 'drive_config_draft',
      object_id: draft.id,
      new_value: { revision: 2, changed: 150 },
    });

    await w.cookie('PU1');
    const before = await stateOf(w);
    const send = { revision: 2, reason: REASON, candidateIds: idsOf(body) };
    expectError(await accept(w, draft.id, send, 'PA1'), 403, 'forbidden');
    expectError(await accept(w, draft.id, { ...send, reason: '' }, 'PA1'), 403, 'forbidden');
    expectError(await w.send('PU1', 'get', resultsOf(draft.id)), 403, 'forbidden');
    expectError(await w.send('SA1', 'get', resultsOf(NO_ID)), 404, 'config_draft_not_found');
    expectError(await accept(w, NO_ID, send), 404, 'config_draft_not_found');
    await nothingWritten(w, before);
  });

  it('TC-R1-108-67 a person who only accepts gives 1 reason and is a writer', async () => {
    const w = world();
    const draft = await withChanges(w);
    const list = listOf(await results(w, draft.id));
    const candidateIds = idsOf({ changed: list });
    const send = { revision: 2, reason: REASON, candidateIds };
    await w.cookie('SA2');
    const before = await stateOf(w);
    for (const [reason, code] of [
      [undefined, 'reason_required'],
      [null, 'reason_required'],
      ['', 'reason_required'],
      [' \n\t\u2028 ', 'reason_required'],
      ['😀'.repeat(1001), 'reason_too_long'],
    ] as const) {
      expectError(await accept(w, draft.id, { ...send, reason }, 'SA2'), 422, code);
    }
    for (const reason of ['a\u0000b', 5, 'x'.repeat(4001)]) {
      expectError(await accept(w, draft.id, { ...send, reason }, 'SA2'), 400, 'bad_request');
    }
    await nothingWritten(w, before);

    const long = `${'আ'.repeat(499)}\n${'😀'.repeat(500)}`;
    const cases = [
      [draft, long, long.replaceAll('\n', ' ')],
      [await withChanges(w, 'kp_cons_2028'), 'x', 'x'],
      [await withChanges(w, 'kp_cons_2029'), ' Order\u2028\r\n12/2026 ', 'Order 12/2026'],
    ] as const;
    const { account } = w.account('SA2');
    const sa1 = w.account('SA1').account;
    for (const [one, reason, stored] of cases) {
      const res = await accept(w, one.id, { ...send, reason }, 'SA2');
      expect(res.status, res.text).toBe(200);
      const person = { id: account.id, name: account.name };
      expect(res.body).toStrictEqual({
        ...one.body,
        revision: 3,
        updatedBy: person,
        updatedAt: (res.body as { updatedAt: string }).updatedAt,
        writers: [{ id: sa1.id, name: sa1.name }, person],
      });
      expect(await getDraft(w, one.id)).toStrictEqual(res.body);
      const event = (await w.auditEvents('drive_config_draft.results_accepted')).at(-1);
      if (event === undefined) throw new Error('no event');
      expectActor(event, account, IPA, res);
      expect(event).toMatchObject({
        object_type: 'drive_config_draft',
        object_id: one.id,
        reason: stored,
        old_value: { revision: 2 },
      });
      expect(event.new_value).toStrictEqual({
        revision: 3,
        results: list.map(({ id, changes }) => ({ id, changes })),
      });
      expect(await results(w, one.id)).toStrictEqual({
        revision: 3,
        total: 195,
        gaps: 0,
        changed: [],
      });
    }
    const lines = eventsOf(w.M, 'drive_draft_results_accepted');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({ draftId: draft.id, accountId: account.id });
    const logs = w.M.logs.lines.join('\n');
    expect(logs).not.toContain('Order');
    expect(logs).not.toContain(first(candidateIds));
  });

  it('TC-R1-108-68 only the accepted candidates change, and the last one passes the check', async () => {
    const w = world();
    const draft = await withChanges(w);
    const start = await entriesOf(w, draft.id);
    const list = listOf(await results(w, draft.id));
    const last = first(list);
    await draft.accept(idsOf({ changed: list.slice(1) }));
    expect(await draft.check()).toMatchObject({
      status: 'failed',
      candidates: { total: 195, passed: 194, failed: 1 },
    });
    expect((await results(w, draft.id)).changed).toStrictEqual([last]);
    const between = await entriesOf(w, draft.id);
    expect(between.find(({ id }) => id === last.id)).toStrictEqual(
      start.find(({ id }) => id === last.id),
    );
    await draft.accept([last.id]);
    expect((await draft.check()).status).toBe('passed');

    const changes = new Map(list.map((entry) => [entry.id, entry.changes]));
    const wanted = start.map((entry) => {
      const fee = { ...(entry.expected.fee as object) } as Record<string, unknown>;
      for (const { path, new: value } of changes.get(entry.id) ?? []) {
        fee[path.slice('fee.'.length)] = value;
      }
      return { ...entry, expected: { ...entry.expected, fee } };
    });
    expect(await entriesOf(w, draft.id)).toStrictEqual(wanted);
  });

  it('TC-R1-108-69 a later save opens the changes again, and an old accept is refused', async () => {
    const w = world();
    const draft = await withChanges(w);
    const old = listOf(await results(w, draft.id));
    await draft.accept();
    // A page from before the accept can also not save.
    expectError(
      await w.send('SA1', 'post', `/admin/v1/drive-drafts/${draft.id}/basic`, {
        body: { revision: 2, ...names('KP 2027') },
      }),
      409,
      'config_draft_changed',
    );
    await draft.save(fullFee(draft.body, 17_000), 'SA2');
    const list = listOf(await results(w, draft.id));
    expect(idsOf({ changed: list })).toStrictEqual(idsOf({ changed: old }));
    for (const [index, { changes }] of list.entries()) {
      const accepted = old[index]?.changes.map((change) => change.new);
      expect(changes.map((change) => change.old)).toStrictEqual(accepted);
      expect(changes.map((change) => change.new)).not.toStrictEqual(accepted);
    }
    const before = await stateOf(w);
    for (const revision of [2, 3, 5]) {
      const body = { revision, reason: REASON, candidateIds: idsOf({ changed: list }) };
      expectError(await accept(w, draft.id, body), 409, 'config_draft_changed');
    }
    await nothingWritten(w, before);
  });

  it('TC-R1-108-70 a gap and a loader error cannot be accepted', async () => {
    const w = world();
    await putSource(w, {
      code: 'kp_gap_2024',
      edit: (config) => {
        const { fee } = config.rules as { fee: { rows: { when: { values: string[] } }[] } };
        for (const { when } of fee.rows) when.values = when.values.filter((code) => code !== 'O');
      },
    });
    const gap = editor(w, await started(w, { sourceDrive: 'kp_gap_2024' }));
    const loader = await withChanges(w, 'kp_cons_2028');
    const ids = idsOf(await results(w, loader.id));
    await loader.save(names('KP 2028', ''));
    const gapList = await results(w, gap.id);
    expect(gapList).toMatchObject({ changed: null, total: 195 });
    expect(gapList.gaps).toBeGreaterThan(0);
    expect(await results(w, loader.id)).toStrictEqual({
      revision: 3,
      total: 0,
      gaps: 0,
      changed: null,
    });
    const before = await stateOf(w);
    for (const draft of [gap, loader]) {
      const { revision } = draft.body;
      const res = await accept(w, draft.id, { revision, reason: REASON, candidateIds: ids });
      expectError(res, 422, 'config_draft_not_acceptable');
    }
    await nothingWritten(w, before);
  });

  it('TC-R1-108-71 the accept takes no candidate value and no other key', async () => {
    const w = world();
    const draft = await withChanges(w);
    const candidateIds = idsOf(await results(w, draft.id));
    const send = { revision: 2, reason: REASON, candidateIds };
    const before = await stateOf(w);
    for (const change of [
      { values: { gender: 'F' } },
      { aadhaar: '999999999999' },
      { candidates: [{ id: 'new', values: {}, expected: {} }] },
      { changes: [{ path: 'fee.online', new: 1 }] },
      { candidateIds: [{ id: first(candidateIds), values: { gender: 'F' } }] },
      { candidateIds: [{ id: 'new', note: 'n', aadhaar: '999999999999' }] },
    ]) {
      const res = await accept(w, draft.id, { ...send, ...change });
      expect(res.status, JSON.stringify(change)).toBe(400);
    }
    await nothingWritten(w, before);
  });

  it('TC-R1-108-101 an e-Sahaj amount does not lose its test', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    const source = new Map((await entriesOf(w, draft.id)).map((entry) => [entry.id, entry]));
    const fullPaise = draft.body.basic.feeRows.find(({ id }) => id === 'fee_full')?.applicationFee;
    const fee = fullPaise ?? 0;
    await draft.save(fullFee(draft.body, fee, { enabled: false }));
    const lost = listOf(await results(w, draft.id));
    expect(lost).toHaveLength(193);
    for (const { changes } of lost) {
      expect(changes).toMatchObject([{ path: 'fee.esahaj', new: null }]);
    }
    await draft.accept();
    expect((await draft.check()).status).toBe('passed');
    for (const { expected } of await entriesOf(w, draft.id)) {
      expect(expected.fee).not.toHaveProperty('esahaj');
    }

    await draft.save(fullFee(draft.body, fee, { enabled: true, chargePaise: 3000 }));
    expect((await draft.check()).status).toBe('failed');
    const again = listOf(await results(w, draft.id));
    expect(idsOf({ changed: again })).toStrictEqual(idsOf({ changed: lost }));
    for (const { id, changes } of again) {
      const amounts = source.get(id)?.expected.fee as { online: number; esahaj: number };
      expect(changes, id).toStrictEqual([
        { path: 'fee.esahaj', old: amounts.esahaj, new: amounts.esahaj + 700 },
      ]);
    }
  });

  it('TC-R1-108-102 of 2 accepts at the same time, exactly 1 is stored', async () => {
    const w = world();
    const draft = await withChanges(w);
    const candidateIds = idsOf(await results(w, draft.id));
    const people = ['SA1', 'SA2'] as const;
    for (const name of people) await w.cookie(name);
    const send = (index: 0 | 1) =>
      accept(
        w,
        draft.id,
        { revision: 2, reason: `Reason of ${people[index]}`, candidateIds },
        people[index],
      );
    const { winner, lost } = split(
      await both(
        () => send(0),
        () => send(1),
      ),
      'accept',
    );
    expectError(lost, 409, 'config_draft_changed');
    const events = await w.auditEvents('drive_config_draft.results_accepted');
    expect(events.map((event) => event.reason)).toStrictEqual([`Reason of ${people[winner]}`]);
    const { writers } = await getDraft(w, draft.id);
    const ids = ['SA1', people[winner]].map((name) => w.account(name as 'SA1').account.id);
    expect(writers.map(({ id }) => id)).toStrictEqual([...new Set(ids)]);
    const before = await stateOf(w);
    expectError(await send(winner), 409, 'config_draft_changed');
    await nothingWritten(w, before);

    const other = await withChanges(w, 'kp_cons_2028');
    const state = await stateOf(w);
    const blocked = await withBlockedAudit(w, 'drive_config_draft.results_accepted', () =>
      accept(w, other.id, { revision: 2, reason: REASON, candidateIds }),
    );
    expectError(blocked, 500, 'internal_error');
    await nothingWritten(w, state);
  });

  it('TC-R1-108-103 only the listed changes can be accepted', async () => {
    const w = world();
    const draft = await withChanges(w);
    const ids = idsOf(await results(w, draft.id));
    const same = (await entriesOf(w, draft.id)).find(({ id }) => !ids.includes(id));
    const before = await stateOf(w);
    const send = (candidateIds: unknown) =>
      accept(w, draft.id, { revision: 2, reason: REASON, candidateIds });
    for (const list of [
      [],
      [...ids, first(ids)],
      undefined,
      first(ids),
      [''],
      [5],
      ['x'.repeat(65)],
      Array.from({ length: 1001 }, (_, index) => `c${String(index)}`),
    ]) {
      expectError(await send(list), 400, 'bad_request');
    }
    for (const id of [same?.id, 'no-candidate', '__proto__', first(ids).toUpperCase()]) {
      expectError(await send([...ids, id]), 422, 'config_draft_result_unknown');
    }
    await nothingWritten(w, before);
  });

  it('TC-R1-108-131 an accept above the limit of the candidate file', async () => {
    const w = world();
    const draft = editor(w, await d1(w));
    await draft.save(fullFee(draft.body, 97_999));
    await draft.accept();
    // The online amount gets 1 digit more.
    await draft.save(fullFee(draft.body, 98_000));
    const root = JSON.parse(await textOf(w, draft.id)) as {
      candidates: { values: Record<string, unknown> }[];
    };
    const text = () => `${JSON.stringify(root, null, 2)}\n`;
    const { values } = first(root.candidates);
    values.long_text = '';
    values.long_text = 'x'.repeat(CANDIDATE_BYTES - 1 - Buffer.byteLength(text()));
    await w.pg.guardOff('prb_central', (c) =>
      c.query('update public.drive_config_draft_test_set set candidates = $1', [text()]),
    );
    const candidateIds = idsOf(await results(w, draft.id));
    expect(candidateIds.length).toBeGreaterThan(0);
    const before = await stateOf(w);
    const { revision } = draft.body;
    const res = await accept(w, draft.id, { revision, reason: REASON, candidateIds });
    expectError(res, 422, 'config_draft_too_large');
    await nothingWritten(w, before);
  });
});
