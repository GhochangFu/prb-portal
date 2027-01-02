// R1-172: the offers of the documents of an earlier application, the view link and the copy.
import type { DraftView } from '@prb/application';
import { ENCRYPTED_PDF, F1, J, PDF, sha } from '@prb/files/test-support';
import { driveDb } from '@prb/test-world';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { ApiApp } from './account-world.js';
import { DOCUMENT, certDraft, detailsOf } from './certificates-world.js';
import { DECL } from './declaration-world.js';
import { P1, P7, P8 } from './draft-world.js';
import {
  FROM,
  FROM_2,
  MADHYAMIK,
  OFF,
  P_SC,
  SC,
  TO,
  applicant,
  copyEarlier,
  copySummary,
  earlierLink,
  earlierWorld,
  offers,
  offersOf,
  setState,
  submitted,
  whileLocked,
} from './earlier-documents-world.js';
import { E_MID } from './edit-world.js';
import { editUpload } from './edit-files-world.js';
import { fileRows, link, objectList, rootPut, stopStore, wrapStore } from './files-world.js';
import {
  SIGNATURE,
  applicationOf,
  cand,
  changePersonal,
  driveChanges,
  driveEvents,
  driveRows,
  readDraft,
  saveSection,
  setClock,
  start,
  up,
  useSubmitWorld,
} from './submit-world.js';

const world = useSubmitWorld();

const SC_DETAILS = detailsOf('sc', '2020-01-02');
const SC_DOCUMENTS = ['madhyamik', 'sc_certificate'];
const slotsOf = (list: readonly { slot: string }[]) => list.map(({ slot }) => slot);
const versionOf = (body: unknown) => (body as { version: number }).version;

/** An SC applicant of FROM with an empty draft in TO. */
async function scCase(codes?: readonly string[]) {
  const w = world();
  const c = await earlierWorld(w, codes);
  const made = await applicant(w, c, P_SC, SC_DETAILS, SC_DOCUMENTS);
  expect((await start(c, made.cookie, TO)).status).toBe(201);
  return { w, c, made, body: { version: 1, applicationNo: made.applicationNo } };
}

/** The rest of the draft in TO, with each offer of the application number, or with new files. */
async function finish(c: ApiApp, cookie: string, applicationNo?: string): Promise<number> {
  const draft = await readDraft(c, cookie, TO);
  let version = versionOf(draft.body);
  const keep = (res: request.Response): void => {
    expect(res.status, res.text).toBe(200);
    version = versionOf(res.body);
  };
  keep(await saveSection(c, cookie, TO, 'personal', version, { driving_licence: false }));
  if (applicationNo === undefined) {
    keep(await saveSection(c, cookie, TO, 'certificates', version, SC_DETAILS));
    for (const slot of [MADHYAMIK, SC]) keep(await up(c, cookie, TO, slot, DOCUMENT));
  } else {
    for (const slot of [MADHYAMIK, SC]) {
      keep(await copyEarlier(c, cookie, slot, { version, applicationNo }));
    }
  }
  keep(await up(c, cookie, TO, 'photo', F1));
  keep(await up(c, cookie, TO, 'signature', SIGNATURE));
  for (const id of ['photo', 'signature'] as const) {
    keep(await DECL(c, cookie, TO, id, { version, textVersion: 1, lang: 'en', ticked: true }));
  }
  return version;
}

describe('R1-172 the offers', () => {
  it('TC-R1-172-11 the documents and the details of the earlier application', async () => {
    const { c, made } = await scCase();
    const file = { applicationNo: made.applicationNo, contentType: 'image/jpeg' };
    expect(await offersOf(c, made.cookie)).toEqual([
      { slot: MADHYAMIK, ...file, sizeBytes: DOCUMENT.length, details: {} },
      { slot: SC, ...file, sizeBytes: DOCUMENT.length, details: SC_DETAILS },
    ]);
    // A slot with a file has no offer.
    expect((await up(c, made.cookie, TO, MADHYAMIK, DOCUMENT)).status).toBe(200);
    expect(slotsOf(await offersOf(c, made.cookie))).toEqual([SC]);
  });

  it('TC-R1-172-10 the switch is off: an empty list and 404, with no read of another drive', async () => {
    const { w, c, made } = await scCase([FROM, TO, OFF]);
    expect((await start(c, made.cookie, OFF)).status).toBe(201);
    await whileLocked(w, FROM, async () => {
      expect(await offersOf(c, made.cookie, OFF)).toEqual([]);
      const view = await earlierLink(c, made.cookie, SC, OFF);
      const used = await copyEarlier(
        c,
        made.cookie,
        SC,
        { version: 1, applicationNo: made.applicationNo },
        { code: OFF },
      );
      for (const res of [view, used]) {
        expect(res.status, res.text).toBe(404);
        expect(res.body).toMatchObject({ error: 'earlier_document_not_found' });
      }
    });
    // A read of the locked drive would fail with this line.
    expect(c.logs.lines.join('\n')).not.toContain('earlier_drive_skipped');
    expect(await fileRows(OFF, made.id)).toEqual([]);
  });

  it('TC-R1-172-13 another account has no offer, no view and no copy', async () => {
    const { w, c, made, body } = await scCase();
    const other = await cand(w, c, P_SC);
    expect((await start(c, other.cookie, TO)).status).toBe(201);
    expect(await offersOf(c, other.cookie)).toEqual([]);
    const view = await earlierLink(c, other.cookie, SC);
    const used = await copyEarlier(c, other.cookie, SC, body);
    for (const res of [view, used]) {
      expect(res.status, res.text).toBe(404);
      expect(res.body).toMatchObject({ error: 'earlier_document_not_found' });
    }
    expect(await fileRows(TO, other.id)).toEqual([]);
    expect(await fileRows(FROM, made.id)).toHaveLength(4);
  });

  it('TC-R1-172-18 no session: 401; another Origin: 403', async () => {
    const { c, made, body } = await scCase();
    expect((await offers(c, undefined)).status).toBe(401);
    expect((await earlierLink(c, undefined, SC)).status).toBe(401);
    expect((await copyEarlier(c, undefined, SC, body)).status).toBe(401);
    const foreign = { origin: 'https://other.example.test' };
    expect((await copyEarlier(c, made.cookie, SC, body, foreign)).status).toBe(403);
  });

  it('TC-R1-172-14 a cancelled application, also before the copy of the summary, and a draft', async () => {
    const { w, c, made } = await scCase([FROM, FROM_2, TO]);
    expect(await offersOf(c, made.cookie)).toHaveLength(2);
    await setState(w, FROM, made.id, 'cancelled');
    expect(await offersOf(c, made.cookie)).toEqual([]);
    await certDraft(w, c, P_SC, SC_DETAILS, SC_DOCUMENTS, { code: FROM_2, made });
    // The summary names the draft, so the API reads its drive.
    await copySummary(w);
    expect(await offersOf(c, made.cookie)).toEqual([]);
  });

  it('TC-R1-172-49 the summary still has the draft of the newest application: its document counts', async () => {
    const { w, c, made } = await scCase([FROM, FROM_2, TO]);
    setClock(w, '2024-03-11T06:30:00.000Z');
    const again = { ...made, cookie: await w.login(c, made.mobile, made.password) };
    const details = detailsOf('sc', '2021-03-04');
    const filled = await certDraft(w, c, P_SC, details, SC_DOCUMENTS, {
      code: FROM_2,
      made: again,
    });
    await copySummary(w);
    await submitted(w, c, filled, FROM_2, false);
    expect((await offersOf(c, again.cookie))[1]?.details).toEqual(details);
  });

  it('TC-R1-172-50 the configuration of an earlier drive is not readable: no offer and 503', async () => {
    const { w, c, made, body } = await scCase([FROM, FROM_2, TO]);
    await applicant(w, c, P_SC, SC_DETAILS, SC_DOCUMENTS, { code: FROM_2, made });
    await w.pg.guardOff('prb_central', async (client) => {
      await client.query(
        "update public.drive_config_version set content = '{}', content_hash = encode(sha256('{}'), 'hex') where drive_code = $1",
        [FROM_2],
      );
    });
    expect(await offersOf(c, made.cookie)).toEqual([]);
    expect((await copyEarlier(c, made.cookie, SC, body)).status).toBe(503);
  });

  it('TC-R1-172-41 a held application is a source', async () => {
    const { w, c, made } = await scCase();
    await setState(w, FROM, made.id, 'held');
    expect(await offersOf(c, made.cookie)).toHaveLength(2);
  });

  it('TC-R1-172-15 a file of the edit window that no save uses', async () => {
    const w = world();
    const late = (config: Record<string, unknown>): void => {
      config.closesAt = '2024-05-05T23:59:59+05:30';
      delete config.editWindow;
    };
    const first = await earlierWorld(w, [FROM, TO], { [TO]: late });
    const made = await applicant(w, first, P1, null, ['madhyamik']);
    setClock(w, E_MID);
    const c = await w.c();
    const cookie = await w.login(c, made.mobile, made.password);
    const slot = 'document.obc_certificate';
    const changes = { category: 'O', ...detailsOf('obc', '2024-02-02') };
    const added = await editUpload(c, cookie, FROM, PDF(122_880), { slot, changes });
    expect(added.status, added.text).toBe(200);
    expect(
      (await fileRows(FROM, made.id)).map(({ slot: at, state }) => [at, state]),
    ).toContainEqual([slot, 'checked']);
    await changePersonal(w, cookie, { category: 'OBC' });
    const draft = await start(c, cookie, TO);
    expect(draft.status, draft.text).toBe(201);
    expect((draft.body as DraftView).files.map((file) => file.slot)).toContain(slot);
    expect(slotsOf(await offersOf(c, cookie))).toEqual([MADHYAMIK]);
  });

  it('TC-R1-172-16 the newest submit counts for each document', async () => {
    const { w, c, made } = await scCase([FROM, FROM_2, TO]);
    setClock(w, '2024-03-11T06:30:00.000Z');
    const cookie = await w.login(c, made.mobile, made.password);
    // The second application has other details.
    const details = detailsOf('sc', '2021-03-04');
    const again = { ...made, cookie };
    const { applicationNo } = await applicant(w, c, P_SC, details, SC_DOCUMENTS, {
      code: FROM_2,
      made: again,
    });
    const list = await offersOf(c, cookie);
    expect(list.map((offer) => offer.applicationNo)).toEqual([applicationNo, applicationNo]);
    expect(list[1]?.details).toEqual(details);
    // TC-R1-172-25: the page showed the first application.
    const used = await copyEarlier(c, cookie, SC, {
      version: 1,
      applicationNo: made.applicationNo,
    });
    expect(used.status, used.text).toBe(409);
    expect(used.body).toMatchObject({ error: 'earlier_document_changed' });
    // The newest one is cancelled: the first one counts.
    await setState(w, FROM_2, made.id, 'cancelled');
    expect((await offersOf(c, cookie))[1]?.details).toEqual(SC_DETAILS);
  });

  it('TC-R1-172-17 an earlier drive does not answer: no offer, and a copy gives 503', async () => {
    const { w, c, made, body } = await scCase([FROM, FROM_2, TO]);
    await applicant(w, c, P_SC, SC_DETAILS, SC_DOCUMENTS, { code: FROM_2, made });
    await whileLocked(w, FROM_2, async () => {
      const from = performance.now();
      expect(await offersOf(c, made.cookie)).toEqual([]);
      expect(performance.now() - from).toBeLessThan(3000);
      const used = await copyEarlier(c, made.cookie, SC, body);
      expect(used.status, used.text).toBe(503);
      expect(used.body).toMatchObject({ error: 'drive_unavailable' });
      expect(used.headers['retry-after']).toBe('30');
      expect((await readDraft(c, made.cookie, TO)).status).toBe(200);
    });
    const lines = c.logs.lines.filter((line) => line.includes('earlier_drive_skipped'));
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({ accountId: made.id, driveCode: FROM_2 });
    expect(await offersOf(c, made.cookie)).toHaveLength(2);
  });

  it('TC-R1-172-18 the window is closed, or the draft is submitted: an empty list', async () => {
    const { w, c, made, body } = await scCase();
    setClock(w, '2024-04-05T18:30:00.000Z');
    const cookie = await w.login(c, made.mobile, made.password);
    expect(await offersOf(c, cookie)).toEqual([]);
    // TC-R1-172-44: the window closes between the offer and the press.
    const used = await copyEarlier(c, cookie, SC, body);
    expect(used.status).toBe(409);
    expect(used.body).toMatchObject({ error: 'drive_not_open' });
    expect(await fileRows(TO, made.id)).toEqual([]);
  });

  it('TC-R1-172-05 (route) an EWS date before the first date of the new drive: no offer', async () => {
    const w = world();
    const strict = (config: Record<string, unknown>): void => {
      const list = (
        config.rules as { eligibility: { rules: { id: string; check: { value: string } }[] } }
      ).eligibility.rules;
      for (const rule of list) if (rule.id === 'ews_date') rule.check.value = '2024-03-01';
    };
    const c = await earlierWorld(w, [FROM, TO], { [TO]: strict });
    const documents = ['madhyamik', 'ews_certificate'];
    const old = await applicant(w, c, P8, detailsOf('ews', '2024-02-10'), documents);
    expect((await start(c, old.cookie, TO)).status).toBe(201);
    expect(slotsOf(await offersOf(c, old.cookie))).toEqual([MADHYAMIK]);
    const good = await applicant(w, c, P8, detailsOf('ews', '2024-03-01'), documents);
    expect((await start(c, good.cookie, TO)).status).toBe(201);
    expect(slotsOf(await offersOf(c, good.cookie))).toEqual([
      MADHYAMIK,
      'document.ews_certificate',
    ]);
  });

  it('TC-R1-172-42 the limits of the new drive: size and type', async () => {
    const w = world();
    const limits = (config: Record<string, unknown>): void => {
      const { documents } = config.rules as { documents: Record<string, unknown>[] };
      for (const document of documents) {
        if (document.id === 'madhyamik') document.contentTypes = ['application/pdf'];
        if (document.id === 'sc_certificate') document.maxKb = 110;
      }
    };
    const c = await earlierWorld(w, [FROM, TO], { [TO]: limits });
    const made = await applicant(w, c, P_SC, SC_DETAILS, SC_DOCUMENTS);
    expect((await start(c, made.cookie, TO)).status).toBe(201);
    expect(await offersOf(c, made.cookie)).toEqual([]);
  });

  it('TC-R1-172-12 a document that is always new', async () => {
    const w = world();
    w.configure({ REUSE_DOCUMENTS_NEVER: 'sc_certificate' });
    const c = await earlierWorld(w);
    const made = await applicant(w, c, P_SC, SC_DETAILS, SC_DOCUMENTS);
    expect((await start(c, made.cookie, TO)).status).toBe(201);
    expect(slotsOf(await offersOf(c, made.cookie))).toEqual([MADHYAMIK]);
    expect((await earlierLink(c, made.cookie, SC)).status).toBe(404);
  });
});

describe('R1-172 the view link', () => {
  it('TC-R1-172-29 a link that gives the bytes of the earlier file', async () => {
    const { c, made } = await scCase();
    const res = await earlierLink(c, made.cookie, SC);
    expect(res.status, res.text).toBe(200);
    const { url, ...rest } = res.body as { url: string };
    expect(rest).toMatchObject({ slot: SC, applicationNo: made.applicationNo });
    const got = await fetch(url);
    expect(Buffer.from(await got.arrayBuffer()).equals(Buffer.from(DOCUMENT))).toBe(true);
    expect(got.headers.get('content-disposition')).toMatch(/^attachment/);
  });

  it('TC-R1-172-26 the slots that have no earlier document', async () => {
    const { w, c, made, body } = await scCase();
    expect((await up(c, made.cookie, TO, MADHYAMIK, DOCUMENT)).status).toBe(200);
    await whileLocked(w, FROM, async () => {
      for (const slot of ['photo', 'signature', 'document.ews_certificate', MADHYAMIK]) {
        const used = await copyEarlier(c, made.cookie, slot, { ...body, version: 2 });
        for (const res of [await earlierLink(c, made.cookie, slot), used]) {
          expect(res.status, slot).toBe(404);
          expect(res.body, slot).toMatchObject({ error: 'earlier_document_not_found' });
        }
      }
      for (const slot of ['document.no_such', 'other']) {
        const res = await earlierLink(c, made.cookie, slot);
        expect(res.body, slot).toMatchObject({ error: 'slot_not_found' });
      }
    });
  });
});

describe('R1-172 the copy', () => {
  it('TC-R1-172-21 the file, the details, the version and the audit event; the source stays', async () => {
    const { w, c, made, body } = await scCase();
    const source = {
      rows: await fileRows(FROM, made.id),
      application: await applicationOf(w, FROM, made.id),
      objects: await objectList(),
      events: (await driveEvents(w, FROM)).length,
      changes: (await driveChanges(w, FROM)).length,
    };
    const res = await copyEarlier(c, made.cookie, SC, body);
    expect(res.status, res.text).toBe(200);
    const view = res.body as DraftView;
    expect(view).toMatchObject({ version: 2, values: SC_DETAILS });
    expect(view.sections.find(({ id }) => id === 'certificates')?.state).toBe('complete');
    expect(view.files.find((file) => file.slot === SC)).toMatchObject({
      state: 'checked',
      sizeBytes: DOCUMENT.length,
      contentType: 'image/jpeg',
    });
    expect((await readDraft(c, made.cookie, TO)).body).toMatchObject({
      version: 2,
      values: SC_DETAILS,
    });

    const [row, ...more] = await fileRows(TO, made.id);
    const [earlier] = source.rows.filter((entry) => entry.slot === SC);
    expect(more).toEqual([]);
    expect(row).toMatchObject({ slot: SC, state: 'checked', sha256: earlier?.sha256 });
    expect(row?.object_key).not.toBe(earlier?.object_key);
    expect(String(row?.object_key)).toContain(`/${TO}/`);
    const added = (await objectList()).filter((entry) => !source.objects.includes(entry));
    expect(added).toHaveLength(1);
    expect(added[0]?.startsWith(`${String(row?.object_key)} `)).toBe(true);

    const [event, ...others] = await driveEvents(w, TO, 'application.file_added');
    expect(others).toEqual([]);
    expect(event?.new_value).toMatchObject({
      slot: SC,
      uploadId: row?.upload_id,
      source: { driveCode: FROM, uploadId: earlier?.upload_id },
    });
    expect(JSON.stringify(event)).not.toContain(SC_DETAILS.sc_no);

    // The earlier drive has no change.
    expect(await fileRows(FROM, made.id)).toEqual(source.rows);
    expect(await applicationOf(w, FROM, made.id)).toEqual(source.application);
    expect(await driveEvents(w, FROM)).toHaveLength(source.events);
    expect(await driveChanges(w, FROM)).toHaveLength(source.changes);
    const logs = c.logs.lines.join('\n');
    expect(logs).toContain('"result":"copied"');
    for (const value of Object.values(SC_DETAILS)) expect(logs).not.toContain(value);
  });

  it('TC-R1-172-21 a document with no details', async () => {
    const { c, made, body } = await scCase();
    const res = await copyEarlier(c, made.cookie, MADHYAMIK, body);
    expect(res.status, res.text).toBe(200);
    expect(versionOf(res.body)).toBe(2);
    expect((res.body as DraftView).sections.map(({ state }) => state)).not.toContain('complete');
  });

  it('TC-R1-172-24 an old version: 409, no row, no audit event, no object', async () => {
    const { w, c, made, body } = await scCase();
    const saved = await saveSection(c, made.cookie, TO, 'personal', 1, { driving_licence: false });
    expect(saved.status, saved.text).toBe(200);
    const before = await objectList();
    const res = await copyEarlier(c, made.cookie, SC, body);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: 'draft_changed' });
    expect(await fileRows(TO, made.id)).toEqual([]);
    expect(await driveEvents(w, TO, 'application.file_added')).toEqual([]);
    expect(await objectList()).toEqual(before);
  });

  it('TC-R1-172-22 presses at the same time: 1 file', async () => {
    const { c, made, body } = await scCase();
    const all = await Promise.all([1, 2, 3].map(() => copyEarlier(c, made.cookie, SC, body)));
    expect(all.map((res) => res.status).sort()).toEqual([200, 409, 409]);
    const states = (await fileRows(TO, made.id)).map((row) => row.state);
    expect(states.filter((state) => state !== 'pending')).toEqual(['checked']);
    expect(versionOf((await readDraft(c, made.cookie, TO)).body)).toBe(2);
    // The lost press again: the slot has its file.
    const again = await copyEarlier(c, made.cookie, SC, { ...body, version: 2 });
    expect(again.status).toBe(404);
  });

  it('TC-R1-172-23 a submit between the read and the record: 409, the application stays', async () => {
    const { w, c, made, body } = await scCase();
    const racer = await w.c();
    let ran = false;
    wrapStore(c, (store) => ({
      ...store,
      put: async (key, bytes, type) => {
        await store.put(key, bytes, type);
        if (ran) return;
        ran = true;
        const filled = await finish(racer, made.cookie);
        await submitted(w, racer, { ...made, version: filled }, TO, false);
      },
    }));
    const res = await copyEarlier(c, made.cookie, SC, body);
    expect(res.status, res.text).toBe(409);
    expect(res.body).toMatchObject({ error: 'application_submitted' });
    const rows = (await fileRows(TO, made.id)).filter((row) => row.slot === SC);
    // The object of the lost press has a row, so it counts for the limit of the hour.
    expect(rows.map((row) => row.state).sort()).toEqual(['checked', 'pending']);
    expect(await driveRows(w, TO, 'application')).toHaveLength(1);
  });

  it('TC-R1-172-25 the source is cancelled after the offer: 404', async () => {
    const { w, c, made, body } = await scCase();
    await setState(w, FROM, made.id, 'cancelled');
    for (const res of [
      await copyEarlier(c, made.cookie, SC, body),
      await earlierLink(c, made.cookie, SC),
    ]) {
      expect(res.status).toBe(404);
      expect(res.body).toMatchObject({ error: 'earlier_document_not_found' });
    }
    expect(await fileRows(TO, made.id)).toEqual([]);
  });

  it('TC-R1-172-30 a later upload replaces the copy, and the earlier application stays', async () => {
    const { c, made, body } = await scCase();
    expect((await copyEarlier(c, made.cookie, SC, body)).status).toBe(200);
    const before = await fileRows(FROM, made.id);
    const other = J(500, 500, 130_000);
    expect((await up(c, made.cookie, TO, SC, other)).status).toBe(200);
    const states = (await fileRows(TO, made.id)).map(({ state, size_bytes: size }) => [
      state,
      size,
    ]);
    expect(states).toEqual([
      ['replaced', DOCUMENT.length],
      ['checked', other.length],
    ]);
    expect(await fileRows(FROM, made.id)).toEqual(before);
  });

  it('TC-R1-172-48 presses that lose a race: each object has a row and counts for the limit', async () => {
    const { c, made, body } = await scCase();
    for (let i = 0; i < 18; i += 1) {
      expect((await link(c, made.cookie, TO, MADHYAMIK, DOCUMENT)).status).toBe(201);
    }
    let version = 1;
    wrapStore(c, (store) => ({
      ...store,
      put: async (key, bytes, type) => {
        await store.put(key, bytes, type);
        const values = { driving_licence: version % 2 === 0 };
        const saved = await saveSection(c, made.cookie, TO, 'personal', version, values);
        expect(saved.status, saved.text).toBe(200);
        version = versionOf(saved.body);
      },
    }));
    const statuses: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      statuses.push((await copyEarlier(c, made.cookie, SC, { ...body, version })).status);
    }
    expect(statuses).toEqual([409, 409, 429]);
    const rows = (await fileRows(TO, made.id)).filter((row) => row.slot === SC);
    expect(rows.map((row) => row.state)).toEqual(['pending', 'pending']);
  });

  it('TC-R1-172-28 the limit of the uploads of 1 hour: 429, no new object', async () => {
    const { c, made, body } = await scCase();
    for (let i = 0; i < 20; i += 1) {
      expect((await link(c, made.cookie, TO, MADHYAMIK, DOCUMENT)).status).toBe(201);
    }
    const before = await objectList();
    const res = await copyEarlier(c, made.cookie, SC, body);
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ error: 'too_many_uploads' });
    expect(res.headers['retry-after']).toBe('3600');
    expect(await objectList()).toEqual(before);
  });

  it('TC-R1-174-24 after the limit of 1 hour, the file is not read and not checked', async () => {
    const { c, made, body } = await scCase();
    for (let i = 0; i < 20; i += 1) {
      expect((await link(c, made.cookie, TO, MADHYAMIK, DOCUMENT)).status).toBe(201);
    }
    let reads = 0;
    wrapStore(c, (store) => ({
      ...store,
      read: (...args) => {
        reads += 1;
        return store.read(...args);
      },
    }));
    expect((await copyEarlier(c, made.cookie, SC, body)).status).toBe(429);
    expect(reads).toBe(0);
  });

  it('TC-R1-172-27, 31 the object is missing or changed, or the store does not answer', async () => {
    const { c, made, body } = await scCase();
    for (const [found, code] of [
      [undefined, 'file_missing'],
      [PDF(122_880), 'checksum_mismatch'],
    ] as const) {
      wrapStore(c, (store) => ({ ...store, read: () => Promise.resolve(found) }));
      const res = await copyEarlier(c, made.cookie, SC, body);
      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ error: 'file_invalid', code });
    }
    wrapStore(c, (store) => store);
    await stopStore();
    const res = await copyEarlier(c, made.cookie, SC, body);
    expect(res.status, res.text).toBe(503);
    expect(res.body).toMatchObject({ error: 'storage_unavailable' });
    expect(await offersOf(c, made.cookie)).toHaveLength(2);
    expect(await fileRows(TO, made.id)).toEqual([]);
    expect(versionOf((await readDraft(c, made.cookie, TO)).body)).toBe(1);
  });

  it('TC-R1-174-23 an earlier PDF that needs a password is not copied', async () => {
    const { w, c, made, body } = await scCase();
    // A file from before this rule: the row and the object of the earlier application.
    const locked = ENCRYPTED_PDF(6, 'user', 122_880);
    const key = (await fileRows(FROM, made.id)).find((row) => row.slot === SC)?.object_key;
    await rootPut(String(key), locked, 'application/pdf');
    await w.pg.guardOff(driveDb(FROM), async (client) => {
      const result = await client.query(
        "update public.application_file set content_type = 'application/pdf', sha256 = $2 where object_key = $1",
        [key, sha(locked)],
      );
      expect(result.rowCount).toBe(1);
    });
    const before = await objectList();
    const res = await copyEarlier(c, made.cookie, SC, body);
    expect(res.status, res.text).toBe(422);
    expect(res.body).toMatchObject({ error: 'file_invalid', code: 'password_protected' });
    expect(await fileRows(TO, made.id)).toEqual([]);
    expect(await driveEvents(w, TO, 'application.file_added')).toEqual([]);
    expect(await objectList()).toEqual(before);
  });

  it('TC-R1-172-21 a bad body: 400, and a body that is too large: 413', async () => {
    const { c, made, body } = await scCase();
    for (const bad of [
      {},
      { version: 1 },
      { ...body, version: 0 },
      { ...body, applicationNo: '' },
      { ...body, accountId: made.id },
    ]) {
      expect((await copyEarlier(c, made.cookie, SC, bad)).status, JSON.stringify(bad)).toBe(400);
    }
    const large = { ...body, applicationNo: 'x'.repeat(1100) };
    expect((await copyEarlier(c, made.cookie, SC, large)).status).toBe(413);
  });

  it('TC-R1-172-32 the details of another document stay, and an old OBC date opens the next offer', async () => {
    const w = world();
    const c = await earlierWorld(w);
    const obc = { ...detailsOf('obc', '2023-05-01'), ...detailsOf('obc_renewed', '2024-01-02') };
    const made = await applicant(w, c, P7, obc, [
      'madhyamik',
      'obc_certificate',
      'obc_renewed_certificate',
    ]);
    expect((await start(c, made.cookie, TO)).status).toBe(201);
    const saved = await saveSection(c, made.cookie, TO, 'personal', 1, { driving_licence: true });
    expect(saved.status).toBe(200);
    const licence = await saveSection(c, made.cookie, TO, 'certificates', 2, {
      licence_no: 'TESTNO/licence',
    });
    expect(licence.status, licence.text).toBe(200);
    const [, first] = await offersOf(c, made.cookie);
    expect(first?.slot).toBe('document.obc_certificate');
    const { applicationNo } = made;
    const res = await copyEarlier(c, made.cookie, 'document.obc_certificate', {
      version: 3,
      applicationNo,
    });
    expect(res.status, res.text).toBe(200);
    expect((res.body as DraftView).values).toMatchObject({
      licence_no: 'TESTNO/licence',
      ...detailsOf('obc', '2023-05-01'),
    });
    const renewed = 'document.obc_renewed_certificate';
    expect(slotsOf(await offersOf(c, made.cookie))).toContain(renewed);
    const second = await copyEarlier(c, made.cookie, renewed, { version: 4, applicationNo });
    expect(second.status, second.text).toBe(200);
    expect((second.body as DraftView).values).toMatchObject(obc);
  });

  it('TC-R1-172-43 each offer is used, nothing else changes, and the submit is accepted', async () => {
    const { w, c, made } = await scCase();
    const version = await finish(c, made.cookie, made.applicationNo);
    await submitted(w, c, { ...made, version }, TO);
    expect(await applicationOf(w, TO, made.id)).toBeDefined();
    // TC-R1-172-18: no offer after the submit.
    expect(await offersOf(c, made.cookie)).toEqual([]);
  });
});
