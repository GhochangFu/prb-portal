// The drafts and the applications of an account with a staff lock (R1-116, rules 4 and 7): the
// candidate saves nothing, submits nothing and edits nothing, and nothing of the candidate changes.
import { F1 } from '@prb/files/test-support';
import { describe, expect, it } from 'vitest';
import { expectError, type ApiApp } from './account-world.js';
import { link, linkOf } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import { forcedSession, useStaffLocks } from './staff-lock-world.js';
import {
  APP,
  B0,
  SECTION,
  SVC_H,
  T1,
  call,
  draftD4,
  driveRows,
  fillDraft,
  setClock,
  submit,
  useSubmitWorld,
} from './submit-world.js';

const world = useSubmitWorld();
const locks = useStaffLocks();

const DBW = 'wbp_cons_2024';
const DBS = 'wbp_si_2024';
const TABLES = ['application_draft', 'application', 'summary_outbox'] as const;

async function stateOf(w: ProfileWorld): Promise<unknown> {
  const rows: unknown[] = [];
  for (const code of [DBW, DBS]) {
    for (const table of TABLES) rows.push(await driveRows(w, code, table));
  }
  return rows;
}

describe('the applications of an account with a staff lock', () => {
  it('TC-R1-116-22 no save, submit, edit, upload or download', async () => {
    const w = world();
    setClock(w, T1);
    const c: ApiApp = await w.c();
    const p1 = await draftD4(w, c);
    const sent = await submit(c, p1.cookie, DBW, B0(p1.version));
    expect(sent.status, sent.text).toBe(200);
    const p2 = await fillDraft(c, p1, DBS, [
      ['personal', {}],
      ['department', { departmental: false }],
    ]);
    // The upload link is from before the lock.
    const { uploadId } = linkOf(await link(c, p1.cookie, DBS, 'photo', F1));
    expect(uploadId).toMatch(/^[0-9a-z-]+$/);

    await locks.lock(w, p1.id);
    const before = await stateOf(w);
    const jobs = await w.jobPayloads();
    const steps: [Parameters<typeof call>[1], string, unknown][] = [
      ['put', SECTION(DBS, 'personal'), { version: p2.version, values: {} }],
      ['put', SECTION(DBW, 'service'), { version: p1.version, values: SVC_H(4, 0, 0) }],
      ['post', `${APP(DBS)}/submit`, B0(p2.version)],
      ['post', `${APP(DBS)}/files/${uploadId}/confirm`, undefined],
      ['post', `${APP(DBW)}/edit/otp`, {}],
      ['post', `${APP(DBW)}/edit/otp/verify`, { code: '482913' }],
      ['post', `${APP(DBW)}/edit`, { version: 1, values: {} }],
      ['get', `${APP(DBW)}/pdf`, undefined],
      ['get', `${APP(DBW)}/files/photo/link`, undefined],
    ];
    for (const [method, path, body] of steps) {
      const res = await call(c, method, path, {
        cookie: await forcedSession(c, p1.id),
        ...(body === undefined ? {} : { body }),
      });
      expect(res.status, path).toBe(401);
      expectError(res, 401, 'unauthorized');
    }
    expect(await stateOf(w)).toEqual(before);
    expect(await w.jobPayloads()).toEqual(jobs);
  });
});
