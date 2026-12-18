// @vitest-environment jsdom
// R1-22 (plan Task 8): the calls of the edit page to the 4 edit routes of the API (contract of plan
// Task 6), the parse of the EditView, and the branch ?section=edit of the application page. The
// values are invented.
import type { DraftView } from '@prb/application/form';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { draftView } from './apply-fixtures.js';

const cookieJar = vi.hoisted((): { token: string | undefined } => ({ token: 'a'.repeat(43) }));
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        name === '__Host-prb_session' && cookieJar.token !== undefined
          ? { name, value: cookieJar.token }
          : undefined,
    }),
}));
const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
  useRouter: () => router,
}));

const { requestEditOtp, verifyEditOtp, saveEdit } = await import('../lib/candidate-api.client.js');
const { loadApplicationEdit } = await import('../lib/candidate-api.server.js');
const { parseEditView } = await import('../lib/edit-view.js');
const { applyPage } = await import('../components/apply/ApplyScreen.js');

const TOKEN = 'a'.repeat(43);
const CODE = 'wbp_cons_2024';
const PATH = `/candidate/v1/drives/${CODE}/application`;

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function submitted(): DraftView {
  return {
    ...draftView(CODE),
    state: 'submitted',
    applicationNo: 'TE24000001',
    submittedAt: '2024-03-10T06:30:00.000Z',
    paymentState: 'not_required',
    place: 'Barasat',
  };
}

function editBody(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    applicationNo: 'TE24000001',
    version: 1,
    window: 'open',
    held: false,
    cancelled: false,
    editsUsed: 0,
    editsLeft: 1,
    opensAt: '2024-04-08T00:00:00+05:30',
    closesAt: '2024-04-14T23:59:59+05:30',
    maxEdits: 1,
    fields: ['category', 'class_x_year'],
    categoryChanges: [{ from: 'G', to: ['O'] }],
    view: submitted(),
    ...changes,
  };
}

const fetchMock = vi.fn<typeof fetch>();

/** The URL of the first argument of fetch. */
function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

beforeEach(() => {
  vi.stubEnv('CANDIDATE_API_URL', 'http://127.0.0.1:3104');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  cookieJar.token = TOKEN;
});

describe('the parse of the EditView', () => {
  it('R1-22 P22 g an EditView of the contract parses; another shape gives null', () => {
    const body = editBody();
    expect(parseEditView(body)).toStrictEqual(body);
    const none = editBody({
      window: 'none',
      editsLeft: 0,
      opensAt: undefined,
      closesAt: undefined,
      maxEdits: undefined,
      fields: undefined,
      categoryChanges: undefined,
    });
    expect(parseEditView(JSON.parse(JSON.stringify(none)))?.window).toBe('none');
    for (const bad of [
      null,
      [],
      editBody({ version: 0 }),
      editBody({ window: 'later' }),
      editBody({ held: 'no' }),
      editBody({ cancelled: 'no' }),
      editBody({ editsLeft: -1 }),
      editBody({ fields: [1] }),
      editBody({ categoryChanges: [{ from: 'G' }] }),
      editBody({ closesAt: 5 }),
      editBody({ view: {} }),
    ]) {
      expect(parseEditView(bad)).toBeNull();
    }
  });
});

describe('the server read of the EditView', () => {
  it('R1-22 P22 h GET edit: the view, the refusals, and only the session cookie', async () => {
    expect(await loadApplicationEdit(undefined, CODE)).toStrictEqual({ status: 'unauthorized' });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(answer(200, editBody()));
    expect(await loadApplicationEdit(TOKEN, CODE)).toStrictEqual({
      status: 'ok',
      value: editBody(),
    });
    expect(fetchMock).toHaveBeenCalledWith(`http://127.0.0.1:3104${PATH}/edit`, {
      headers: { cookie: `__Host-prb_session=${TOKEN}` },
      cache: 'no-store',
      signal: expect.any(AbortSignal) as AbortSignal,
    });
    const cases: [number, unknown, unknown][] = [
      [401, { error: 'unauthorized' }, { status: 'unauthorized' }],
      [404, { error: 'drive_not_found' }, { status: 'drive_not_found' }],
      [404, { error: 'application_not_found' }, { status: 'not_editable' }],
      [409, { error: 'application_not_submitted' }, { status: 'not_editable' }],
      [503, { error: 'drive_unavailable' }, { status: 'unavailable' }],
    ];
    for (const [status, body, result] of cases) {
      fetchMock.mockResolvedValueOnce(answer(status, body));
      expect(await loadApplicationEdit(TOKEN, CODE)).toStrictEqual(result);
    }
    fetchMock.mockResolvedValueOnce(answer(500, { error: 'internal' }));
    await expect(loadApplicationEdit(TOKEN, CODE)).rejects.toThrow('candidate_api_500');
    fetchMock.mockResolvedValueOnce(answer(200, { applicationNo: 'TE24000001' }));
    await expect(loadApplicationEdit(TOKEN, CODE)).rejects.toThrow('candidate_api_bad_answer');
  });
});

describe('the browser calls of the edit', () => {
  it('R1-22 P22 i Send OTP, verify and save: the paths, the bodies and the answers', async () => {
    fetchMock.mockResolvedValueOnce(answer(202, { expiresInSeconds: 600, resendAfterSeconds: 60 }));
    expect(await requestEditOtp(CODE)).toStrictEqual({
      ok: true,
      value: { expiresInSeconds: 600, resendAfterSeconds: 60 },
    });
    expect(fetchMock).toHaveBeenLastCalledWith(`${PATH}/edit/otp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    // Owner answer Q5 (b): the code of each channel is verified with its channel.
    fetchMock.mockResolvedValueOnce(answer(200, { verificationToken: 'tok-1' }));
    expect(await verifyEditOtp(CODE, 'sms', '135790')).toStrictEqual({
      ok: true,
      value: { verificationToken: 'tok-1' },
    });
    expect(fetchMock.mock.lastCall?.[0]).toBe(`${PATH}/edit/otp/verify`);
    expect(fetchMock.mock.lastCall?.[1]?.body).toBe('{"channel":"sms","code":"135790"}');
    fetchMock.mockResolvedValueOnce(answer(200, { verificationToken: 'tok-2' }));
    expect(await verifyEditOtp(CODE, 'email', '246802')).toStrictEqual({
      ok: true,
      value: { verificationToken: 'tok-2' },
    });
    expect(fetchMock.mock.lastCall?.[1]?.body).toBe('{"channel":"email","code":"246802"}');
    fetchMock.mockResolvedValueOnce(answer(200, editBody({ version: 2 })));
    const saved = await saveEdit(CODE, {
      version: 1,
      changes: { class_x_year: 2012 },
      smsToken: 'tok-1',
      emailToken: 'tok-2',
    });
    expect(saved.ok && saved.value.version).toBe(2);
    expect(fetchMock.mock.lastCall?.[0]).toBe(`${PATH}/edit`);
    expect(fetchMock.mock.lastCall?.[1]?.body).toBe(
      '{"version":1,"changes":{"class_x_year":2012},"smsToken":"tok-1","emailToken":"tok-2"}',
    );
  });

  it('R1-22 P22 i a refusal gives its status and code; draft_invalid gives its issues', async () => {
    fetchMock.mockResolvedValueOnce(
      answer(429, { error: 'too_many_requests', retryAfterSeconds: 30 }),
    );
    expect(await requestEditOtp(CODE)).toStrictEqual({
      ok: false,
      answer: { status: 429, code: 'too_many_requests' },
      issues: [],
    });
    const issue = {
      path: 'values.class_x_year',
      fieldId: 'class_x_year',
      code: 'below_min',
      params: { min: 1970 },
    };
    fetchMock.mockResolvedValueOnce(answer(422, { error: 'draft_invalid', fields: [issue] }));
    expect(
      await saveEdit(CODE, {
        version: 1,
        changes: { class_x_year: 1969 },
        smsToken: 't',
        emailToken: 'u',
      }),
    ).toStrictEqual({ ok: false, answer: { status: 422, code: 'draft_invalid' }, issues: [issue] });
    // A success status with a body of another shape is a failure (500), not a cast.
    fetchMock.mockResolvedValueOnce(answer(200, { token: 'x' }));
    expect(await verifyEditOtp(CODE, 'sms', '135790')).toStrictEqual({
      ok: false,
      answer: { status: 500, code: null },
      issues: [],
    });
    fetchMock.mockResolvedValueOnce(new Response('not json', { status: 503 }));
    expect(await requestEditOtp(CODE)).toStrictEqual({
      ok: false,
      answer: { status: 503, code: null },
      issues: [],
    });
    fetchMock.mockRejectedValueOnce(new TypeError('network'));
    expect(await requestEditOtp(CODE)).toStrictEqual({
      ok: false,
      answer: { network: true },
      issues: [],
    });
  });
});

describe('the branch ?section=edit of the application page', () => {
  it('R1-22 P22 j a submitted application with section=edit shows the edit page; other answers fall back', async () => {
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url.endsWith('/application/edit')) return Promise.resolve(answer(200, editBody()));
      return Promise.resolve(answer(200, submitted()));
    });
    const page = render(await applyPage('en', CODE, 'edit'));
    expect(page.container.querySelectorAll('h1')).toHaveLength(1);
    expect(page.container.querySelector('h2#rb-edit-title')?.textContent).toBe(
      'Edit your application',
    );
    cleanup();

    // The API does not edit the application: the page of the submitted application.
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url.endsWith('/application/edit')) {
        return Promise.resolve(answer(409, { error: 'application_not_submitted' }));
      }
      return Promise.resolve(answer(200, submitted()));
    });
    const fallback = render(await applyPage('en', CODE, 'edit'));
    expect(fallback.container.querySelector('#rb-edit-title')).toBeNull();
    cleanup();

    // A 401 of the edit read goes to the log-in page.
    fetchMock.mockImplementation((input) => {
      const url = urlOf(input);
      if (url.endsWith('/application/edit')) {
        return Promise.resolve(answer(401, { error: 'unauthorized' }));
      }
      return Promise.resolve(answer(200, submitted()));
    });
    await expect(applyPage('en', CODE, 'edit')).rejects.toThrow(
      'redirect /log-in?returnTo=%2Fdrives%2Fwbp_cons_2024%2Fapply',
    );

    // A draft with section=edit does not read the edit route.
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(answer(200, draftView(CODE)));
    await applyPage('en', CODE, 'edit');
    expect(fetchMock.mock.calls.map(([url]) => urlOf(url))).not.toContain(
      `http://127.0.0.1:3104${PATH}/edit`,
    );
  });
});
