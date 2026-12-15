// The 3 upload calls of the browser to the candidate group C, and the PUT to the storage.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  confirmUpload,
  loadFileLink,
  requestUploadLink,
  saveDeclaration,
} from '../lib/candidate-api.client.js';
import { putFile } from '../components/apply/upload/put.js';
import { draftView } from './apply-fixtures.js';

const CODE = 'wbp_cons_2024';
const BODY = { slot: 'photo', contentType: 'image/jpeg', sizeBytes: 20000, sha256: 'abc=' };
const LINK = {
  uploadId: 'u1',
  slot: 'photo',
  method: 'PUT',
  url: 'https://store.example/x',
  headers: { 'content-type': 'image/jpeg' },
  expiresAt: '2026-12-11T10:00:00.000Z',
};

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('requestUploadLink', () => {
  it('TC-R1-15-58 (api) 201 gives the link; the request is a JSON POST with the session cookie', async () => {
    fetchMock.mockResolvedValueOnce(answer(201, { ...LINK, requestId: 'r' }));
    expect(await requestUploadLink(CODE, BODY)).toStrictEqual({
      status: 'ok',
      link: { ...LINK },
    });
    expect(fetchMock).toHaveBeenCalledWith(`/candidate/v1/drives/${CODE}/application/files`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(BODY),
      credentials: 'same-origin',
      cache: 'no-store',
    });
  });

  it('TC-R1-15-58 (api) each status maps to its result', async () => {
    const call = async (status: number, body: unknown) => {
      fetchMock.mockResolvedValueOnce(answer(status, body));
      return requestUploadLink(CODE, BODY);
    };
    expect(
      await call(422, { error: 'file_invalid', code: 'too_small', params: { minBytes: 1 } }),
    ).toStrictEqual({ status: 'invalid', code: 'too_small', params: { minBytes: 1 } });
    for (const code of [
      'drive_not_open',
      'document_not_needed',
      'too_many_uploads',
      'slot_not_found',
    ]) {
      const status = code === 'too_many_uploads' ? 429 : code === 'slot_not_found' ? 404 : 409;
      expect(await call(status, { error: code })).toStrictEqual({ status: 'refused', code });
    }
    expect(await call(401, { error: 'unauthorized' })).toStrictEqual({ status: 'unauthorized' });
    expect(await call(503, { error: 'storage_unavailable' })).toStrictEqual({
      status: 'unavailable',
    });
    expect(await call(503, { error: 'drive_unavailable' })).toStrictEqual({
      status: 'unavailable',
    });
    expect(await call(500, { error: 'internal_error' })).toStrictEqual({ status: 'failed' });
    expect(await call(409, { error: 'other' })).toStrictEqual({ status: 'failed' });
  });

  it('TC-R1-15-58 (api) a body of another shape gives failed; a network error gives network', async () => {
    fetchMock.mockResolvedValueOnce(answer(201, { uploadId: 1 }));
    expect(await requestUploadLink(CODE, BODY)).toStrictEqual({ status: 'failed' });
    fetchMock.mockResolvedValueOnce(answer(201, { ...LINK, method: 'POST' }));
    expect(await requestUploadLink(CODE, BODY)).toStrictEqual({ status: 'failed' });
    fetchMock.mockResolvedValueOnce(answer(422, { error: 'file_invalid', code: 1 }));
    expect(await requestUploadLink(CODE, BODY)).toStrictEqual({ status: 'failed' });
    fetchMock.mockResolvedValueOnce(new Response('not json', { status: 201 }));
    expect(await requestUploadLink(CODE, BODY)).toStrictEqual({ status: 'failed' });
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    expect(await requestUploadLink(CODE, BODY)).toStrictEqual({ status: 'network' });
  });
});

describe('confirmUpload', () => {
  const PATH = `/candidate/v1/drives/${CODE}/application/files/u%201/confirm`;

  it('TC-R1-15-58 (api) 200 gives the view; the body has the version', async () => {
    const view = draftView();
    fetchMock.mockResolvedValueOnce(answer(200, view));
    expect(await confirmUpload(CODE, 'u 1', 3)).toStrictEqual({ status: 'ok', view });
    expect(fetchMock).toHaveBeenCalledWith(PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"version":3}',
      credentials: 'same-origin',
      cache: 'no-store',
    });
  });

  it('TC-R1-15-58 (api) each status maps to its result', async () => {
    const call = async (status: number, body: unknown) => {
      fetchMock.mockResolvedValueOnce(answer(status, body));
      return confirmUpload(CODE, 'u1', 1);
    };
    expect(
      await call(422, { error: 'file_invalid', code: 'wrong_type', params: { expected: 'x' } }),
    ).toStrictEqual({ status: 'invalid', code: 'wrong_type', params: { expected: 'x' } });
    for (const code of ['draft_changed', 'drive_not_open', 'upload_expired']) {
      expect(await call(409, { error: code })).toStrictEqual({ status: 'refused', code });
    }
    expect(await call(401, { error: 'unauthorized' })).toStrictEqual({ status: 'unauthorized' });
    expect(await call(503, { error: 'storage_unavailable' })).toStrictEqual({
      status: 'unavailable',
    });
    expect(await call(500, {})).toStrictEqual({ status: 'failed' });
    expect(await call(200, { version: 0 })).toStrictEqual({ status: 'failed' });
  });

  it('TC-R1-15-58 (api) a network error gives network; a body that is not JSON gives failed', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    expect(await confirmUpload(CODE, 'u1', 1)).toStrictEqual({ status: 'network' });
    fetchMock.mockResolvedValueOnce(new Response('not json', { status: 200 }));
    expect(await confirmUpload(CODE, 'u1', 1)).toStrictEqual({ status: 'failed' });
  });
});

describe('saveDeclaration', () => {
  const PATH = `/candidate/v1/drives/${CODE}/application/declarations/photo`;
  const DECLARATION = {
    version: 6,
    textVersion: 1,
    lang: 'en' as 'en' | 'bn',
    ticked: true,
  };

  it('TC-R1-60-22 (api) saveDeclaration sends 1 PUT and reads each answer', async () => {
    const view = draftView(CODE, { version: 7 });
    fetchMock.mockResolvedValueOnce(answer(200, view));
    expect(await saveDeclaration(CODE, 'photo', DECLARATION)).toStrictEqual({
      status: 'ok',
      view,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(PATH, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: '{"version":6,"textVersion":1,"lang":"en","ticked":true}',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    // Exactly the 4 keys, also when the caller gives more.
    fetchMock.mockResolvedValueOnce(answer(200, view));
    const more = { ...DECLARATION, ticked: false, lang: 'bn' as const, extra: 1 };
    await saveDeclaration(CODE, 'signature', more);
    const [url, init] = fetchMock.mock.calls[1] ?? [];
    expect(url).toBe(`/candidate/v1/drives/${CODE}/application/declarations/signature`);
    expect(JSON.parse(init?.body as string)).toStrictEqual({
      version: 6,
      textVersion: 1,
      lang: 'bn',
      ticked: false,
    });

    const call = async (status: number, body: unknown) => {
      fetchMock.mockResolvedValueOnce(answer(status, body));
      return saveDeclaration(CODE, 'photo', DECLARATION);
    };
    expect(await call(200, {})).toStrictEqual({ status: 'failed' });
    for (const code of ['draft_changed', 'declaration_outdated', 'drive_not_open']) {
      expect(await call(409, { error: code, requestId: 'r' })).toStrictEqual({
        status: 'refused',
        code,
      });
    }
    expect(await call(409, { error: 'other' })).toStrictEqual({ status: 'failed' });
    // 409 profile_incomplete (lead review): the missing sections, as the save of a section.
    expect(
      await call(409, {
        error: 'profile_incomplete',
        missingSections: ['address'],
        requestId: 'r',
      }),
    ).toStrictEqual({ status: 'profile_incomplete', missingSections: ['address'] });
    expect(await call(401, { error: 'unauthorized' })).toStrictEqual({ status: 'unauthorized' });
    expect(await call(503, { error: 'drive_unavailable' })).toStrictEqual({ status: 'failed' });
    expect(await call(500, { error: 'internal_error' })).toStrictEqual({ status: 'failed' });
    expect(await call(404, { error: 'declaration_not_found' })).toStrictEqual({
      status: 'failed',
    });
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    expect(await saveDeclaration(CODE, 'photo', DECLARATION)).toStrictEqual({ status: 'failed' });
    fetchMock.mockResolvedValueOnce(new Response('not json', { status: 200 }));
    expect(await saveDeclaration(CODE, 'photo', DECLARATION)).toStrictEqual({ status: 'failed' });
  });
});

describe('loadFileLink', () => {
  it('TC-R1-15-58 (api) 200 gives the url; 404, another body and an error give undefined', async () => {
    fetchMock.mockResolvedValueOnce(
      answer(200, { slot: 'photo', url: 'https://s/x', expiresAt: 'e' }),
    );
    expect(await loadFileLink(CODE, 'document.msp_cert')).toBe('https://s/x');
    expect(fetchMock).toHaveBeenCalledWith(
      `/candidate/v1/drives/${CODE}/application/files/document.msp_cert/link`,
      { credentials: 'same-origin', cache: 'no-store' },
    );
    fetchMock.mockResolvedValueOnce(answer(404, { error: 'file_not_found' }));
    expect(await loadFileLink(CODE, 'photo')).toBeUndefined();
    fetchMock.mockResolvedValueOnce(answer(200, { slot: 'photo' }));
    expect(await loadFileLink(CODE, 'photo')).toBeUndefined();
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    expect(await loadFileLink(CODE, 'photo')).toBeUndefined();
  });
});

type Listener = (event: { lengthComputable?: boolean; loaded?: number; total?: number }) => void;

/** A fake XMLHttpRequest of the PUT. */
class FakeXhr {
  static last: FakeXhr | undefined;
  status = 0;
  method = '';
  url = '';
  sent: unknown = undefined;
  headers: Record<string, string> = {};
  aborted = false;
  timeout = 0;
  listeners: Record<string, Listener> = {};
  upload = {
    listeners: {} as Record<string, Listener>,
    addEventListener: (n: string, l: Listener) => {
      this.upload.listeners[n] = l;
    },
  };
  constructor() {
    FakeXhr.last = this;
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  addEventListener(name: string, listener: Listener) {
    this.listeners[name] = listener;
  }
  send(body: unknown) {
    this.sent = body;
  }
  abort() {
    this.aborted = true;
    this.listeners.abort?.({});
  }
}

describe('putFile', () => {
  beforeEach(() => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr);
  });

  const link = LINK as unknown as Parameters<typeof putFile>[0];
  const blob = new Blob([new Uint8Array(10)]);

  it('TC-R1-15-58 (put) sends the blob with the headers, reports progress, and gives ok for 200', async () => {
    const progress: number[] = [];
    const promise = putFile(link, blob, (p) => progress.push(p), new AbortController().signal);
    const xhr = FakeXhr.last as FakeXhr;
    expect(xhr.method).toBe('PUT');
    expect(xhr.url).toBe(LINK.url);
    expect(xhr.headers).toStrictEqual({ 'content-type': 'image/jpeg' });
    expect(xhr.timeout).toBe(120000);
    expect(xhr.sent).toBe(blob);
    xhr.upload.listeners.progress?.({ lengthComputable: true, loaded: 5, total: 10 });
    xhr.upload.listeners.progress?.({ lengthComputable: false });
    xhr.status = 200;
    xhr.listeners.load?.({});
    expect(await promise).toBe('ok');
    expect(progress).toStrictEqual([50, 100]);
  });

  it('TC-R1-15-58 (put) Content-Length is not set; Content-Type and the checksum are', () => {
    const full = {
      ...LINK,
      headers: {
        'Content-Type': 'image/jpeg',
        'Content-Length': '10',
        'content-length': '10',
        'x-amz-checksum-sha256': 'abc=',
      },
    } as unknown as Parameters<typeof putFile>[0];
    void putFile(full, blob, () => undefined, new AbortController().signal);
    expect(FakeXhr.last?.headers).toStrictEqual({
      'Content-Type': 'image/jpeg',
      'x-amz-checksum-sha256': 'abc=',
    });
  });

  it('TC-R1-15-58 (put) a timeout gives failed', async () => {
    const promise = putFile(link, blob, () => undefined, new AbortController().signal);
    FakeXhr.last?.listeners.timeout?.({});
    expect(await promise).toBe('failed');
  });

  it('TC-R1-15-58 (put) another status, an error and an abort give failed', async () => {
    const run = async (event: 'load' | 'error' | 'abort', status = 0) => {
      const promise = putFile(link, blob, () => undefined, new AbortController().signal);
      const xhr = FakeXhr.last as FakeXhr;
      xhr.status = status;
      xhr.listeners[event]?.({});
      return promise;
    };
    expect(await run('load', 403)).toBe('failed');
    expect(await run('error')).toBe('failed');
    expect(await run('abort')).toBe('failed');
    const controller = new AbortController();
    const promise = putFile(link, blob, () => undefined, controller.signal);
    controller.abort();
    expect(await promise).toBe('failed');
    expect(FakeXhr.last?.aborted).toBe(true);
    expect(await putFile(link, blob, () => undefined, controller.signal)).toBe('failed');
  });
});
