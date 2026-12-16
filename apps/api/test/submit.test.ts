// The final submit (R1-16): the server checks the draft again, copies the profile snapshot, gives
// the application number of the sequence of the drive, and writes the application row, the mark
// of the draft, the outbox row and the audit rows in 1 transaction.
import { DECLARATION_TEXTS, type DeclarationTexts } from '@prb/application';
import { checkAuditChain } from '@prb/audit';
import { runSummaryCopy } from '@prb/summary';
import { MIGRATOR, driveDb, withAdmin, withLogin } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { IPA, UA, type ApiApp, type Row } from './account-world.js';
import { DECL, setTextVersions } from './declaration-world.js';
import type { ProfileWorld } from './profile-world.js';
import {
  B0,
  P1,
  T1,
  applicationOf,
  countsOf,
  draftD4,
  draftD4s,
  draftRow,
  driveChanges,
  driveEvents,
  driveRows,
  moveDraft,
  readDraft,
  seedVersion,
  setAccountName,
  setClock,
  submit,
  useSubmitWorld,
} from './submit-world.js';

const world = useSubmitWorld();

const DBW = 'wbp_cons_2024';
const DBS = 'wbp_si_2024';

// The current texts of the upload declarations with the signature text at version 2 (TC-R1-16-65).
const SIGNATURE_V2: DeclarationTexts = {
  ...DECLARATION_TEXTS,
  signature: { ...DECLARATION_TEXTS.signature, textVersion: 2 },
};

async function setup(): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  setClock(w, T1);
  return { w, c: await w.c() };
}

function bodyOf(res: request.Response): Record<string, unknown> {
  return res.body as Record<string, unknown>;
}

function expectOk(res: request.Response): Record<string, unknown> {
  expect(res.status, res.text).toBe(200);
  return bodyOf(res);
}

describe('the final submit', () => {
  it('TC-R1-16-20 normal submit', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const body = expectOk(await submit(c, p1.cookie, DBW, B0(p1.version)));
    expect(body.state).toBe('submitted');
    expect(body.applicationNo).toBe('WC24000001');
    expect(body.submittedAt).toBe('2024-03-10T06:30:00.000Z');
    expect(body.place).toBe('Kolkata');

    const rows = await driveRows(w, DBW, 'application');
    expect(rows).toHaveLength(1);
    const row = await applicationOf(w, DBW, p1.id);
    expect(row).toMatchObject({
      application_no: 'WC24000001',
      candidate_id: p1.id,
      state: 'submitted',
      name: 'ANANYA MONDAL',
      dob: '1995-06-15',
      gender: 'M',
      caste: 'G',
      domicile_state: '36',
      is_home_guard: true,
      is_ex_serviceman: false,
      payment_state: 'pending',
      place: 'Kolkata',
      // Design §6.3: the typed columns. wbp_cons_2024 has no post field and no sports claim
      // field; the profile of P1 has Madhyamik and Higher Secondary.
      post: null,
      post_preferences: null,
      education_level: 'higher_secondary',
      is_sports: false,
    });
    expect((row?.extra_fields as Row).service_years).toBe(3);
    const draft = await draftRow(w, DBW, p1.id);
    expect((draft?.submitted_at as Date).toISOString()).toBe(T1);
    expect(draft?.application_id).toBe(row?.id);
  });

  it('TC-R1-16-21 profile snapshot from the server copy', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    for (const extra of [
      { name: 'X' },
      { name: 'X', values: { service_years: 9 } },
      { name: 'X', values: { service_years: 9 }, applicationNo: 'WC999999' },
    ]) {
      const res = await submit(c, p1.cookie, DBW, { ...B0(p1.version), ...extra });
      expect(res.status, res.text).toBe(400);
      expect(res.body).toStrictEqual({
        error: 'bad_request',
        requestId: res.headers['x-request-id'],
      });
      expect(await driveRows(w, DBW, 'application')).toHaveLength(0);
    }
    expectOk(await submit(c, p1.cookie, DBW, B0(p1.version)));
    const row = await applicationOf(w, DBW, p1.id);
    const snapshot = row?.profile_snapshot as {
      profileVersion: number;
      personal: Row;
      address: { permanent: Row };
    } & Row;
    const profile = (await w.getProfile(p1.cookie)).body as { version: number };
    expect(snapshot.personal.name).toBe('ANANYA MONDAL');
    expect(snapshot.personal.fatherName).toBe('SUBRATA MONDAL');
    expect(snapshot.address.permanent.line).toBe('12/3 Station Road, Ushagram');
    expect(snapshot.profileVersion).toBe(profile.version);
    expect(Object.keys(snapshot)).not.toContain('aadhaar');
    expect(JSON.stringify(snapshot)).not.toContain('aadhaar');
    expect((row?.extra_fields as Row).service_years).toBe(3);
    expect(row?.application_no).toBe('WC24000001');

    await setAccountName(w, p1.id, 'ANANYA MONDAL DAS');
    expect((await applicationOf(w, DBW, p1.id))?.name).toBe('ANANYA MONDAL');
    const read = expectOk(await readDraft(c, p1.cookie, DBW));
    expect((read.applicant as Row).name).toBe('ANANYA MONDAL');
  });

  it('TC-R1-16-22 the configuration version of the draft checks it', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const p3 = await draftD4(w, c, P1, 'RAHUL DAS');
    const p4 = await draftD4(w, c, P1, 'MITA ROY');
    // An account with no v2 first.
    expectOk(await submit(c, p3.cookie, DBW, B0(p3.version)));
    await seedVersion(w, {
      code: DBW,
      version: 2,
      edit: (config) => {
        const rules = config.rules as { form: { fields: { id: string; help?: unknown }[] } };
        const field = rules.form.fields.find((entry) => entry.id === 'class_x_year');
        if (field === undefined) throw new Error('no field');
        field.help = { en: 'The year of the Class X examination.', bn: 'দশম শ্রেণির পরীক্ষার বছর।' };
      },
    });
    // Owner decision OQ3 (b): a published v2 does not change a draft of v1 before the corrigendum
    // re-check (design §8.4). The draft of v1 is checked and stored with v1.
    expectOk(await submit(c, p1.cookie, DBW, B0(p1.version)));
    expect(await applicationOf(w, DBW, p1.id)).toMatchObject({
      config_version: 1,
      rules_version: 'wbp_cons_2024.v1',
    });
    expect(await applicationOf(w, DBW, p3.id)).toMatchObject({
      config_version: 1,
      rules_version: 'wbp_cons_2024.v1',
    });
    // A draft that the re-check moved to v2 is checked and stored with v2.
    await moveDraft(w, DBW, p4.id, 2);
    expectOk(await submit(c, p4.cookie, DBW, B0(p4.version)));
    expect(await applicationOf(w, DBW, p4.id)).toMatchObject({
      config_version: 2,
      rules_version: 'wbp_cons_2024.v2',
    });
  });

  it('TC-R1-16-35 1 sequence for each drive; numbers are unique', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const p3 = await draftD4(w, c, P1, 'RAHUL DAS');
    const p1s = await draftD4s(w, c);
    expect(expectOk(await submit(c, p1.cookie, DBW, B0(p1.version))).applicationNo).toBe(
      'WC24000001',
    );
    expect(expectOk(await submit(c, p3.cookie, DBW, B0(p3.version))).applicationNo).toBe(
      'WC24000002',
    );
    expect(
      expectOk(
        await submit(c, p1s.cookie, DBS, {
          ...B0(p1s.version),
          // wbp_si_2024 has the field post_option: the box post.
          checklist: [...(B0(p1s.version).checklist as string[]), 'post'],
        }),
      ).applicationNo,
    ).toBe('WS24000001');
    // The post and the post preferences of wbp_si_2024 (1 preference); 1 source for each value.
    const si = await applicationOf(w, DBS, p1s.id);
    expect(si).toMatchObject({
      post: 'UB',
      post_preferences: ['UB'],
      education_level: 'higher_secondary',
      is_sports: false,
    });
    expect(si?.extra_fields as Row).not.toHaveProperty('post_option');
    expect((si?.extra_fields as Row).paper_language).toBe('BN');
    const read = expectOk(await readDraft(c, p1s.cookie, DBS));
    expect(read.values as Row).toMatchObject({ post_option: 'UB', paper_language: 'BN' });
    const failure = await withLogin(w.pg, MIGRATOR, driveDb(DBW), (client) =>
      client
        .query("insert into application (application_no, name) values ('WC24000001', 'X')")
        .then(
          () => undefined,
          (error: unknown) => error as { code?: string; constraint?: string },
        ),
    );
    expect(failure).toMatchObject({ code: '23505', constraint: 'application_application_no_key' });
  });

  it('TC-R1-16-37 audit rows of the submit', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const before = await driveEvents(w, DBW);
    expectOk(await submit(c, p1.cookie, DBW, B0(p1.version)));
    const events = (await driveEvents(w, DBW)).slice(before.length);
    expect(events).toHaveLength(1);
    const row = await applicationOf(w, DBW, p1.id);
    const [event] = events;
    expect(event).toMatchObject({
      action: 'application.submitted',
      object_type: 'application',
      object_id: row?.id,
      actor_id: p1.id,
      actor_role: 'candidate',
      ip: IPA,
      device: UA,
    });
    expect(event?.new_value).toMatchObject({
      applicationNo: 'WC24000001',
      configVersion: 1,
      rulesVersion: 'wbp_cons_2024.v1',
    });
    const inserts = await driveChanges(w, DBW, 'application');
    expect(inserts.map((change) => change.operation)).toEqual(['INSERT']);
    const drafts = (await driveChanges(w, DBW, 'application_draft')).filter(
      (change) => change.txid === inserts[0]?.txid,
    );
    expect(drafts.map((change) => change.operation)).toEqual(['UPDATE']);
    await w.pg.link(driveDb(DBW));
    for (const table of ['audit_event', 'audit_change'] as const) {
      const result = await checkAuditChain({ url: w.pg.appUrl, database: driveDb(DBW), table });
      expect(result, table).toMatchObject({ status: 'ok' });
    }
  });

  it('TC-R1-16-38 outbox row and the candidate summary', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    expectOk(await submit(c, p1.cookie, DBW, B0(p1.version)));
    // R1-23 (drive 0014, L17): the start and the submit of the draft write 2 rows of the draft key
    // (the negative draft id); the application has 1 row.
    const all = await driveRows(w, DBW, 'summary_outbox');
    expect(all).toHaveLength(3);
    expect(
      all
        .filter((row) => Number(row.application_id) < 0)
        .map((row) => [(row.payload as Row).candidate_id, (row.payload as Row).deleted]),
    ).toEqual([
      [p1.id, false],
      [null, true],
    ]);
    const outbox = all.filter((row) => Number(row.application_id) > 0);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]?.payload).toMatchObject({
      application_no: 'WC24000001',
      application_state: 'submitted',
      payment_state: 'pending',
      candidate_id: p1.id,
      version: 1,
      deleted: false,
    });
    expect(outbox[0]?.processed_at).toBeNull();
    const logger = { info: () => undefined, error: () => undefined };
    await runSummaryCopy({ centralDatabaseUrl: w.pg.appUrl, logger });
    const summary = await w.central(
      async (client) =>
        (
          await client.query<Row>(
            'select * from candidate_summary where candidate_id = $1 and drive_code = $2',
            [p1.id, DBW],
          )
        ).rows,
    );
    expect(summary).toHaveLength(1);
    expect(summary[0]).toMatchObject({
      application_no: 'WC24000001',
      application_state: 'submitted',
    });
    for (const row of await driveRows(w, DBW, 'summary_outbox')) {
      expect(row.processed_at).not.toBeNull();
    }
  });

  it('TC-R1-16-47 the submit copies the 2 stored upload declarations of R1-60', async () => {
    const { w, c } = await setup();
    const a = await draftD4(w, c);
    const stored = (await draftRow(w, DBW, a.id))?.declarations as Row;
    expect(Object.keys(stored).sort()).toEqual(['photo', 'signature']);
    expect(stored.photo).toEqual({
      textKey: 'upload.declaration.photo',
      textVersion: 1,
      lang: 'en',
      tickedAt: T1,
    });
    expect(stored.signature).toEqual({
      textKey: 'upload.declaration.signature',
      textVersion: 1,
      lang: 'en',
      tickedAt: T1,
    });
    expectOk(await submit(c, a.cookie, DBW, B0(a.version)));
    expect((await applicationOf(w, DBW, a.id))?.declarations).toEqual(stored);
    const [event] = await driveEvents(w, DBW, 'application.submitted');
    expect((event?.new_value as Row).declarations).toEqual(stored);
    // The read of the submitted application shows the copied declarations.
    expect(expectOk(await readDraft(c, a.cookie, DBW)).declarations).toEqual(stored);

    // The 2 upload checks of the checklist of the preview are still required.
    const b = await draftD4(w, c);
    const noPhoto = await submit(c, b.cookie, DBW, {
      ...B0(b.version),
      checklist: ['name', 'birth_date', 'gender', 'category', 'domicile_state', 'signature'],
    });
    expect(noPhoto.status, noPhoto.text).toBe(422);
    expect(noPhoto.body).toStrictEqual({
      error: 'checklist_not_ticked',
      items: ['photo'],
      requestId: noPhoto.headers['x-request-id'],
    });
  });

  it('TC-R1-16-65 a missing upload declaration or an old text refuses the submit', async () => {
    const { w, c } = await setup();
    const refusedWith = async (
      p: { id: string; cookie: string; version: number },
      declarations: string[],
    ): Promise<void> => {
      const before = await countsOf(w, DBW, p.id);
      const res = await submit(c, p.cookie, DBW, B0(p.version));
      expect(res.status, res.text).toBe(422);
      expect(res.body).toStrictEqual({
        error: 'upload_declarations_missing',
        declarations,
        requestId: res.headers['x-request-id'],
      });
      // No write: no application row, no outbox row, no audit row, the same draft.
      expect(await countsOf(w, DBW, p.id)).toEqual(before);
      expect((await draftRow(w, DBW, p.id))?.submitted_at).toBeNull();
    };
    // (a) The photo declaration is missing.
    const a = await draftD4(w, c, P1, undefined, ['signature']);
    await refusedWith(a, ['photo']);
    // (b) No declaration.
    const b = await draftD4(w, c, P1, 'RAHUL DAS', []);
    await refusedWith(b, ['photo', 'signature']);
    // (c) The signature text has a new version: the stored tick (version 1) is old.
    const d = await draftD4(w, c, P1, 'MITA ROY');
    setTextVersions(c, SIGNATURE_V2);
    try {
      await refusedWith(d, ['signature']);
      // A new tick of the current text: the submit goes on.
      const ticked = await DECL(c, d.cookie, DBW, 'signature', {
        version: d.version,
        textVersion: 2,
        lang: 'bn',
        ticked: true,
      });
      expect(ticked.status, ticked.text).toBe(200);
      const version = (ticked.body as { version: number }).version;
      expectOk(await submit(c, d.cookie, DBW, B0(version)));
      expect(((await applicationOf(w, DBW, d.id))?.declarations as Row).signature).toMatchObject({
        textVersion: 2,
        lang: 'bn',
      });
    } finally {
      setTextVersions(c, DECLARATION_TEXTS);
    }
    // The refusals wrote no application and no audit event application.submitted.
    expect(await applicationOf(w, DBW, a.id)).toBeUndefined();
    expect(await driveEvents(w, DBW, 'application.submitted')).toHaveLength(1);
  });

  it('TC-R1-16-63 SQL text in the place is only text', async () => {
    const { w, c } = await setup();
    const p1 = await draftD4(w, c);
    const place = "x'); drop table application; --";
    expectOk(await submit(c, p1.cookie, DBW, { ...B0(p1.version), place }));
    const exists = await withAdmin(w.pg, driveDb(DBW), async (client) => {
      const result = await client.query<{ name: string | null }>(
        "select to_regclass('public.application')::text as name",
      );
      return result.rows[0]?.name;
    });
    expect(exists).not.toBeNull();
    expect((await applicationOf(w, DBW, p1.id))?.place).toBe(place);
    const [event] = await driveEvents(w, DBW, 'application.submitted');
    expect((event?.new_value as Row).place).toBe(place);
  });
});
