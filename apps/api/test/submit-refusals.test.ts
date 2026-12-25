// The refusals of the final submit (R1-16): each refusal writes nothing (no application row, no
// outbox row, no audit row, no change of the draft) and shows no detail; the checks come in a
// fixed order (TC-R1-16-31).
import { checklistDigestOf, type DraftView } from '@prb/application';
import { F1, J, PDF } from '@prb/files/test-support';
import { driveDb, withAdmin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ApiApp, Row } from './account-world.js';
import { call } from './draft-world.js';
import { fileDrive, link, linkOf } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import {
  AFTER,
  B0,
  D4_SECTIONS,
  LAST,
  NO_DIGEST,
  P1,
  P7,
  SUBMIT,
  T1,
  applicationOf,
  cand,
  changePersonal,
  countsOf,
  digestOf,
  draftD4,
  draftRow,
  driveEvents,
  fillDraft,
  moveDraft,
  readDraft,
  removeAddress,
  seedVersion,
  sequenceOf,
  setAccountName,
  setClock,
  submit,
  up,
  useSubmitWorld,
  type Cand,
} from './submit-world.js';
import { expectNotInText } from './helpers.js';

const world = useSubmitWorld();

const DBW = 'wbp_cons_2024';
const DOCS = 't_docs_2024';

// The texts that no error body has: a value of the candidate, a stack or SQL.
const FORBIDDEN = ['ANANYA', '1995', 'Kolkata', 'stack', 'SQL'];

async function setup(): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  setClock(w, T1);
  return { w, c: await w.c() };
}

// A refusal (TC-R1-16-31): the status and the exact body, no write (the counts, the draft version
// and the sequence are the same), the draft is not locked, and the body has no detail.
async function refused(
  w: ProfileWorld,
  account: { id: string },
  run: () => Promise<request.Response>,
  status: number,
  error: string,
  extra: Record<string, unknown> = {},
  options: { code?: string; sequence?: boolean } = {},
): Promise<void> {
  const code = options.code ?? DBW;
  const counts = await countsOf(w, code, account.id);
  const sequence = await sequenceOf(w, code);
  const res = await run();
  expect(res.status, res.text).toBe(status);
  expect(res.body).toStrictEqual({ error, ...extra, requestId: res.headers['x-request-id'] });
  expect(await countsOf(w, code, account.id)).toStrictEqual(counts);
  if (options.sequence !== false) expect(await sequenceOf(w, code)).toStrictEqual(sequence);
  const draft = await draftRow(w, code, account.id);
  if (draft !== undefined) expect(draft.submitted_at).toBeNull();
  for (const text of FORBIDDEN) expectNotInText(res.text, text);
  // No English sentence after the error value.
  expect(res.text.slice(res.text.indexOf(error) + error.length)).not.toMatch(/ [a-z]{4,}/);
}

// A draft of wbp_cons_2024 with the sections and the files of the test.
async function draftOf(
  w: ProfileWorld,
  c: ApiApp,
  options: { education?: boolean; signature?: boolean } = {},
): Promise<Cand & { version: number }> {
  const made = await cand(w, c, P1);
  const sections = D4_SECTIONS.filter(([id]) => id !== 'education' || options.education !== false);
  const files: [string, Uint8Array][] = [['photo', F1]];
  if (options.signature !== false) files.push(['signature', J(350, 90, 10240)]);
  return fillDraft(c, made, DBW, sections, files);
}

// Version 2 of wbp_cons_2024 with the upper age limit 27 in each band (P1 is 28 on 2024-01-01).
function ageVersion2(w: ProfileWorld): Promise<void> {
  return seedVersion(w, {
    code: DBW,
    version: 2,
    edit: (config) => {
      const rules = config.rules as { age: { bands: { maxYears: number }[] } };
      for (const band of rules.age.bands) band.maxYears = 27;
    },
  });
}

// A new login after a change of the clock.
async function relogin(w: ProfileWorld, c: ApiApp, made: Cand): Promise<string> {
  return w.login(c, made.mobile, made.password);
}

describe('the refusals of the final submit', () => {
  it('TC-R1-16-23 rule re-check with the version of the draft', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const p3 = await draftD4(w, c, P1, 'RAHUL DAS');
    await ageVersion2(w);
    // Owner decision OQ3 (b): the re-check of R1-54 moves a draft to v2; then v2 checks it.
    await moveDraft(w, DBW, p1.id, 2);
    await refused(w, p1, () => submit(c, p1.cookie, DBW, B0(p1.version)), 409, 'not_eligible', {
      rules: ['age'],
    });
    // A draft that is still on v1 is checked with v1: 200, the row has config_version 1.
    const ok = await submit(c, p3.cookie, DBW, B0(p3.version));
    expect(ok.status, ok.text).toBe(200);
    expect(await applicationOf(w, DBW, p3.id)).toMatchObject({ config_version: 1 });
  });

  it('TC-R1-16-24 a form section is not complete', async () => {
    const { w, c } = await setup();
    const a = await draftOf(w, c, { education: false });
    await refused(w, a, () => submit(c, a.cookie, DBW, B0(a.version)), 409, 'section_incomplete', {
      sections: ['education'],
    });
    const b = await draftD4(w, c);
    await changePersonal(w, b.cookie, { category: 'OBC' });
    await refused(w, b, () => submit(c, b.cookie, DBW, B0(b.version)), 409, 'section_incomplete', {
      sections: ['personal'],
    });
  });

  it('TC-R1-16-25 a required upload is not checked', async () => {
    const { w, c } = await setup();
    const slots = { slots: ['signature'] };
    // (a) Only the photo.
    const a = await draftOf(w, c, { signature: false });
    await refused(
      w,
      a,
      () => submit(c, a.cookie, DBW, B0(a.version)),
      409,
      'upload_incomplete',
      slots,
    );
    // (b) The link of the signature issued and not confirmed.
    const b = await draftOf(w, c, { signature: false });
    linkOf(await link(c, b.cookie, DBW, 'signature', J(350, 90, 10240)));
    await refused(
      w,
      b,
      () => submit(c, b.cookie, DBW, B0(b.version)),
      409,
      'upload_incomplete',
      slots,
    );
    // (c) The signature refused (a wrong size).
    const d = await draftOf(w, c, { signature: false });
    const wrong = await up(c, d.cookie, DBW, 'signature', J(350, 63, 10240));
    expect(wrong.status, wrong.text).toBe(422);
    await refused(
      w,
      d,
      () => submit(c, d.cookie, DBW, B0(d.version)),
      409,
      'upload_incomplete',
      slots,
    );
    // (d) P7 (OBC) on t_docs_2024: the caste certificate is required.
    await fileDrive(w, DOCS);
    const p7 = await fillDraft(c, await cand(w, c, P7), DOCS, D4_SECTIONS, [
      ['photo', F1],
      ['signature', J(350, 90, 10240)],
      ['document.madhyamik_admit', PDF(204800)],
    ]);
    await refused(
      w,
      p7,
      () => submit(c, p7.cookie, DOCS, B0(p7.version)),
      409,
      'upload_incomplete',
      { slots: ['document.caste_cert'] },
      { code: DOCS },
    );
  });

  it('TC-R1-16-26 a checklist box is not ticked', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const all = B0(p1.version).checklist as string[];
    const without = (id: string): string[] => all.filter((entry) => entry !== id);
    const send = (checklist: string[]) => () =>
      submit(c, p1.cookie, DBW, { ...B0(p1.version), checklist });
    await refused(w, p1, send(without('gender')), 422, 'checklist_not_ticked', {
      items: ['gender'],
    });
    await refused(w, p1, send(without('photo')), 422, 'checklist_not_ticked', { items: ['photo'] });
    await refused(w, p1, send([]), 422, 'checklist_not_ticked', { items: all });
    await refused(w, p1, send([...all, 'xyz']), 400, 'bad_request');
    const twice = await send([...all, 'gender'])();
    expect(twice.status, twice.text).toBe(200);
  });

  it('TC-R1-16-27 the declaration is not ticked', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const body = B0(p1.version);
    await refused(
      w,
      p1,
      () => submit(c, p1.cookie, DBW, { ...body, declaration: false }),
      422,
      'declaration_not_ticked',
    );
    const absent: Record<string, unknown> = { ...body };
    delete absent.declaration;
    await refused(w, p1, () => submit(c, p1.cookie, DBW, absent), 422, 'declaration_not_ticked');
    await refused(
      w,
      p1,
      () => submit(c, p1.cookie, DBW, { ...body, declaration: 'true' }),
      400,
      'bad_request',
    );
  });

  it('TC-R1-16-28 place: empty, length, Bengali, bad characters', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const send = (place: unknown) => () => {
      const body: Record<string, unknown> = { ...B0(p1.version), place };
      if (place === undefined) delete body.place;
      return submit(c, p1.cookie, DBW, body);
    };
    await refused(w, p1, send(''), 422, 'place_required');
    await refused(w, p1, send('   '), 422, 'place_required');
    await refused(w, p1, send(undefined), 422, 'place_required');
    await refused(w, p1, send('A'.repeat(51)), 422, 'place_too_long');
    await refused(w, p1, send('Kol\u0000kata'), 422, 'place_invalid');

    const nfd = ('ক'.repeat(47) + 'কো').normalize('NFD');
    // The account of the last case (the NFD text).
    let lastId = '';
    expect(Array.from(nfd)).toHaveLength(50);
    for (const [place, stored] of [
      ['A'.repeat(50), 'A'.repeat(50)],
      ['  কলকাতা  ', 'কলকাতা'],
      [nfd, nfd.normalize('NFC')],
    ] as const) {
      const made = await draftD4(w, c);
      const res = await submit(c, made.cookie, DBW, { ...B0(made.version), place });
      expect(res.status, res.text).toBe(200);
      expect((await applicationOf(w, DBW, made.id))?.place).toBe(stored);
      lastId = made.id;
    }
    const length = await withAdmin(w.pg, driveDb(DBW), async (client) => {
      const result = await client.query<{ n: number }>(
        'select char_length(place)::int as n from public.application where candidate_id = $1',
        [lastId],
      );
      return result.rows[0]?.n;
    });
    expect(length).toBe(49);
  });

  it('TC-R1-16-29 D5: the profile misses a required field', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const restore = await removeAddress(w, p1.id);
    await refused(
      w,
      p1,
      () => submit(c, p1.cookie, DBW, B0(p1.version)),
      409,
      'profile_incomplete',
      {
        missingSections: ['address'],
      },
    );
    await restore();
    const res = await submit(c, p1.cookie, DBW, B0(p1.version));
    expect(res.status, res.text).toBe(200);
  });

  it('TC-R1-16-30 window: last moment and first moment after', async () => {
    const { w, c } = await setup();
    const a = await draftD4(w, c);
    const b = await draftD4(w, c);
    setClock(w, LAST);
    const last = await submit(c, await relogin(w, c, a), DBW, B0(a.version));
    expect(last.status, last.text).toBe(200);
    expect((last.body as Row).submittedAt).toBe(LAST);
    setClock(w, AFTER);
    const cookie = await relogin(w, c, b);
    await refused(w, b, () => submit(c, cookie, DBW, B0(b.version)), 409, 'drive_not_open');
  });

  it('TC-R1-16-31 the order of the checks', async () => {
    const { w, c } = await setup();
    // An old version with the address removed: draft_changed.
    const a = await draftD4(w, c);
    const restoreA = await removeAddress(w, a.id);
    await refused(w, a, () => submit(c, a.cookie, DBW, B0(a.version - 1)), 409, 'draft_changed');
    await restoreA();
    // The address removed with education not saved: profile_incomplete.
    const b = await draftOf(w, c, { education: false });
    const restoreB = await removeAddress(w, b.id);
    await refused(w, b, () => submit(c, b.cookie, DBW, B0(b.version)), 409, 'profile_incomplete', {
      missingSections: ['address'],
    });
    // The same with an old digest: profile_incomplete comes first.
    await refused(
      w,
      b,
      () => submit(c, b.cookie, DBW, { ...B0(b.version), checklistDigest: NO_DIGEST }),
      409,
      'profile_incomplete',
      { missingSections: ['address'] },
    );
    await restoreB();
    // Education not saved with an old digest: profile_changed (before section_incomplete).
    const old = await draftOf(w, c, { education: false, signature: false });
    await refused(
      w,
      old,
      () => submit(c, old.cookie, DBW, { ...B0(old.version), checklistDigest: NO_DIGEST }),
      409,
      'profile_changed',
    );
    // An old version with an old digest: draft_changed.
    await refused(
      w,
      old,
      () => submit(c, old.cookie, DBW, { ...B0(old.version - 1), checklistDigest: NO_DIGEST }),
      409,
      'draft_changed',
    );
    // Education not saved with no signature: section_incomplete.
    const d = await draftOf(w, c, { education: false, signature: false });
    await refused(w, d, () => submit(c, d.cookie, DBW, B0(d.version)), 409, 'section_incomplete', {
      sections: ['education'],
    });
    // checklist [] with declaration false: checklist_not_ticked.
    const e = await draftD4(w, c);
    await refused(
      w,
      e,
      () => submit(c, e.cookie, DBW, { ...B0(e.version), checklist: [], declaration: false }),
      422,
      'checklist_not_ticked',
      { items: B0(1).checklist },
    );
    // declaration false with no place: declaration_not_ticked.
    await refused(
      w,
      e,
      () => submit(c, e.cookie, DBW, { version: e.version, checklist: B0(1).checklist }),
      422,
      'declaration_not_ticked',
    );
    // An unknown drive and an account with no draft.
    const unknown = await submit(c, e.cookie, 'xx_2099', B0(1));
    expect(unknown.status, unknown.text).toBe(404);
    expect(unknown.body).toStrictEqual({
      error: 'drive_not_found',
      requestId: unknown.headers['x-request-id'],
    });
    const none = await cand(w, c, P1);
    await refused(w, none, () => submit(c, none.cookie, DBW, B0(1)), 404, 'draft_not_found');
    // No signature with the v2 of TC-R1-16-23: upload_incomplete; v2 with checklist []:
    // not_eligible. The re-check of R1-54 moves both drafts to v2 (owner decision OQ3 (b)).
    const f = await draftOf(w, c, { signature: false });
    const g = await draftD4(w, c);
    await ageVersion2(w);
    await moveDraft(w, DBW, f.id, 2);
    await moveDraft(w, DBW, g.id, 2);
    await refused(w, f, () => submit(c, f.cookie, DBW, B0(f.version)), 409, 'upload_incomplete', {
      slots: ['signature'],
    });
    await refused(
      w,
      g,
      () => submit(c, g.cookie, DBW, { ...B0(g.version), checklist: [] }),
      409,
      'not_eligible',
      { rules: ['age'] },
    );
    // An old version with the clock after the window: drive_not_open.
    setClock(w, AFTER);
    const cookie = await relogin(w, c, g);
    await refused(w, g, () => submit(c, cookie, DBW, B0(g.version - 1)), 409, 'drive_not_open');
  });

  it('TC-R1-16-36 the profile changes after the preview was read: 409 profile_changed', async () => {
    const { w, c } = await setup();
    // (a) The name of the profile changes after the preview was read (another tab, the support
    // desk): the digest of the preview is old.
    const p1 = await draftD4(w, c);
    const seen = await digestOf(c, p1.cookie, DBW);
    await setAccountName(w, p1.id, 'ANANYA MONDAL DAS');
    await refused(
      w,
      p1,
      () => submit(c, p1.cookie, DBW, { ...B0(p1.version), checklistDigest: seen }),
      409,
      'profile_changed',
    );
    // The new GET shows the new name in the checklist; its digest is new; the version is the same.
    const again = await readDraft(c, p1.cookie, DBW);
    expect(again.status, again.text).toBe(200);
    const view = again.body as DraftView;
    expect(view.version).toBe(p1.version);
    expect(view.applicant.name).toBe('ANANYA MONDAL DAS');
    expect(view.checklist[0]).toStrictEqual({ id: 'name', kind: 'name', fieldId: null });
    const fresh = checklistDigestOf(view);
    expect(fresh).not.toBe(seen);
    const res = await submit(c, p1.cookie, DBW, { ...B0(p1.version), checklistDigest: fresh });
    expect(res.status, res.text).toBe(200);
    expect((await applicationOf(w, DBW, p1.id))?.name).toBe('ANANYA MONDAL DAS');

    // (b) The category of the profile changes through the profile API: profile_changed comes
    // before section_incomplete (the personal section then differs from the profile).
    const p2 = await draftD4(w, c);
    const old = await digestOf(c, p2.cookie, DBW);
    await changePersonal(w, p2.cookie, { category: 'OBC' });
    await refused(
      w,
      p2,
      () => submit(c, p2.cookie, DBW, { ...B0(p2.version), checklistDigest: old }),
      409,
      'profile_changed',
    );
    const read = (await readDraft(c, p2.cookie, DBW)).body as DraftView;
    expect(read.values.category).not.toBe('G');
    await refused(
      w,
      p2,
      () => submit(c, p2.cookie, DBW, B0(p2.version)),
      409,
      'section_incomplete',
      { sections: ['personal'] },
    );

    // (c) A value that no box shows (the father's name): the digest is the same; the snapshot
    // holds the new value (the server copy at the submit).
    const p3 = await draftD4(w, c);
    const shown = await digestOf(c, p3.cookie, DBW);
    await changePersonal(w, p3.cookie, { fatherName: 'SUBHAS MONDAL' });
    const done = await submit(c, p3.cookie, DBW, { ...B0(p3.version), checklistDigest: shown });
    expect(done.status, done.text).toBe(200);
    const snapshot = (await applicationOf(w, DBW, p3.id))?.profile_snapshot as { personal: Row };
    expect(snapshot.personal.fatherName).toBe('SUBHAS MONDAL');

    // (d) The body: no digest, a digest that is not 64 lower-case hex digits, profileVersion.
    const p4 = await draftD4(w, c);
    const body = B0(p4.version);
    for (const sent of [
      { ...body, checklistDigest: undefined },
      { ...body, checklistDigest: 'X' },
      { ...body, checklistDigest: (await digestOf(c, p4.cookie, DBW)).toUpperCase() },
      { ...body, profileVersion: 7 },
    ]) {
      await refused(w, p4, () => submit(c, p4.cookie, DBW, sent), 400, 'bad_request');
    }
  });

  it('TC-R1-16-39 all in 1 transaction; a failure leaves no part', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    await withAdmin(w.pg, driveDb(DBW), async (client) => {
      await client.query(
        "create function public.t_r1_16_fail() returns trigger language plpgsql as $$ begin raise exception 'test'; end $$",
      );
      await client.query(
        "create trigger t_r1_16_fail before insert on public.audit_event for each row when (new.action = 'application.submitted') execute function public.t_r1_16_fail()",
      );
    });
    try {
      await refused(
        w,
        p1,
        () => submit(c, p1.cookie, DBW, B0(p1.version)),
        500,
        'internal_error',
        {},
        { sequence: false },
      );
    } finally {
      await withAdmin(w.pg, driveDb(DBW), async (client) => {
        await client.query('drop trigger if exists t_r1_16_fail on public.audit_event');
        await client.query('drop function if exists public.t_r1_16_fail()');
      });
    }
    const res = await submit(c, p1.cookie, DBW, B0(p1.version));
    expect(res.status, res.text).toBe(200);
    const number = (res.body as { applicationNo: string }).applicationNo;
    expect(number).toMatch(/^WC24\d{6}$/);
    expect(Number(number.slice(2))).toBeGreaterThan(1);
  });

  it('TC-R1-16-44 no session; a bad Origin', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const body = B0(p1.version);
    expect((await submit(c, undefined, DBW, body)).status).toBe(401);
    expect((await submit(c, p1.cookie, DBW, body, { origin: 'https://evil.example' })).status).toBe(
      403,
    );
    expect((await submit(c, p1.cookie, DBW, body, { origin: null })).status).toBe(403);
    expect(await countsOf(w, DBW, p1.id)).toMatchObject({ application: 0 });
    const events = (await driveEvents(w, DBW, 'application.submitted')).length;
    expect(events).toBe(0);
    for (const method of ['get', 'put', 'patch', 'delete'] as const) {
      const res = await call(c, method, SUBMIT(DBW), { cookie: p1.cookie, body: {} });
      expect(res.status, method).toBe(404);
    }
  });
});
