// R1-153 part 3: the draft PDF before the final submit, through its 4 routes and the submit. No
// worker runs here: the test sets the state of the row that the job sets.
import type { DraftView } from '@prb/application';
import { draftPdfKeyOf, draftSourceKeyOf, DRAFT_PDF_QUEUE } from '@prb/documents/draft';
import { createFileStore, FileStorageError } from '@prb/files';
import { J } from '@prb/files/test-support';
import { driveDb, withAdmin } from '@prb/test-world';
import { Queue } from 'bullmq';
import { Redis } from 'ioredis';
import type request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { DraftPdfQueueHolder } from '../src/application/draft-pdf-queue.provider.js';
import type { FileStoreHolder } from '../src/application/file-store.provider.js';
import { DRAFT_PDF_STORE } from '../src/application/tokens.js';
import type { ApiApp, Row } from './account-world.js';
import { filesConfig, rootPut } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import {
  APP,
  B0,
  P4,
  T1,
  applicationOf,
  call,
  digestOf,
  draftD4,
  driveChanges,
  driveEvents,
  readDraft,
  saveSection,
  setClock,
  submit,
  up,
  useSubmitWorld,
  type Cand,
} from './submit-world.js';

const world = useSubmitWorld();
const DBW = 'wbp_cons_2024';
type Mode = 'fallback' | 'required' | 'off';

async function setup(mode: Mode = 'fallback'): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  setClock(w, T1);
  w.configure({ DRAFT_PDF: mode });
  return { w, c: await w.c() };
}

const PATH = `${APP(DBW)}/draft-pdf`;
const ask = (c: ApiApp, cookie: string | undefined, version: number, place = 'Kolkata') =>
  call(c, 'post', PATH, {
    ...(cookie === undefined ? {} : { cookie }),
    body: { version, place, language: 'en' },
  });
const read = (c: ApiApp, cookie: string, id: string) => call(c, 'get', `${PATH}/${id}`, { cookie });
const open = (c: ApiApp, cookie: string, id: string) =>
  call(c, 'post', `${PATH}/${id}/open`, { cookie, body: {} });
const confirm = (c: ApiApp, cookie: string, id: string, kind = 'pdf') =>
  call(c, 'post', `${PATH}/${id}/confirm`, { cookie, body: { kind } });
const idOf = (res: request.Response): string => {
  expect(res.status, res.text).toBe(200);
  return (res.body as { id: string }).id;
};
const codeOf = (res: request.Response) => [res.status, (res.body as { error?: string }).error];

function rows(w: ProfileWorld): Promise<Row[]> {
  return withAdmin(w.pg, driveDb(DBW), async (client) => {
    const result = await client.query<Row>(
      'select * from public.application_draft_pdf order by id',
    );
    return result.rows;
  });
}

/** The change of the worker: the PDF is made, or it failed. */
async function finish(w: ProfileWorld, id: string, state: 'made' | 'failed' = 'made') {
  if (state === 'made') {
    await rootPut(draftPdfKeyOf(DBW, id), new Uint8Array([37, 80, 68, 70]), 'application/pdf');
  }
  await w.pg.guardOff(driveDb(DBW), (client) =>
    client.query(
      "update public.application_draft_pdf set state = $2, made_at = case when $2 = 'made' then now() end, error_code = case when $2 = 'failed' then 'render_failed' end where public_id = $1",
      [id, state],
    ),
  );
}

async function confirmed(w: ProfileWorld, c: ApiApp, made: Cand & { version: number }) {
  const id = idOf(await ask(c, made.cookie, made.version));
  await finish(w, id);
  expect((await open(c, made.cookie, id)).status).toBe(200);
  expect((await confirm(c, made.cookie, id)).status).toBe(200);
  return id;
}

async function jobIds(w: ProfileWorld): Promise<string[]> {
  const connection = new Redis(w.rq.url, { maxRetriesPerRequest: null });
  const queue = new Queue(DRAFT_PDF_QUEUE, { connection, prefix: w.queuePrefix });
  try {
    return (await queue.getJobs()).map((job) => job.id ?? '').sort();
  } finally {
    await queue.close();
    connection.disconnect();
  }
}

describe('R1-153 the draft PDF before the submit', () => {
  it('TC-R1-153-66 ask, open, confirm and submit, with the audit of each step', async () => {
    const { w, c } = await setup();
    const made = await draftD4(w, c);
    expect((await readDraft(c, made.cookie, DBW)).body).toMatchObject({
      draftPdf: { fallback: true },
    });
    const [first, second] = await Promise.all([
      ask(c, made.cookie, made.version),
      ask(c, made.cookie, made.version),
    ]);
    const id = idOf(first);
    expect(idOf(second)).toBe(id);
    expect(first.body).toEqual({
      id,
      state: 'requested',
      fallbackAllowed: false,
      opened: false,
      confirmed: false,
    });
    expect(id).toMatch(/^[a-z2-7]{26}$/);
    expect(await jobIds(w)).toEqual([`draft-${DBW}-${id}`]);
    const store = createFileStore(filesConfig());
    const stored = await store.read(draftSourceKeyOf(DBW, id), 1_000_000);
    store.close();
    expect(JSON.parse(new TextDecoder().decode(stored))).toMatchObject({
      format: 1,
      place: 'Kolkata',
      language: 'en',
    });

    await finish(w, id);
    expect((await read(c, made.cookie, id)).body).toMatchObject({ state: 'made', opened: false });
    const opened = await open(c, made.cookie, id);
    expect(opened.status, opened.text).toBe(200);
    const { url, expiresAt } = opened.body as { url: string; expiresAt: string };
    expect(Date.parse(expiresAt) - Date.now()).toBeLessThanOrEqual(60_000);
    expect(new URL(url).searchParams.get('X-Amz-Expires')).toBe('60');
    expect(new URL(url).searchParams.get('response-content-disposition')).toBe(
      'attachment; filename="application-draft.pdf"',
    );
    const ticked = await confirm(c, made.cookie, id);
    expect(ticked.body).toMatchObject({ opened: true, confirmed: true });
    const sent = await submit(c, made.cookie, DBW, B0(made.version));
    expect(sent.status, sent.text).toBe(200);
    expect(sent.body).not.toHaveProperty('draftPdf');

    const [row] = await rows(w);
    expect(await rows(w)).toHaveLength(1);
    expect(row).toMatchObject({ state: 'made', confirmed_kind: 'pdf' });
    expect(row?.opened_at).not.toBeNull();
    const actions = (await driveEvents(w, DBW)).map((event) => event.action);
    expect(actions.slice(-4)).toEqual([
      'application.draft_pdf_requested',
      'application.draft_pdf_opened',
      'application.draft_pdf_confirmed',
      'application.submitted',
    ]);
    const [submitted] = await driveEvents(w, DBW, 'application.submitted');
    expect(submitted?.new_value).toMatchObject({ draftPdf: { id, kind: 'pdf' } });
    // The same submit again gives the stored application.
    expect((await submit(c, made.cookie, DBW, B0(made.version))).status).toBe(200);
    // The table and its audit rows hold no answer and no link.
    const changes = JSON.stringify(await driveChanges(w, DBW, 'application_draft_pdf'));
    for (const text of ['Kolkata', 'X-Amz', 'draft-documents/', made.mobile]) {
      expect(changes).not.toContain(text);
    }
  });

  it('TC-R1-153-67 the submit is closed until the draft is open and ticked', async () => {
    const { w, c } = await setup();
    const made = await draftD4(w, c);
    const send = () => submit(c, made.cookie, DBW, B0(made.version));
    const refused = [409, 'draft_pdf_not_confirmed'];
    expect(codeOf(await send())).toEqual(refused);
    const id = idOf(await ask(c, made.cookie, made.version));
    expect(codeOf(await open(c, made.cookie, id))).toEqual([409, 'draft_pdf_not_ready']);
    expect(codeOf(await confirm(c, made.cookie, id))).toEqual([409, 'draft_pdf_not_opened']);
    expect(codeOf(await send())).toEqual(refused);
    await finish(w, id);
    expect(codeOf(await confirm(c, made.cookie, id))).toEqual([409, 'draft_pdf_not_opened']);
    expect((await open(c, made.cookie, id)).status).toBe(200);
    expect(codeOf(await send())).toEqual(refused);
    expect(await applicationOf(w, DBW, made.id)).toBeUndefined();
    expect((await confirm(c, made.cookie, id)).status).toBe(200);
    expect((await send()).status).toBe(200);
  });

  it('TC-R1-153-67 a draft that cannot be submitted gives the refusal of the submit', async () => {
    const { w, c } = await setup();
    const made = await draftD4(w, c, undefined, undefined, ['photo']);
    expect(codeOf(await ask(c, made.cookie, made.version))).toEqual([
      422,
      'upload_declarations_missing',
    ]);
    expect(codeOf(await ask(c, made.cookie, 1))).toEqual([409, 'draft_changed']);
    const full = await draftD4(w, c, P4);
    expect(codeOf(await ask(c, full.cookie, full.version, ' '))).toEqual([422, 'place_required']);
    expect(await rows(w)).toEqual([]);
    const bad = await call(c, 'post', PATH, { cookie: full.cookie, body: { version: 'x' } });
    expect(bad.status).toBe(400);
  });

  it('TC-R1-153-68 a change of an answer, a file, the profile or the place makes the draft old', async () => {
    const { w, c } = await setup();
    const refused = [409, 'draft_pdf_not_confirmed'];

    const place = await draftD4(w, c);
    await confirmed(w, c, place);
    const other = { ...B0(place.version), place: 'Howrah' };
    expect(codeOf(await submit(c, place.cookie, DBW, other))).toEqual(refused);
    const again = idOf(await ask(c, place.cookie, place.version, 'Howrah'));
    expect((await rows(w)).at(-1)?.public_id).toBe(again);
    expect(await rows(w)).toHaveLength(2);

    const file = await draftD4(w, c, P4);
    await confirmed(w, c, file);
    const signature = await up(c, file.cookie, DBW, 'signature', J(350, 90, 11000));
    expect(signature.status, signature.text).toBe(200);
    const next = (signature.body as DraftView).version;
    expect(codeOf(await submit(c, file.cookie, DBW, B0(next)))).toEqual(refused);

    // The father's name is on the PDF and not in the checklist.
    const profile = await draftD4(w, c, P4);
    await confirmed(w, c, profile);
    await w.pg.guardOff('prb_central', (client) =>
      client.query(
        "update public.candidate_profile set father_name = 'NEW FATHER' where account_id = $1",
        [profile.id],
      ),
    );
    expect(codeOf(await submit(c, profile.cookie, DBW, B0(profile.version)))).toEqual(refused);

    const answer = await draftD4(w, c, P4);
    await confirmed(w, c, answer);
    const saved = await saveSection(c, answer.cookie, DBW, 'service', answer.version, {
      service_group: 'N',
      nco: false,
      msp: false,
    });
    expect(saved.status, saved.text).toBe(200);
    const body = B0((saved.body as DraftView).version);
    expect(codeOf(await submit(c, answer.cookie, DBW, body))).toEqual(refused);
  });

  it('TC-R1-153-69 another candidate, no session, a wrong ID and a submitted application', async () => {
    const { w, c } = await setup();
    const owner = await draftD4(w, c);
    const id = await confirmed(w, c, owner);
    const other = await draftD4(w, c, P4);
    const missing = [404, 'draft_pdf_not_found'];
    for (const wrong of [id, 'a'.repeat(26), 'x', '..%2F..']) {
      expect(codeOf(await read(c, other.cookie, wrong)), wrong).toEqual(missing);
      expect(codeOf(await open(c, other.cookie, wrong)), wrong).toEqual(missing);
      expect(codeOf(await confirm(c, other.cookie, wrong)), wrong).toEqual(missing);
    }
    expect((await ask(c, undefined, 1)).status).toBe(401);
    expect((await call(c, 'get', `${PATH}/${id}`, {})).status).toBe(401);
    expect((await submit(c, owner.cookie, DBW, B0(owner.version))).status).toBe(200);
    expect(codeOf(await ask(c, owner.cookie, owner.version))).toEqual([
      409,
      'application_submitted',
    ]);
    expect(codeOf(await open(c, owner.cookie, id))).toEqual([409, 'application_submitted']);
  });

  it('TC-R1-153-70 the limit of 20 new drafts in 1 hour opens the way out and adds no job', async () => {
    const { w, c } = await setup();
    const made = await draftD4(w, c);
    for (let index = 0; index < 20; index += 1) {
      const res = await ask(c, made.cookie, made.version, `Place ${String(index)}`);
      expect(res.body, String(index)).toMatchObject({ state: 'requested' });
    }
    const same = await ask(c, made.cookie, made.version, 'Place 19');
    expect(same.body).toMatchObject({ state: 'requested' });
    const over = await ask(c, made.cookie, made.version, 'Place 20');
    expect(over.body).toMatchObject({ state: 'failed', fallbackAllowed: true });
    expect(await jobIds(w)).toHaveLength(20);
    expect((await rows(w)).at(-1)).toMatchObject({ state: 'failed', error_code: 'limit' });
  });

  it('TC-R1-153-70 a failed draft gives a new one at the next request', async () => {
    const { w, c } = await setup();
    const made = await draftD4(w, c);
    const first = idOf(await ask(c, made.cookie, made.version));
    await finish(w, first, 'failed');
    expect(idOf(await ask(c, made.cookie, made.version))).not.toBe(first);
  });

  it('TC-R1-153-71 fallback: the way out opens after 60 s or a failure', async () => {
    const { w, c } = await setup();
    const slow = await draftD4(w, c);
    const id = idOf(await ask(c, slow.cookie, slow.version));
    const at = (seconds: number) => {
      setClock(w, new Date(Date.parse(T1) + seconds * 1000).toISOString());
    };
    at(59);
    expect(codeOf(await confirm(c, slow.cookie, id, 'preview'))).toEqual([
      409,
      'draft_pdf_not_ready',
    ]);
    at(60);
    expect((await read(c, slow.cookie, id)).body).toMatchObject({ fallbackAllowed: true });
    expect((await confirm(c, slow.cookie, id, 'preview')).status).toBe(200);
    expect((await submit(c, slow.cookie, DBW, B0(slow.version))).status).toBe(200);
    const [event] = await driveEvents(w, DBW, 'application.submitted');
    expect(event?.new_value).toMatchObject({ draftPdf: { id, kind: 'preview' } });

    setClock(w, T1);
    const failed = await draftD4(w, c, P4);
    const lost = idOf(await ask(c, failed.cookie, failed.version));
    await finish(w, lost, 'failed');
    expect((await confirm(c, failed.cookie, lost, 'preview')).status).toBe(200);
    expect((await submit(c, failed.cookie, DBW, B0(failed.version))).status).toBe(200);
  });

  it('TC-R1-153-71 a PDF that is made has no way out: the candidate opens it', async () => {
    const { w, c } = await setup();
    const made = await draftD4(w, c);
    const id = idOf(await ask(c, made.cookie, made.version));
    await finish(w, id);
    setClock(w, new Date(Date.parse(T1) + 120_000).toISOString());
    expect((await read(c, made.cookie, id)).body).toMatchObject({ fallbackAllowed: false });
    expect(codeOf(await confirm(c, made.cookie, id, 'preview'))).toEqual([
      409,
      'draft_pdf_not_ready',
    ]);
  });

  it('TC-R1-153-115 a draft whose files are removed is not found, and the next request makes a new one', async () => {
    const { w, c } = await setup();
    const made = await draftD4(w, c);
    const id = idOf(await ask(c, made.cookie, made.version));
    // The way out, then the worker makes the PDF, then the sweep removes it after 24 hours.
    setClock(w, new Date(Date.parse(T1) + 61_000).toISOString());
    expect((await confirm(c, made.cookie, id, 'preview')).status).toBe(200);
    await finish(w, id);
    await w.pg.guardOff(driveDb(DBW), (client) =>
      client.query(
        'update public.application_draft_pdf set removed_at = now() where public_id = $1',
        [id],
      ),
    );
    expect(codeOf(await read(c, made.cookie, id))).toEqual([404, 'draft_pdf_not_found']);
    expect(codeOf(await open(c, made.cookie, id))).toEqual([404, 'draft_pdf_not_found']);
    const next = await ask(c, made.cookie, made.version);
    expect(idOf(next)).not.toBe(id);
    expect(next.body).toMatchObject({ state: 'requested', opened: false, confirmed: false });
  });

  it('TC-R1-153-71 required has no way out, and off needs no draft', async () => {
    const strict = await setup('required');
    const made = await draftD4(strict.w, strict.c);
    expect((await readDraft(strict.c, made.cookie, DBW)).body).toMatchObject({
      draftPdf: { fallback: false },
    });
    const id = idOf(await ask(strict.c, made.cookie, made.version));
    await finish(strict.w, id, 'failed');
    expect((await read(strict.c, made.cookie, id)).body).toMatchObject({ fallbackAllowed: false });
    expect(codeOf(await confirm(strict.c, made.cookie, id, 'preview'))).toEqual([
      409,
      'draft_pdf_not_ready',
    ]);
    const off = await setup('off');
    const cookie = await off.w.login(off.c, made.mobile, made.password);
    expect((await readDraft(off.c, cookie, DBW)).body).not.toHaveProperty('draftPdf');
    expect((await submit(off.c, cookie, DBW, B0(made.version))).status).toBe(200);
  });

  it('TC-R1-153-117 a file store that does not answer: the draft failed, with its audit and the way out', async () => {
    const { w, c } = await setup();
    const made = await draftD4(w, c);
    const holder = c.app.get<FileStoreHolder>(DRAFT_PDF_STORE, { strict: false });
    const files = holder.get();
    vi.spyOn(holder, 'get').mockReturnValue({
      ...files,
      store: {
        ...files.store,
        put: () => Promise.reject(new FileStorageError(new Error('store down'))),
      },
    });
    const res = await ask(c, made.cookie, made.version);
    const id = idOf(res);
    expect(res.body).toMatchObject({ state: 'failed', fallbackAllowed: true });
    expect((await rows(w)).at(-1)).toMatchObject({
      public_id: id,
      state: 'failed',
      error_code: 'storage_unavailable',
    });
    const events = (await driveEvents(w, DBW)).filter((event) => event.object_id === id);
    expect(events).toMatchObject([
      { action: 'application.draft_pdf_requested', object_id: id },
      {
        action: 'application.draft_pdf_failed',
        object_id: id,
        new_value: { errorCode: 'storage_unavailable' },
      },
    ]);
    expect(await jobIds(w)).toEqual([]);
    expect(c.logs.text).not.toContain('store down');
    expect((await confirm(c, made.cookie, id, 'preview')).status).toBe(200);
    expect((await submit(c, made.cookie, DBW, B0(made.version))).status).toBe(200);
  });

  it('TC-R1-153-65 a queue that does not answer keeps the request for the sweep', async () => {
    const { w, c } = await setup();
    const made = await draftD4(w, c);
    const holder = c.app.get(DraftPdfQueueHolder, { strict: false });
    vi.spyOn(holder, 'add').mockRejectedValue(new Error('queue down'));
    const res = await ask(c, made.cookie, made.version);
    expect(res.body).toMatchObject({ state: 'requested' });
    expect(c.logs.text).not.toContain('queue down');
  });

  it('TC-R1-153-68 the checklist digest does not change with the draft PDF', async () => {
    const { w, c } = await setup();
    const made = await draftD4(w, c);
    const digest = await digestOf(c, made.cookie, DBW);
    await confirmed(w, c, made);
    expect(await digestOf(c, made.cookie, DBW)).toBe(digest);
  });
});
