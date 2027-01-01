// The routes of the official PDF of an advertisement in the admin group (R1-131, design §8.4, §10,
// §12.1, §14 and §16): the upload link, the check of the stored file, the approval by a second super
// admin, the removal, the read link, the permissions and the audit events. The files go to a real
// S3 store.
import { CODE } from '@prb/drive-config/test-support';
import { HTML, LOCKED_PDF, PDF, sha } from '@prb/files/test-support';
import { startObjectStore, type StartedObjectStore } from '@prb/testing';
import type request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { usePublishWorld, type PublishName, type PublishWorld } from './publish-world.js';
import { expectError, records, type Row } from './staff-world.js';

const world = usePublishWorld();
const FILE = PDF(5000);
const MAX = 10 * 1024 * 1024;

const pathOf = (code = CODE): string => `/admin/v1/drives/${code}/official-pdf`;

let objects: StartedObjectStore;
const saved = new Map<string, string | undefined>();

function setEnv(values: Record<string, string>): void {
  for (const [name, value] of Object.entries(values)) {
    if (!saved.has(name)) saved.set(name, process.env[name]);
    process.env[name] = value;
  }
}

beforeAll(async () => {
  objects = await startObjectStore();
});

beforeEach(async () => {
  setEnv({
    FILES_S3_BUCKET: objects.filesBucket,
    // The default is 60 (R1-167); the tests of the limit use fewer links.
    UPLOAD_LINKS_PER_HOUR: '20',
    FILES_S3_ENDPOINT: objects.endpoint,
    FILES_S3_PUBLIC_ENDPOINT: objects.endpoint,
    FILES_S3_REGION: objects.region,
    FILES_S3_ACCESS_KEY_ID: objects.filesKeys.accessKeyId,
    FILES_S3_SECRET_ACCESS_KEY: objects.filesKeys.secretAccessKey,
  });
  await world().pg.guardOff('prb_central', (c) => c.query('delete from public.drive_official_pdf'));
});

afterEach(() => {
  // No log line has a key, a link or a checksum of a file.
  const lines = JSON.stringify(records(world().M));
  for (const text of [`files/${CODE}/`, 'X-Amz-', sha(FILE)]) expect(lines).not.toContain(text);
});

afterAll(async () => {
  for (const [name, value] of saved) {
    if (value === undefined) Reflect.deleteProperty(process.env, name);
    else process.env[name] = value;
  }
  await objects.stop();
});

interface Link {
  uploadId: string;
  url: string;
  headers: Record<string, string>;
}

const bodyFor = (file: Uint8Array, change: Record<string, unknown> = {}) => ({
  contentType: 'application/pdf',
  sizeBytes: file.length,
  sha256: sha(file),
  ...change,
});

function askLink(
  w: PublishWorld,
  file: Uint8Array = FILE,
  name: PublishName = 'SA1',
  code = CODE,
): Promise<request.Response> {
  return w.send(name, 'post', `${pathOf(code)}/uploads`, { body: bodyFor(file) });
}

/** A link, and the file in the store. */
async function put(w: PublishWorld, file: Uint8Array = FILE): Promise<string> {
  const res = await askLink(w, file);
  expect(res.status, res.text).toBe(200);
  const link = res.body as Link;
  const stored = await fetch(link.url, { method: 'PUT', body: file, headers: link.headers });
  expect(stored.status).toBe(200);
  return link.uploadId;
}

const act = (
  w: PublishWorld,
  name: PublishName,
  uploadId: string,
  action: 'confirm' | 'approve' | 'remove',
  body: unknown = {},
): Promise<request.Response> => w.send(name, 'post', `${pathOf()}/${uploadId}/${action}`, { body });

/** A PDF of SA1 that waits. */
async function waiting(w: PublishWorld): Promise<string> {
  const id = await put(w);
  const res = await act(w, 'SA1', id, 'confirm');
  expect(res.status, res.text).toBe(200);
  return id;
}

function rows(w: PublishWorld): Promise<Row[]> {
  return w.central(
    async (c) =>
      (await c.query<Row>('select * from public.drive_official_pdf order by issued_at')).rows,
  );
}

async function stateOf(w: PublishWorld, uploadId: string): Promise<unknown> {
  return (await rows(w)).find((row) => row.upload_id === uploadId)?.state;
}

describe('R1-131 the upload of the official PDF', () => {
  it('TC-R1-131-05 a link for 1 new key, 1 pending row and 1 audit event', async () => {
    const w = world();
    const res = await askLink(w);
    expect(res.status, res.text).toBe(200);
    expect(Object.keys(res.body as object).sort()).toEqual([
      'expiresAt',
      'headers',
      'method',
      'uploadId',
      'url',
    ]);
    const { uploadId, url } = res.body as Link;
    expect(url).toContain(`/files/${CODE}/`);
    expect(await rows(w)).toMatchObject([
      { upload_id: uploadId, state: 'pending', uploaded_by: w.account('SA1').account.id },
    ]);
    const events = await w.auditEvents('official_pdf.link_issued');
    expect(events).toMatchObject([
      {
        actor_id: w.account('SA1').account.id,
        object_type: 'official_pdf',
        object_id: `${CODE}/${uploadId}`,
      },
    ]);
    expect(JSON.stringify(events)).not.toMatch(/files\/|X-Amz-/);
  });

  it('TC-R1-131-06 a wrong type, size, checksum or key gives no row', async () => {
    const w = world();
    const send = (body: unknown) => w.send('SA1', 'post', `${pathOf()}/uploads`, { body });
    for (const [change, code] of [
      [{ contentType: 'image/jpeg' }, 'type_not_allowed'],
      [{ sizeBytes: 0 }, 'too_small'],
      [{ sizeBytes: MAX + 1 }, 'too_large'],
    ] as const) {
      const res = await send(bodyFor(FILE, change));
      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ error: 'file_invalid', code });
    }
    for (const change of [{ sha256: 'x' }, { key: 'x' }, { sizeBytes: '5' }, { sizeBytes: 1.5 }]) {
      expect((await send(bodyFor(FILE, change))).status, JSON.stringify(change)).toBe(400);
    }
    expect((await send(bodyFor(FILE, { sizeBytes: MAX }))).status).toBe(200);
    expect(await rows(w)).toHaveLength(1);
  });

  it('TC-R1-131-07 an unknown drive and a bad code', async () => {
    const w = world();
    for (const code of ['no_drive', 'BAD']) {
      expectError(await askLink(w, FILE, 'SA1', code), 404, 'drive_not_found');
      expectError(await w.send('SA1', 'get', pathOf(code)), 404, 'drive_not_found');
    }
  });

  it('TC-R1-131-08 no new link while a PDF waits', async () => {
    const w = world();
    await waiting(w);
    expectError(await askLink(w), 409, 'official_pdf_waiting');
  });

  it('TC-R1-131-09 the limit of the links of 1 hour', async () => {
    const w = world();
    for (let n = 0; n < 20; n += 1) expect((await askLink(w)).status).toBe(200);
    w.at(60);
    const res = await askLink(w);
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ error: 'too_many_uploads' });
    expect(res.headers['retry-after']).toBe('3540');
  });

  it('TC-R1-131-11 a missing file, a file of another type and a PDF that does not open', async () => {
    const w = world();
    const invalid = (res: request.Response, code: string) => {
      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ error: 'file_invalid', code });
    };
    const none = ((await askLink(w)).body as Link).uploadId;
    invalid(await act(w, 'SA1', none, 'confirm'), 'file_missing');
    expect(await stateOf(w, none)).toBe('pending');
    const page = await put(w, HTML(3000));
    invalid(await act(w, 'SA1', page, 'confirm'), 'wrong_type');
    const cut = await put(w, FILE.slice(0, 1000));
    invalid(await act(w, 'SA1', cut, 'confirm'), 'unreadable');
    // The same answer again, and no second event.
    invalid(await act(w, 'SA1', cut, 'confirm'), 'unreadable');
    const locked = await put(w, LOCKED_PDF(5000));
    invalid(await act(w, 'SA1', locked, 'confirm'), 'unreadable');
    expect(await stateOf(w, page)).toBe('refused');
    expect(await stateOf(w, locked)).toBe('refused');
    expect(await w.auditEvents('official_pdf.refused')).toHaveLength(3);
  });

  it('TC-R1-131-12 and TC-R1-131-15 a good PDF waits; the same confirm again changes nothing', async () => {
    const w = world();
    const id = await put(w);
    const results = await Promise.all([1, 2].map(() => act(w, 'SA1', id, 'confirm')));
    results.push(await act(w, 'SA1', id, 'confirm'));
    for (const res of results) {
      expect(res.status, res.text).toBe(200);
      expect(res.body).toEqual({ driveCode: CODE, uploadId: id, state: 'waiting' });
    }
    const events = await w.auditEvents('official_pdf.uploaded');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actor_id: w.account('SA1').account.id,
      new_value: { sizeBytes: FILE.length, sha256: sha(FILE) },
    });
  });

  it('TC-R1-131-15 2 uploads confirmed at the same time: 1 waits, the other gets 409', async () => {
    const w = world();
    const ids = [await put(w), await put(w)];
    const both = await Promise.all(ids.map((id) => act(w, 'SA1', id, 'confirm')));
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
    const refused = both.find((res) => res.status === 409);
    expect(refused?.body).toMatchObject({ error: 'official_pdf_waiting' });
    expect(await w.auditEvents('official_pdf.uploaded')).toHaveLength(1);
  });

  it('TC-R1-131-13 a late confirm, another person and an unknown upload', async () => {
    const w = world();
    const id = await put(w);
    expectError(await act(w, 'SA2', id, 'confirm'), 404, 'upload_not_found');
    expectError(await act(w, 'SA1', 'a'.repeat(26), 'confirm'), 404, 'upload_not_found');
    expectError(await act(w, 'SA1', "x'--", 'confirm'), 404, 'upload_not_found');
    w.at(1801);
    // The staff session ended in this time: a new sign-in.
    const cookie = await w.sessionFor(w.M, w.account('SA1'));
    const late = await w.M.send('post', `${pathOf()}/${id}/confirm`, { cookie, body: {} });
    expectError(late, 409, 'upload_expired');
    expect(await stateOf(w, id)).toBe('pending');
  });
});

describe('R1-131 the approval, the removal and the reads', () => {
  it('TC-R1-131-10 each route checks the session and the permission', async () => {
    const w = world();
    const id = await waiting(w);
    const reads = [pathOf(), `${pathOf()}/${id}/link`];
    const changes: [string, unknown][] = [
      [`${pathOf()}/uploads`, bodyFor(FILE)],
      [`${pathOf()}/${id}/confirm`, {}],
      [`${pathOf()}/${id}/approve`, {}],
      [`${pathOf()}/${id}/remove`, { reason: 'x', state: 'waiting' }],
    ];
    for (const path of reads) {
      expect((await w.send(null, 'get', path)).status, path).toBe(401);
      expect((await w.send('PU1', 'get', path)).status, path).toBe(403);
      expect((await w.send('PA1', 'get', path)).status, path).toBe(200);
    }
    for (const [path, body] of changes) {
      expect((await w.send(null, 'post', path, { body })).status, path).toBe(401);
      expect((await w.send('PU1', 'post', path, { body })).status, path).toBe(403);
      expect((await w.send('PA1', 'post', path, { body })).status, path).toBe(403);
    }
    expect(await stateOf(w, id)).toBe('waiting');
  });

  it('TC-R1-131-14 the state has names and times and no key; the link gives the file', async () => {
    const w = world();
    const id = await waiting(w);
    const res = await w.send('PA1', 'get', pathOf());
    expect(res.status, res.text).toBe(200);
    const { account } = w.account('SA1');
    expect(res.body).toEqual({
      driveCode: CODE,
      maxBytes: MAX,
      waiting: {
        uploadId: id,
        sizeBytes: FILE.length,
        uploadedBy: { id: account.id, name: account.name },
        uploadedAt: w.now().toISOString(),
        approvedBy: null,
        approvedAt: null,
      },
      public: null,
      removed: null,
    });
    const link = await w.send('PA1', 'get', `${pathOf()}/${id}/link`);
    const { url } = link.body as { url: string };
    const file = await fetch(url);
    expect(sha(new Uint8Array(await file.arrayBuffer()))).toBe(sha(FILE));
    expect(file.headers.get('content-disposition')).toBe(`attachment; filename="${CODE}.pdf"`);
    expect(await w.auditEvents('official_pdf.read')).toHaveLength(1);
    expect(await w.auditEvents('official_pdf.file_read')).toHaveLength(1);
    const missing = await w.send('PA1', 'get', `${pathOf()}/${'a'.repeat(26)}/link`);
    expectError(missing, 404, 'upload_not_found');
  });

  it('TC-R1-131-14 a public PDF: the state has the approver, and the link gives the file', async () => {
    const w = world();
    const id = await waiting(w);
    expect((await act(w, 'SA2', id, 'approve')).status).toBe(200);
    const res = await w.send('PA1', 'get', pathOf());
    const { account } = w.account('SA2');
    expect(res.body).toMatchObject({
      waiting: null,
      public: {
        uploadId: id,
        approvedBy: { id: account.id, name: account.name },
        approvedAt: w.now().toISOString(),
      },
    });
    const link = await w.send('PA1', 'get', `${pathOf()}/${id}/link`);
    expect(link.status, link.text).toBe(200);
    const file = await fetch((link.body as { url: string }).url);
    expect(sha(new Uint8Array(await file.arrayBuffer()))).toBe(sha(FILE));
  });

  it('TC-R1-131-16 another super admin approves; the old public PDF is replaced', async () => {
    const w = world();
    const first = await waiting(w);
    expectError(await act(w, 'SA1', first, 'approve'), 403, 'approver_is_uploader');
    expectError(await act(w, 'SA2', 'a'.repeat(26), 'approve'), 404, 'upload_not_found');
    const done = await act(w, 'SA2', first, 'approve');
    expect(done.body).toEqual({ driveCode: CODE, uploadId: first, state: 'public' });
    expectError(await act(w, 'SA2', first, 'approve'), 409, 'official_pdf_changed');
    const second = await waiting(w);
    expect(await stateOf(w, first)).toBe('public');
    expect((await act(w, 'SA2', second, 'approve')).status).toBe(200);
    expect(await stateOf(w, first)).toBe('replaced');
    const events = await w.auditEvents('official_pdf.approved');
    expect(events).toHaveLength(2);
    expect(events[1]).toMatchObject({
      actor_id: w.account('SA2').account.id,
      new_value: { state: 'public', replaced: first },
    });
  });

  it('TC-R1-131-17 2 approvals at the same time: 1 change', async () => {
    const w = world();
    const id = await waiting(w);
    const both = await Promise.all([act(w, 'SA2', id, 'approve'), act(w, 'SA3', id, 'approve')]);
    expect(both.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await w.auditEvents('official_pdf.approved')).toHaveLength(1);
  });

  it('TC-R1-131-17 an approve and a remove at the same time: 1 change', async () => {
    const w = world();
    const id = await waiting(w);
    const body = { reason: 'Wrong file', state: 'waiting' };
    const [approved, removed] = await Promise.all([
      act(w, 'SA2', id, 'approve'),
      act(w, 'SA3', id, 'remove', body),
    ]);
    expect([approved.status, removed.status].sort()).toEqual([200, 409]);
    expect(await stateOf(w, id)).toBe(approved.status === 200 ? 'public' : 'removed');
  });

  it('TC-R1-131-18 the page from before the approval cannot remove the public PDF', async () => {
    const w = world();
    const id = await waiting(w);
    expect((await act(w, 'SA2', id, 'approve')).status).toBe(200);
    const reason = 'Wrong file';
    const old = await act(w, 'SA3', id, 'remove', { reason, state: 'waiting' });
    expectError(old, 409, 'official_pdf_changed');
    expect(await stateOf(w, id)).toBe('public');
    expect(await w.auditEvents('official_pdf.removed')).toEqual([]);
    for (const state of [undefined, null, 'removed', 1]) {
      expect((await act(w, 'SA3', id, 'remove', { reason, state })).status).toBe(400);
    }
    expect((await act(w, 'SA3', id, 'remove', { reason, state: 'public' })).status).toBe(200);
    expect(await w.auditEvents('official_pdf.removed')).toMatchObject([
      {
        actor_id: w.account('SA3').account.id,
        reason,
        old_value: { state: 'public' },
        new_value: { state: 'removed' },
      },
    ]);
  });

  it('TC-R1-131-18 a removal needs a reason', async () => {
    const w = world();
    const id = await waiting(w);
    for (const [body, code] of [
      [{}, 'reason_required'],
      [{ reason: '  ' }, 'reason_required'],
      [{ reason: 'x'.repeat(1001) }, 'reason_too_long'],
    ] as const) {
      expectError(await act(w, 'SA2', id, 'remove', { ...body, state: 'waiting' }), 422, code);
    }
    expect(await stateOf(w, id)).toBe('waiting');
    const res = await act(w, 'SA2', id, 'remove', { reason: 'Wrong file', state: 'waiting' });
    expect(res.body).toEqual({ driveCode: CODE, uploadId: id, state: 'removed' });
    expectError(
      await act(w, 'SA2', id, 'remove', { reason: 'x', state: 'waiting' }),
      409,
      'official_pdf_changed',
    );
    expect(await w.auditEvents('official_pdf.removed')).toMatchObject([
      { reason: 'Wrong file', old_value: { state: 'waiting' } },
    ]);
    const state = await w.send('SA1', 'get', pathOf());
    expect(state.body).toMatchObject({
      waiting: null,
      removed: {
        uploadId: id,
        reason: 'Wrong file',
        removedBy: { name: w.account('SA2').account.name },
      },
    });
    // The file of a removed PDF has no link.
    const link = await w.send('SA1', 'get', `${pathOf()}/${id}/link`);
    expectError(link, 404, 'upload_not_found');
  });

  it('TC-R1-131-19 the store or the database does not answer', async () => {
    const w = world();
    const id = await put(w);
    await objects.stopServer();
    try {
      const res = await act(w, 'SA1', id, 'confirm');
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({ error: 'storage_unavailable' });
    } finally {
      await objects.startServer();
    }
    expect(await stateOf(w, id)).toBe('pending');
    await w.central((c) => c.query('revoke select on drive_official_pdf from prb_admin'));
    try {
      const res = await w.send('SA1', 'get', pathOf());
      expect(res.status).toBe(500);
      expect(res.text).not.toMatch(/permission|drive_official_pdf/);
    } finally {
      await w.central((c) => c.query('grant select on drive_official_pdf to prb_admin'));
    }
  });
});
