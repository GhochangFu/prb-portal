// The audit acceptance test of the application of a candidate (R1-36): the draft, the declarations,
// the files, the final submit, the PDF and the edit after the submit, and the public link of an official PDF (R1-131). The rows are in the drive
// databases.
import { seedPublishStaff } from '@prb/drive-config/test-support';
import { newObjectKey, newUploadId } from '@prb/files';
import { HTML, PDF, sha } from '@prb/files/test-support';
import { driveDb } from '@prb/test-world';
import { describe, expect, it } from 'vitest';
import { useAcceptance } from './audit-acceptance-world.js';
import { detailsOf } from './certificates-world.js';
import { DECL, untick } from './declaration-world.js';
import {
  P_SC,
  SC,
  TO,
  applicant,
  copyEarlier,
  earlierLink,
  earlierWorld,
  offersOf,
} from './earlier-documents-world.js';
import { editUpload, TO_O } from './edit-files-world.js';
import {
  DDOC,
  E1,
  E_MID,
  body,
  editDrive,
  editToken,
  ev,
  moveTo,
  save,
  submittedOn,
} from './edit-world.js';
import {
  P1,
  T1,
  cand,
  confirm,
  linkOf,
  putFile,
  readLink,
  requestLink,
  setClock,
  start,
} from './files-world.js';
import { readDraft } from './draft-world.js';
import {
  pdf,
  pdfBytes,
  seedDocument,
  submittedCand,
  useSubmitWorld,
  usePdfStore,
} from './pdf-world.js';
import { publishDb } from './drive-list-world.js';
import { clearCache } from './public-drives-world.js';
import { APP, call, draftD4, fillDraft } from './submit-world.js';

const world = useSubmitWorld();
const log = useAcceptance('application', () => world().pg);

const DRIVE = 'wbp_cons_2024';

describe('the functions of the application in the audit log', () => {
  it('TC-R1-36-06 (a) a draft with its files is filled, a declaration is unticked, a bad file is refused', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const made = await cand(w, c, P1);
    for (const path of ['/candidate/v1/drives', '/candidate/v1/applications']) {
      expect((await c.send('get', path, { cookie: made.cookie })).status).toBe(200);
    }
    const { version } = await fillDraft(c, made, DRIVE, []);
    const draft = await readDraft(c, made.cookie, DRIVE);
    expect(draft.status, draft.text).toBe(200);
    const unticked = await DECL(c, made.cookie, DRIVE, 'photo', untick(version));
    expect(unticked.status, unticked.text).toBe(200);
    expect((await readLink(c, made.cookie, DRIVE, 'photo')).status).toBe(200);
    // A second start of the same draft changes nothing and has no event.
    expect((await start(c, made.cookie, DRIVE)).status).toBe(200);

    // The bytes are those of the link, but not a picture: the file is refused.
    const html = HTML(20_000);
    const sent = await requestLink(c, made.cookie, DRIVE, {
      slot: 'photo',
      contentType: 'image/jpeg',
      sizeBytes: html.length,
      sha256: sha(html),
    });
    const L = linkOf(sent);
    expect((await putFile(L, html)).status).toBe(200);
    const refused = await confirm(c, made.cookie, DRIVE, L.uploadId, version + 1);
    expect(refused.status, refused.text).toBe(422);
  });

  it('TC-R1-36-06 (b) the final submit and the download of the PDF', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    usePdfStore(c);
    const made = await submittedCand(w, c);
    await seedDocument(w, DRIVE, made.applicationId, pdfBytes('R1-36'));
    expect((await pdf(c, made.cookie, DRIVE)).status).toBe(302);
  });

  it('TC-R1-36-06 (c) the edit of a submitted application with a new document', async () => {
    const w = world();
    await editDrive(w, DDOC);
    const c = await w.c();
    const made = await submittedOn(w, c, DDOC, E1);
    await moveTo(w, c, made, E_MID);
    expect((await ev(c, made.cookie, DDOC)).status).toBe(200);
    const added = await editUpload(c, made.cookie, DDOC);
    expect(added.status, added.text).toBe(200);
    const token = await editToken(w, c, made, DDOC);
    const saved = await save(c, made.cookie, DDOC, body(token, TO_O));
    expect(saved.status, saved.text).toBe(200);
  });

  it('TC-R1-36-05 (d) the public link of an official PDF', async () => {
    const w = world();
    const at = new Date('2024-03-01T06:30:00.000Z');
    const { preparer, approver } = await seedPublishStaff(publishDb(), at);
    await w.pg.guardOff('prb_central', (client) =>
      client.query(
        "insert into public.drive_official_pdf (drive_code, upload_id, object_key, size_bytes, sha256, state, uploaded_by, issued_at, checked_at, approved_by, approved_at) values ($1, $2, $3, 4000, $4, 'public', $5, $6, $6, $7, $6)",
        [DRIVE, newUploadId(), newObjectKey(DRIVE), sha(PDF(4000)), preparer, at, approver],
      ),
    );
    setClock(w, T1);
    const c = await w.c();
    await clearCache(c);
    const res = await c.send('get', `/candidate/v1/public/advertisements/${DRIVE}/official-pdf`);
    expect(res.status, res.text).toBe(200);
  });

  it('TC-R1-172-21 (audit) a document of an earlier application: the list, the view and the copy', async () => {
    const w = world();
    const c = await earlierWorld(w);
    const details = detailsOf('sc', '2020-01-02');
    const made = await applicant(w, c, P_SC, details, ['madhyamik', 'sc_certificate']);
    expect((await start(c, made.cookie, TO)).status).toBe(201);
    expect(await offersOf(c, made.cookie)).toHaveLength(2);
    expect((await earlierLink(c, made.cookie, SC)).status).toBe(200);
    const body = { version: 1, applicationNo: made.applicationNo };
    const used = await copyEarlier(c, made.cookie, SC, body);
    expect(used.status, used.text).toBe(200);
  });

  it('TC-R1-36-06 (e) the draft PDF: the request, the read, the open and the tick', async () => {
    const w = world();
    setClock(w, T1);
    w.configure({ DRAFT_PDF: 'fallback' });
    const c = await w.c();
    usePdfStore(c);
    const made = await draftD4(w, c);
    const path = `${APP(DRIVE)}/draft-pdf`;
    const asked = await call(c, 'post', path, {
      cookie: made.cookie,
      body: { version: made.version, place: 'Kolkata', language: 'en' },
    });
    expect(asked.status, asked.text).toBe(200);
    const { id } = asked.body as { id: string };
    // The worker is not here: its change, as in draft-pdf.test.ts.
    await w.pg.guardOff(driveDb(DRIVE), (client) =>
      client.query(
        "update public.application_draft_pdf set state = 'made', made_at = now() where public_id = $1",
        [id],
      ),
    );
    expect((await call(c, 'get', `${path}/${id}`, { cookie: made.cookie })).status).toBe(200);
    const opened = await call(c, 'post', `${path}/${id}/open`, { cookie: made.cookie, body: {} });
    expect(opened.status, opened.text).toBe(200);
    const ticked = await call(c, 'post', `${path}/${id}/confirm`, {
      cookie: made.cookie,
      body: { kind: 'pdf' },
    });
    expect(ticked.status, ticked.text).toBe(200);
  });

  it('TC-R1-36-06 (d) each function of the application is proved', () => {
    log.expectAreaProved();
  });
});
