// R1-147 (owner decision of 2026-12-29, message 4): the draft view says that the profile changed
// after the start of the draft. The profile and the draft have the time of the service clock.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  B0,
  P1,
  T1,
  changePersonal,
  draftD4,
  readDraft,
  saveSection,
  setClock,
  start,
  submit,
  useSubmitWorld,
  versionOf,
} from './submit-world.js';

const world = useSubmitWorld();

const DBW = 'wbp_cons_2024';
const LATER = '2024-03-10T06:40:00.000Z';
const LAST = '2024-03-10T06:50:00.000Z';

function viewOf(res: request.Response): Record<string, unknown> {
  expect(res.status, res.text).toBeLessThan(300);
  return res.body as Record<string, unknown>;
}

describe('a profile that changed after the start of a draft', () => {
  it('TC-R1-147-21 only a real change after the start gives profileChanged, until the submit', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await draftD4(w, c, P1);
    expect(viewOf(await readDraft(c, p1.cookie, DBW))).not.toHaveProperty('profileChanged');

    // The same values: no write, so no change.
    setClock(w, LATER);
    await changePersonal(w, p1.cookie, {});
    expect(viewOf(await readDraft(c, p1.cookie, DBW))).not.toHaveProperty('profileChanged');

    await changePersonal(w, p1.cookie, { fatherName: 'SUBRATA K MONDAL' });
    expect(viewOf(await readDraft(c, p1.cookie, DBW)).profileChanged).toBe(true);
    expect(viewOf(await start(c, p1.cookie, DBW)).profileChanged).toBe(true);

    // A later save of a step does not remove it: the candidate did not check the details there.
    setClock(w, LAST);
    const version = await versionOf(c, p1.cookie, DBW);
    const saved = viewOf(
      await saveSection(c, p1.cookie, DBW, 'education', version, {
        class_x_year: 2012,
        hs_passed: true,
        hs_year: 2014,
      }),
    );
    expect(saved.version).toBe(version + 1);
    expect(saved.profileChanged).toBe(true);
  });

  it('TC-R1-147-22 a submitted application has no key, and a later change does not change it', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await draftD4(w, c, P1);
    setClock(w, LATER);
    await changePersonal(w, p1.cookie, { fatherName: 'SUBRATA K MONDAL' });
    const sent = viewOf(await submit(c, p1.cookie, DBW, B0(p1.version)));
    expect(sent.state).toBe('submitted');
    expect(sent).not.toHaveProperty('profileChanged');

    setClock(w, LAST);
    await changePersonal(w, p1.cookie, { fatherName: 'SUBRATA L MONDAL' });
    const after = viewOf(await readDraft(c, p1.cookie, DBW));
    expect(after).not.toHaveProperty('profileChanged');
    expect(after.submittedAt).toBe(LATER);
    expect(after.applicant).toMatchObject({ fatherName: 'SUBRATA K MONDAL' });
  });
});
