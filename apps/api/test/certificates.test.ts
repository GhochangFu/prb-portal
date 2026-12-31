// R1-153 part 1: the details of the certificates through the routes of the draft, the submit and
// the read of the application.
import type { DraftView } from '@prb/application';
import { driveDb, withAdmin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ApiApp } from './account-world.js';
import { CERT, DOCUMENT, certDraft, certDrive, detailsOf } from './certificates-world.js';
import { P8 } from './draft-world.js';
import { ev } from './edit-world.js';
import { link } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import {
  P1,
  P7,
  T1,
  applicationOf,
  cand,
  readDraft,
  saveSection,
  setClock,
  start,
  submit,
  up,
  useSubmitWorld,
} from './submit-world.js';

const world = useSubmitWorld();

async function setup(): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  setClock(w, T1);
  await certDrive(w);
  return { w, c: await w.c() };
}

async function send(
  c: ApiApp,
  made: { cookie: string; version: number },
): Promise<request.Response> {
  const view = await readDraft(c, made.cookie, CERT);
  const { checklist } = view.body as DraftView;
  return submit(c, made.cookie, CERT, {
    version: made.version,
    checklist: checklist.map((item) => item.id),
    declaration: true,
    place: 'Kolkata',
  });
}

const stateOf = (res: request.Response) =>
  (res.body as DraftView).sections.find((section) => section.id === 'certificates')?.state;

describe('R1-153 the details of the certificates', () => {
  it('TC-R1-153-16 the details save in steps, and the renewed certificate opens with the date', async () => {
    const { w, c } = await setup();
    const { cookie } = await cand(w, c, P7);
    expect((await start(c, cookie, CERT)).status).toBe(201);
    const early = await saveSection(c, cookie, CERT, 'certificates', 1, { obc_no: 'TESTNO/1' });
    expect(early.status, early.text).toBe(200);
    expect(stateOf(early)).toBe('incomplete');
    const closed = await link(c, cookie, CERT, 'document.obc_renewed_certificate', DOCUMENT);
    expect(closed.status).toBe(409);
    expect(closed.body).toMatchObject({ error: 'document_not_needed' });
    const old = await saveSection(
      c,
      cookie,
      CERT,
      'certificates',
      2,
      detailsOf('obc', '2023-12-31'),
    );
    expect(old.status, old.text).toBe(200);
    const slots = (old.body as DraftView).files.map((file) => file.slot);
    expect(slots).toContain('document.obc_renewed_certificate');
    const renewed = await up(c, cookie, CERT, 'document.obc_renewed_certificate', DOCUMENT);
    expect(renewed.status, renewed.text).toBe(200);
    const all = await saveSection(c, cookie, CERT, 'certificates', 4, {
      ...detailsOf('obc', '2023-12-31'),
      ...detailsOf('obc_renewed', '2024-01-01'),
    });
    expect(all.status, all.text).toBe(200);
    expect(stateOf(all)).toBe('complete');
  });

  it('TC-R1-153-17 the date of tomorrow in India is refused until midnight', async () => {
    const { w, c } = await setup();
    const made = await cand(w, c, P8);
    expect((await start(c, made.cookie, CERT)).status).toBe(201);
    const details = detailsOf('ews', '2024-03-11');
    setClock(w, '2024-03-10T18:29:59.000Z');
    let cookie = await w.login(c, made.mobile, made.password);
    const before = await saveSection(c, cookie, CERT, 'certificates', 1, details);
    expect(before.status).toBe(422);
    expect(before.body).toMatchObject({
      error: 'draft_invalid',
      fields: [{ fieldId: 'ews_date', code: 'future_date', params: { day: '2024-03-10' } }],
    });
    setClock(w, '2024-03-10T18:30:00.000Z');
    cookie = await w.login(c, made.mobile, made.password);
    const after = await saveSection(c, cookie, CERT, 'certificates', 1, details);
    expect(after.status, after.text).toBe(200);
    expect((after.body as DraftView).latestDay).toBe('2024-03-11');
  });

  it('TC-R1-153-18 the submit refuses a missing detail, an old EWS date and a missing renewed file', async () => {
    const { w, c } = await setup();
    const missing = await certDraft(w, c, P8, { ews_no: 'TESTNO/1' }, [
      'madhyamik',
      'ews_certificate',
    ]);
    const first = await send(c, missing);
    expect(first.status).toBe(409);
    expect(first.body).toMatchObject({ error: 'section_incomplete', sections: ['certificates'] });

    const ews = await certDraft(w, c, P8, detailsOf('ews', '2024-01-31'), [
      'madhyamik',
      'ews_certificate',
    ]);
    const second = await send(c, ews);
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ error: 'not_eligible', rules: ['ews_date'] });

    const obc = await certDraft(
      w,
      c,
      P7,
      { ...detailsOf('obc', '2023-12-31'), ...detailsOf('obc_renewed', '2024-01-01') },
      ['madhyamik', 'obc_certificate'],
    );
    const third = await send(c, obc);
    expect(third.status).toBe(409);
    expect(third.body).toMatchObject({
      error: 'upload_incomplete',
      slots: ['document.obc_renewed_certificate'],
    });
    for (const made of [missing, ews, obc]) {
      expect(await applicationOf(w, CERT, made.id)).toBeUndefined();
      expect((await readDraft(c, made.cookie, CERT)).body).toMatchObject({ state: 'draft' });
    }
  });

  it('TC-R1-153-18 a candidate with no certificate submits with no save of the details', async () => {
    const { w, c } = await setup();
    const made = await certDraft(w, c, P1, null, ['madhyamik']);
    const res = await send(c, made);
    expect(res.status, res.text).toBe(200);
  });

  it('TC-R1-153-19 the application keeps its details and its result 1 year later; no log line has one', async () => {
    const { w, c } = await setup();
    const details = detailsOf('ews', '2024-03-10');
    const made = await certDraft(w, c, P8, details, ['madhyamik', 'ews_certificate']);
    const res = await send(c, made);
    expect(res.status, res.text).toBe(200);
    const row = await applicationOf(w, CERT, made.id);
    expect(row?.extra_fields).toMatchObject(details);
    setClock(w, '2025-03-10T06:30:00.000Z');
    const cookie = await w.login(c, made.mobile, made.password);
    const later = (await readDraft(c, cookie, CERT)).body as DraftView;
    expect(later.values).toMatchObject(details);
    expect(later.eligibility.overall).toBe('eligible');
    expect(stateOf({ body: later } as request.Response)).toBe('complete');
    const audited = await withAdmin(w.pg, driveDb(CERT), async (client) => {
      const result = await client.query<{ n: number }>(
        "select count(*)::int as n from public.audit_event where new_value::text like '%TESTNO/ews/77%'",
      );
      return result.rows[0]?.n ?? 0;
    });
    expect(audited).toBeGreaterThan(0);
    for (const value of Object.values(details).filter((text) => text.startsWith('Test'))) {
      expect(c.logs.text).not.toContain(value);
    }
    expect(c.logs.text).not.toContain('TESTNO');
  });

  it('TC-R1-153-28 the edit view has the texts of the rules that do not apply now', async () => {
    const { w, c } = await setup();
    const made = await certDraft(w, c, P7, detailsOf('obc', '2024-03-10'), [
      'madhyamik',
      'obc_certificate',
    ]);
    const res = await send(c, made);
    expect(res.status, res.text).toBe(200);
    const view = await ev(c, made.cookie, CERT);
    expect(view.status, view.text).toBe(200);
    const { ruleTexts } = view.body as { ruleTexts: { ruleId: string; text: { en: string } }[] };
    const text = ruleTexts.find((item) => item.ruleId === 'obc_renewed_date')?.text.en;
    expect(text).toContain('Issue date of the Renewed OBC certificate is on or after');
  });
});
