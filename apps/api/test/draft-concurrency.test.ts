// Requests at the same time on 1 draft (R1-14, guard task): the version of the draft lets exactly
// 1 of 2 different saves write; 2 equal saves write 1 time. And the client address of the audit
// row does not come from text in X-Forwarded-For.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { IPA, expectError, records, type ApiApp } from './account-world.js';
import {
  EDU_B,
  EDU_W,
  P1,
  P1_FORM,
  SVC_E,
  SVC_N,
  T1,
  bodyOf,
  draftRow,
  driveChanges,
  driveEvents,
  driveRows,
  readDraft,
  saveSection,
  setClock,
  useDraftWorld,
  withDraft,
  type Cand,
} from './draft-world.js';

const world = useDraftWorld();

const DBW = 'wbp_cons_2024';
const RUNS = 20;

type World = ReturnType<typeof world>;

// A new draft of P1 with service saved with SVC-N (version 2).
async function atVersion2(w: World, c: ApiApp): Promise<Cand> {
  const made = await withDraft(w, c, P1);
  const res = await saveSection(c, made.cookie, DBW, 'service', 1, SVC_N);
  expect(res.status, res.text).toBe(200);
  return made;
}

// The 2 requests start together: each waits for the barrier before it is sent.
async function together(
  first: () => Promise<request.Response>,
  second: () => Promise<request.Response>,
): Promise<[request.Response, request.Response]> {
  let open: () => void = () => undefined;
  const barrier = new Promise<void>((resolve) => {
    open = resolve;
  });
  const runs = [barrier.then(first), barrier.then(second)] as const;
  open();
  return Promise.all(runs);
}

// The audit rows of the test of 1 account.
async function auditOf(
  w: World,
  accountId: string,
): Promise<{ events: string[]; changes: string[] }> {
  const events = (await driveEvents(w, DBW)).filter((row) => row.object_id === accountId);
  const changes = (await driveChanges(w, DBW, 'application_draft')).filter(
    (row) => row.actor_id === accountId,
  );
  return {
    events: events.map((row) => String(row.action)),
    changes: changes.map((row) => String(row.operation)),
  };
}

function expectNoDeadlock(c: ApiApp): void {
  expect(JSON.stringify(records(c)).toLowerCase()).not.toContain('deadlock');
}

describe('requests at the same time on 1 draft', () => {
  it('TC-R1-14-38 2 different saves of 1 section: exactly 1 writes', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const b = { ...SVC_N, nco: true };
    for (let run = 0; run < RUNS; run += 1) {
      const made = await atVersion2(w, c);
      const answers = await together(
        () => saveSection(c, made.cookie, DBW, 'service', 2, SVC_E),
        () => saveSection(c, made.cookie, DBW, 'service', 2, b),
      );
      const statuses = answers.map((res) => res.status).sort();
      expect(statuses, `run ${String(run)}`).toEqual([200, 409]);
      const index = answers.findIndex((res) => res.status === 200);
      const won = answers[index];
      const lost = answers[1 - index];
      if (won === undefined || lost === undefined) throw new Error('no answer');
      expect(bodyOf(won).version).toBe(3);
      expectError(lost, 409, 'draft_changed');
      const values = index === 0 ? SVC_E : b;
      // Never a mix: the row has the profile values and exactly the values of the 200 request.
      expect((await draftRow(w, DBW, made.id))?.field_values).toStrictEqual({
        ...P1_FORM,
        ...values,
      });
      expect(await auditOf(w, made.id)).toStrictEqual({
        events: ['application.draft_started', 'application.draft_saved', 'application.draft_saved'],
        changes: ['INSERT', 'UPDATE', 'UPDATE'],
      });
    }
    expectNoDeadlock(c);
  });

  it('TC-R1-14-39 saves of 2 sections with 1 version: exactly 1 writes', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    for (let run = 0; run < RUNS; run += 1) {
      const made = await atVersion2(w, c);
      const answers = await together(
        () => saveSection(c, made.cookie, DBW, 'personal', 2, {}),
        () => saveSection(c, made.cookie, DBW, 'education', 2, EDU_B),
      );
      expect(answers.map((res) => res.status).sort(), `run ${String(run)}`).toEqual([200, 409]);
      const index = answers.findIndex((res) => res.status === 200);
      const sections: [string, Record<string, unknown>][] = [
        ['personal', {}],
        ['education', EDU_B],
      ];
      const won = sections[index];
      const lost = sections[1 - index];
      if (won === undefined || lost === undefined) throw new Error('no section');
      const lostAnswer = answers[1 - index];
      if (lostAnswer === undefined) throw new Error('no answer');
      expectError(lostAnswer, 409, 'draft_changed');
      const row = await draftRow(w, DBW, made.id);
      expect(row?.saved_sections).toEqual(
        ['personal', 'service', 'education'].filter((id) => id === 'service' || id === won[0]),
      );
      // The values of the refused section are not stored either.
      expect(row?.field_values).toStrictEqual({
        ...P1_FORM,
        ...SVC_N,
        ...(won[0] === 'education' ? EDU_W : {}),
      });
      expect((await auditOf(w, made.id)).events).toHaveLength(3);

      // The refused section with the new version.
      const read = await readDraft(c, made.cookie, DBW);
      expect(bodyOf(read).version).toBe(3);
      const again = await saveSection(c, made.cookie, DBW, lost[0], 3, lost[1]);
      expect(again.status, again.text).toBe(200);
      expect(bodyOf(again).version).toBe(4);
    }
    expectNoDeadlock(c);
  });

  it('TC-R1-14-40 2 equal saves at the same time write 1 time', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    for (let run = 0; run < RUNS; run += 1) {
      const made = await withDraft(w, c, P1);
      const answers = await together(
        () => saveSection(c, made.cookie, DBW, 'service', 1, SVC_N),
        () => saveSection(c, made.cookie, DBW, 'service', 1, SVC_N),
      );
      for (const res of answers) {
        expect(res.status, `run ${String(run)} ${res.text}`).toBe(200);
        expect(bodyOf(res).version).toBe(2);
      }
      expect(answers[0].body).toStrictEqual(answers[1].body);
      expect((await draftRow(w, DBW, made.id))?.field_values).toMatchObject(SVC_N);
      expect(await auditOf(w, made.id)).toStrictEqual({
        events: ['application.draft_started', 'application.draft_saved'],
        changes: ['INSERT', 'UPDATE'],
      });
    }
    expectNoDeadlock(c);
  });

  it('TC-R1-14-45 SQL text in X-Forwarded-For is not the address of the audit row', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1);
    // The app trusts 1 proxy: the last entry is the address of the test client.
    const res = await saveSection(c, p1.cookie, DBW, 'service', 1, SVC_N, {
      'X-Forwarded-For': `198.51.100.9'; drop table audit_event; --, ${IPA}`,
    });
    expect(res.status, res.text).toBe(200);
    const events = await driveEvents(w, DBW, 'application.draft_saved');
    expect(events).toHaveLength(1);
    expect(events[0]?.ip).toBe(IPA);
    expect(await driveRows(w, DBW, 'application_draft')).toHaveLength(1);
    expect((await driveEvents(w, DBW)).length).toBeGreaterThan(0);
    const registry = await w.central(
      async (client) => (await client.query('select drive_code from drive_database')).rowCount,
    );
    expect(registry).toBeGreaterThanOrEqual(4);
  });
});
