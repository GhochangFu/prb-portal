// The final submit at the same time as another request on the same rows (R1-16): the draft row
// of the candidate and the number sequence of the drive. 2 apps of the world (2 connection pools)
// send the requests; each run makes new accounts.
import { describe, expect, it } from 'vitest';
import type { Row } from './account-world.js';
import {
  B0,
  SVC_H,
  T1,
  applicationOf,
  draftD4,
  draftRow,
  driveEvents,
  driveRows,
  saveSection,
  setClock,
  submit,
  useSubmitWorld,
} from './submit-world.js';

const world = useSubmitWorld();

const DBW = 'wbp_cons_2024';
const RUNS = 20;

describe('the final submit at the same time', () => {
  it('TC-R1-16-41 2 submits of 1 candidate at the same time', { timeout: 300_000 }, async () => {
    const w = world();
    setClock(w, T1);
    const [a, b] = [await w.c(), await w.c()];
    for (let run = 0; run < RUNS; run += 1) {
      const p1 = await draftD4(w, a);
      const answers = await Promise.all([
        submit(a, p1.cookie, DBW, B0(p1.version)),
        submit(b, p1.cookie, DBW, B0(p1.version)),
      ]);
      for (const res of answers) expect(res.status, res.text).toBe(200);
      const [first, second] = answers.map((res) => res.body as Row);
      expect(second?.applicationNo).toBe(first?.applicationNo);
      expect(second?.submittedAt).toBe(first?.submittedAt);
      const rows = (await driveRows(w, DBW, 'application')).filter(
        (row) => row.candidate_id === p1.id,
      );
      expect(rows).toHaveLength(1);
      const outbox = (await driveRows(w, DBW, 'summary_outbox')).filter(
        (row) => (row.payload as Row).candidate_id === p1.id,
      );
      expect(outbox).toHaveLength(1);
      const events = (await driveEvents(w, DBW, 'application.submitted')).filter(
        (event) => event.actor_id === p1.id,
      );
      expect(events).toHaveLength(1);
    }
  });

  it('TC-R1-16-42 20 candidates submit at the same time', { timeout: 300_000 }, async () => {
    const w = world();
    setClock(w, T1);
    const [a, b] = [await w.c(), await w.c()];
    const drafts = [];
    for (let n = 0; n < RUNS; n += 1) drafts.push(await draftD4(w, a));
    const answers = await Promise.all(
      drafts.map((made, n) => submit(n % 2 === 0 ? a : b, made.cookie, DBW, B0(made.version))),
    );
    for (const res of answers) expect(res.status, res.text).toBe(200);
    const numbers = answers.map((res) => (res.body as { applicationNo: string }).applicationNo);
    for (const number of numbers) expect(number).toMatch(/^WC24\d{6}$/);
    expect(new Set(numbers).size).toBe(RUNS);
    expect(await driveRows(w, DBW, 'application')).toHaveLength(RUNS);
    expect(await driveRows(w, DBW, 'summary_outbox')).toHaveLength(RUNS);
  });

  it('TC-R1-16-43 a save and a submit at the same time', { timeout: 300_000 }, async () => {
    const w = world();
    setClock(w, T1);
    const [a, b] = [await w.c(), await w.c()];
    for (let run = 0; run < RUNS; run += 1) {
      const p1 = await draftD4(w, a);
      const [save, sent] = await Promise.all([
        saveSection(a, p1.cookie, DBW, 'service', p1.version, SVC_H(5, 0, 0)),
        submit(b, p1.cookie, DBW, B0(p1.version)),
      ]);
      expect([save.status, sent.status]).not.toEqual([200, 200]);
      const application = await applicationOf(w, DBW, p1.id);
      if (save.status === 200) {
        // (a) The save came first.
        expect(sent.status, sent.text).toBe(409);
        expect((sent.body as Row).error).toBe('draft_changed');
        expect(application).toBeUndefined();
      } else {
        // (b) The submit came first.
        expect(sent.status, sent.text).toBe(200);
        expect(save.status, save.text).toBe(409);
        expect(['application_submitted', 'draft_changed']).toContain((save.body as Row).error);
        expect((application?.extra_fields as Row).service_years).toBe(3);
        expect(((await draftRow(w, DBW, p1.id))?.field_values as Row).service_years).toBe(3);
      }
    }
  });
});
