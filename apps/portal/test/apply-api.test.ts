// The calls of the application page to the candidate group C (R1-14): the server read of the draft,
// the start of a draft and the save of a section in the browser.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveDraftSection, startDraft } from '../lib/candidate-api.client.js';
import { loadDraft } from '../lib/candidate-api.server.js';
import { draftView } from './apply-fixtures.js';

const TOKEN = 'a'.repeat(43);
const CODE = 'wbp_cons_2024';

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('the server read of the draft', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv('CANDIDATE_API_URL', 'http://127.0.0.1:3104');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('TC-R1-14-61 (api) no session gives unauthorized and calls nothing', async () => {
    expect(await loadDraft(undefined, CODE)).toStrictEqual({ status: 'unauthorized' });
    expect(await loadDraft('', CODE)).toStrictEqual({ status: 'unauthorized' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('TC-R1-14-61 (api) 200 gives the view; only the session cookie is sent, with no-store', async () => {
    const view = draftView();
    fetchMock.mockResolvedValueOnce(answer(200, view));
    expect(await loadDraft(TOKEN, CODE)).toStrictEqual({ status: 'ok', value: view });
    expect(fetchMock).toHaveBeenCalledWith(
      `http://127.0.0.1:3104/candidate/v1/drives/${CODE}/application`,
      {
        headers: { cookie: `__Host-prb_session=${TOKEN}` },
        cache: 'no-store',
        signal: expect.any(AbortSignal) as AbortSignal,
      },
    );
  });

  it('TC-R1-14-61 (api) 401 gives unauthorized; the 2 bodies of 404 give their status', async () => {
    fetchMock.mockResolvedValueOnce(answer(401, { error: 'unauthorized', requestId: 'r' }));
    expect(await loadDraft(TOKEN, CODE)).toStrictEqual({ status: 'unauthorized' });
    fetchMock.mockResolvedValueOnce(answer(404, { error: 'drive_not_found', requestId: 'r' }));
    expect(await loadDraft(TOKEN, CODE)).toStrictEqual({ status: 'drive_not_found' });
    fetchMock.mockResolvedValueOnce(answer(404, { error: 'draft_not_found', requestId: 'r' }));
    expect(await loadDraft(TOKEN, CODE)).toStrictEqual({ status: 'draft_not_found' });
  });

  it('R1-14 review: 503 drive_unavailable gives unavailable; another 503 throws', async () => {
    fetchMock.mockResolvedValueOnce(answer(503, { error: 'drive_unavailable', requestId: 'r' }));
    expect(await loadDraft(TOKEN, CODE)).toStrictEqual({ status: 'unavailable' });
    fetchMock.mockResolvedValueOnce(answer(503, { error: 'internal_error', requestId: 'r' }));
    await expect(loadDraft(TOKEN, CODE)).rejects.toThrow('candidate_api_503');
  });

  it('TC-R1-14-61 (api) each other status, another 404 body and an answer of another shape throw', async () => {
    fetchMock.mockResolvedValueOnce(answer(500, { error: 'internal_error', requestId: 'r' }));
    await expect(loadDraft(TOKEN, CODE)).rejects.toThrow('candidate_api_500');
    fetchMock.mockResolvedValueOnce(answer(409, { error: 'draft_changed', requestId: 'r' }));
    await expect(loadDraft(TOKEN, CODE)).rejects.toThrow('candidate_api_409');
    fetchMock.mockResolvedValueOnce(answer(404, { error: 'not_found', requestId: 'r' }));
    await expect(loadDraft(TOKEN, CODE)).rejects.toThrow('candidate_api_404');
    fetchMock.mockResolvedValueOnce(answer(200, { ...draftView(), version: 0 }));
    await expect(loadDraft(TOKEN, CODE)).rejects.toThrow('candidate_api_bad_answer');
    fetchMock.mockResolvedValueOnce(answer(200, { ...draftView(), form: { sections: 1 } }));
    await expect(loadDraft(TOKEN, CODE)).rejects.toThrow('candidate_api_bad_answer');
  });

  it('TC-R1-14-62 (api) (gate) 409 profile_incomplete gives its status with the missing sections', async () => {
    fetchMock.mockResolvedValueOnce(
      answer(409, { error: 'profile_incomplete', missingSections: ['address'], requestId: 'r' }),
    );
    expect(await loadDraft(TOKEN, CODE)).toStrictEqual({
      status: 'profile_incomplete',
      missingSections: ['address'],
    });
    // A section name that is not known is not kept.
    fetchMock.mockResolvedValueOnce(
      answer(409, {
        error: 'profile_incomplete',
        missingSections: ['personal', 'x', 1],
        requestId: 'r',
      }),
    );
    expect(await loadDraft(TOKEN, CODE)).toStrictEqual({
      status: 'profile_incomplete',
      missingSections: ['personal'],
    });
    fetchMock.mockResolvedValueOnce(answer(409, { error: 'profile_incomplete', requestId: 'r' }));
    expect(await loadDraft(TOKEN, CODE)).toStrictEqual({
      status: 'profile_incomplete',
      missingSections: [],
    });
  });
});

interface Call {
  url: string;
  init: RequestInit | undefined;
}

// fetch answers with the status and the JSON body; each call is recorded.
function answerAll(status: number, body: unknown): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(answer(status, body));
  });
  return calls;
}

describe('the start of a draft in the browser', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('TC-R1-14-61 (api) startDraft sends 1 POST with the body {} to the same origin', async () => {
    const calls = answerAll(201, draftView());
    await expect(startDraft(CODE)).resolves.toStrictEqual({
      status: 'started',
      step: 'personal',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`/candidate/v1/drives/${CODE}/application`);
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.init?.body).toBe('{}');
    expect(new Headers(calls[0]?.init?.headers).get('content-type')).toBe('application/json');
    expect(calls[0]?.init?.credentials).toBe('same-origin');
    expect(calls[0]?.init?.cache).toBe('no-store');
  });

  it('TC-R1-14-61 (api) the 5 results of startDraft', async () => {
    answerAll(200, draftView());
    await expect(startDraft(CODE)).resolves.toStrictEqual({
      status: 'started',
      step: 'personal',
    });
    for (const code of ['drive_not_open', 'profile_incomplete', 'not_eligible'] as const) {
      answerAll(409, { error: code, requestId: 'r' });
      await expect(startDraft(CODE)).resolves.toStrictEqual({ status: 'refused', code });
    }
    answerAll(401, { error: 'unauthorized', requestId: 'r' });
    await expect(startDraft(CODE)).resolves.toStrictEqual({ status: 'unauthorized' });
    answerAll(503, { error: 'drive_unavailable', requestId: 'r' });
    await expect(startDraft(CODE)).resolves.toStrictEqual({ status: 'unavailable' });
    for (const [status, error] of [
      [409, 'draft_changed'],
      [400, 'bad_request'],
      [403, 'forbidden'],
      [404, 'drive_not_found'],
      [500, 'internal_error'],
    ] as const) {
      answerAll(status, { error, requestId: 'r' });
      await expect(startDraft(CODE)).resolves.toStrictEqual({ status: 'failed' });
    }
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network')));
    await expect(startDraft(CODE)).resolves.toStrictEqual({ status: 'failed' });
  });

  it('TC-R1-59-03 (api) startDraft gives the first section of the view', async () => {
    for (const status of [201, 200]) {
      answerAll(status, draftView());
      await expect(startDraft(CODE), String(status)).resolves.toStrictEqual({
        status: 'started',
        step: 'personal',
      });
    }
    answerAll(201, {});
    await expect(startDraft(CODE)).resolves.toStrictEqual({
      status: 'started',
      step: null,
    });
  });

  it('TC-R1-59-55 (api) (review) a 200 gives the first step that is not complete', async () => {
    const ids = draftView().form.sections.map((section) => section.id);
    const done = (count: number) =>
      draftView(CODE, {
        sections: ids.map((id, index) => ({
          id,
          state: index < count ? ('complete' as const) : ('not_started' as const),
        })),
      });
    // The draft already exists (a second tab): the first section that is not complete.
    answerAll(200, done(1));
    await expect(startDraft(CODE)).resolves.toStrictEqual({ status: 'started', step: ids[1] });
    // Each section is complete: the upload step.
    answerAll(200, done(ids.length));
    await expect(startDraft(CODE)).resolves.toStrictEqual({ status: 'started', step: 'uploads' });
    // A 201 is a new draft: step 1.
    answerAll(201, done(1));
    await expect(startDraft(CODE)).resolves.toStrictEqual({ status: 'started', step: ids[0] });
  });
});

describe('the save of a section in the browser', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('TC-R1-59-35 (api) (review) a 413 gives too_large, as 422 draft_too_large', async () => {
    for (const body of [{ error: 'payload_too_large', requestId: 'r' }, {}, 'too large']) {
      answerAll(413, body);
      await expect(
        saveDraftSection(CODE, 'service', { version: 2, values: {} }),
      ).resolves.toStrictEqual({ status: 'too_large' });
    }
  });

  const BODY = { version: 2, values: { service_group: 'N', nco: false, msp: false } };

  it('TC-R1-14-58 (api) saveDraftSection sends 1 PUT with exactly the version and the values', async () => {
    const view = draftView(CODE, { version: 3 });
    const calls = answerAll(200, view);
    await expect(saveDraftSection(CODE, 'service', BODY)).resolves.toStrictEqual({
      status: 'saved',
      view,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`/candidate/v1/drives/${CODE}/application/sections/service`);
    expect(calls[0]?.init?.method).toBe('PUT');
    expect(JSON.parse(calls[0]?.init?.body as string)).toStrictEqual(BODY);
    expect(new Headers(calls[0]?.init?.headers).get('content-type')).toBe('application/json');
    expect(calls[0]?.init?.credentials).toBe('same-origin');
    expect(calls[0]?.init?.cache).toBe('no-store');
  });

  it('TC-R1-14-65 (api) the results of saveDraftSection', async () => {
    const fields = [
      { path: 'values.service_years', fieldId: 'service_years', code: 'above_max', params: {} },
    ];
    answerAll(422, { error: 'draft_invalid', fields, requestId: 'r' });
    await expect(saveDraftSection(CODE, 'service', BODY)).resolves.toStrictEqual({
      status: 'invalid',
      fields,
    });
    answerAll(409, { error: 'draft_changed', requestId: 'r' });
    await expect(saveDraftSection(CODE, 'service', BODY)).resolves.toStrictEqual({
      status: 'changed',
    });
    answerAll(409, { error: 'drive_not_open', requestId: 'r' });
    await expect(saveDraftSection(CODE, 'service', BODY)).resolves.toStrictEqual({
      status: 'closed',
    });
    answerAll(409, { error: 'profile_incomplete', missingSections: ['address'], requestId: 'r' });
    await expect(saveDraftSection(CODE, 'service', BODY)).resolves.toStrictEqual({
      status: 'profile_incomplete',
      missingSections: ['address'],
    });
    answerAll(401, { error: 'unauthorized', requestId: 'r' });
    await expect(saveDraftSection(CODE, 'service', BODY)).resolves.toStrictEqual({
      status: 'unauthorized',
    });
    answerAll(503, { error: 'drive_unavailable', requestId: 'r' });
    await expect(saveDraftSection(CODE, 'service', BODY)).resolves.toStrictEqual({
      status: 'unavailable',
    });
    // R1-14 review: the draft would be larger than its size limit.
    answerAll(422, { error: 'draft_too_large', requestId: 'r' });
    await expect(saveDraftSection(CODE, 'service', BODY)).resolves.toStrictEqual({
      status: 'too_large',
    });
    for (const [status, body] of [
      [200, { ...draftView(), version: 0 }],
      [422, { error: 'draft_invalid', requestId: 'r' }],
      [422, { error: 'draft_invalid', fields: [{ fieldId: 1 }], requestId: 'r' }],
      [404, { error: 'draft_not_found', requestId: 'r' }],
      [500, { error: 'internal_error', requestId: 'r' }],
    ] as const) {
      answerAll(status, body);
      await expect(saveDraftSection(CODE, 'service', BODY), String(status)).resolves.toStrictEqual({
        status: 'failed',
      });
    }
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network')));
    await expect(saveDraftSection(CODE, 'service', BODY)).resolves.toStrictEqual({
      status: 'failed',
    });
  });
});
