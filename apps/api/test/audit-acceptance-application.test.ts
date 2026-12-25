// The audit acceptance test of the application of a candidate (R1-36): the draft, the declarations,
// the files, the final submit, the PDF and the edit after the submit. The rows are in the drive
// databases.
import { HTML, sha } from '@prb/files/test-support';
import { describe, expect, it } from 'vitest';
import { useAcceptance } from './audit-acceptance-world.js';
import { DECL, untick } from './declaration-world.js';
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
import { fillDraft } from './submit-world.js';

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

  it('TC-R1-36-06 (d) each function of the application is proved', () => {
    log.expectAreaProved();
  });
});
