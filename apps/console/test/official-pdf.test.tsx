// The official PDF of a drive in the console (R1-131): the page for each person and each state, the
// act route, the file route, the security header of the page and the upload in the browser. The
// admin group is a stub of fetch.
import { renderToStaticMarkup } from 'react-dom/server';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeView } from '../lib/admin-api.server.js';
import { uploadOfficialPdf } from '../lib/official-pdf.client.js';
import {
  PDF_TEXT,
  fileProblem,
  uploadErrorText,
  type OfficialPdfView,
  type PdfItem,
} from '../lib/official-pdf-view.js';
import { encodeStaff } from '../lib/staff-context.js';

const SESSION = 'A'.repeat(43);
const requestHeaders = new Map<string, string>();
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve({ get: (name: string) => requestHeaders.get(name) ?? null }),
  cookies: () => Promise.resolve({ get: (name: string) => ({ name, value: 'A'.repeat(43) }) }),
}));
const stop = (name: string) => () => {
  throw new Error(name);
};
vi.mock('next/navigation', () => ({
  redirect: stop('redirect'),
  forbidden: stop('forbidden'),
  notFound: stop('notFound'),
}));

const page = await import('../app/drives/[code]/official-pdf/page.js');
const actRoute = await import('../app/drives/[code]/official-pdf/[uploadId]/act/route.js');
const fileRoute = await import('../app/drives/[code]/official-pdf/[uploadId]/file/route.js');
const { pdfTokenOf } = await import('../lib/official-pdf.server.js');
const { proxy } = await import('../proxy.js');

const ORIGIN = 'http://127.0.0.1:3102';
const STORE = 'http://store.test:8333';
const CODE = 'kp_cons_2024';
const PATH = `/drives/${CODE}/official-pdf`;
const API = `http://api.test:3101/admin/v1${PATH}`;
const W = 'w'.repeat(26);
const P = 'p'.repeat(26);
const LINK = `${STORE}/b/files/x?X-Amz-Signature=00ff`;

const me = (id: string, role: string): MeView => ({
  id,
  email: `${id}@prb.example.test`,
  name: id,
  role,
  passwordMustChange: false,
  permissions: [],
});
const SA = me('sa', 'super_admin');
const SB = me('sb', 'super_admin');
const PA = me('pa', 'prb_admin');

const pdf = (uploadId: string): PdfItem => ({
  uploadId,
  sizeBytes: 2_097_152,
  uploadedBy: { id: 'sa', name: 'RINA DAS' },
  uploadedAt: '2026-12-10T10:00:00.000Z',
  approvedBy: null,
  approvedAt: null,
});
const PUBLIC: PdfItem = {
  ...pdf(P),
  approvedBy: { id: 'sb', name: 'TAPAS GHOSH' },
  approvedAt: '2026-12-10T11:00:00.000Z',
};
const NONE: OfficialPdfView = {
  driveCode: CODE,
  maxBytes: 10_485_760,
  waiting: null,
  public: null,
  removed: null,
};

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let lines: string;

beforeEach(() => {
  vi.stubEnv('ADMIN_API_URL', 'http://api.test:3101');
  vi.stubEnv('FILES_S3_PUBLIC_ENDPOINT', STORE);
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  lines = '';
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    lines += String(chunk);
    return true;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  requestHeaders.clear();
});

const answer = (status: number, body: unknown): void => {
  fetchMock.mockImplementation(() => Promise.resolve(Response.json(body, { status })));
};
const callsOf = (): string[] =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url as URL)}`);

async function show(
  staff: MeView,
  view: Partial<OfficialPdfView>,
  query: Record<string, string> = {},
): Promise<{ html: string; title: unknown }> {
  requestHeaders.set('x-prb-staff', encodeStaff(staff));
  answer(200, { ...NONE, ...view });
  const props = { params: Promise.resolve({ code: CODE }), searchParams: Promise.resolve(query) };
  const { title } = await page.generateMetadata(props);
  return { html: renderToStaticMarkup(await page.default(props)), title };
}

/** The labels of the buttons that send a form. */
const buttons = (html: string): string[] =>
  Array.from(html.matchAll(/<button type="submit"[^>]*>(.*?)<\/button>/g), (m) => m[1] ?? '');

describe('R1-131 the page', () => {
  it('TC-R1-131-29 only the actions that the person can do', async () => {
    const waiting = { waiting: pdf(W), public: PUBLIC };
    const approver = (await show(SB, waiting)).html;
    expect(buttons(approver)).toEqual([
      PDF_TEXT.approve,
      PDF_TEXT.removeWaiting,
      PDF_TEXT.removePublic,
    ]);
    // Each remove form sends the state that the person saw.
    expect(Array.from(approver.matchAll(/name="state" value="(\w+)"/g), (m) => m[1])).toEqual([
      'waiting',
      'public',
    ]);
    expect(approver).toContain(`href="${PATH}/${W}/file"`);
    expect(approver).not.toContain(PDF_TEXT.uploadHeading);

    const uploader = (await show(SA, waiting)).html;
    expect(buttons(uploader)).toEqual([PDF_TEXT.removeWaiting, PDF_TEXT.removePublic]);
    expect(uploader).toContain(PDF_TEXT.ownUpload);

    const reader = (await show(PA, waiting)).html;
    expect(buttons(reader)).toEqual([]);
    expect(reader).toContain(PDF_TEXT.readOnly);

    const empty = (await show(SA, {})).html;
    expect(empty).toContain(PDF_TEXT.publicNone);
    expect(empty).toContain(PDF_TEXT.uploadHeading);
    expect(empty).toContain('<noscript>');
    expect((await show(PA, {})).html).not.toContain(PDF_TEXT.uploadHeading);

    const removed = {
      ...PUBLIC,
      removedBy: { id: 'sb', name: 'TAPAS GHOSH' },
      removedAt: '2026-12-11T11:00:00.000Z',
      reason: '<b>Wrong</b> file',
    };
    const gone = (await show(PA, { removed })).html;
    expect(gone).toContain('&lt;b&gt;Wrong&lt;/b&gt; file');
  });

  it('TC-R1-131-30 the notices come from a closed list; the error is at the form of its PDF', async () => {
    const waiting = { waiting: pdf(W), public: PUBLIC };
    expect((await show(SA, waiting, { notice: 'uploaded' })).html).toContain('is uploaded');
    const bad = (await show(SA, waiting, { notice: '<script>x', upload: '<script>y' })).html;
    expect(bad).not.toContain('role="status"');
    expect(bad).not.toContain('script&gt;');
    const { html, title } = await show(SB, waiting, { notice: 'reason_required', upload: P });
    expect(html).toMatch(/id="public-reason"[^>]*aria-invalid="true"/);
    expect(html).not.toMatch(/id="waiting-reason"[^>]*aria-invalid="true"/);
    expect(title).toBe('Error: Official PDF – WBPRB Admin Console');
  });

  it('TC-R1-131-31 only this page permits a connection to the store', async () => {
    const connect = async (path: string): Promise<string | undefined> => {
      answer(200, SA);
      const res = await proxy(
        new NextRequest(`${ORIGIN}${path}`, {
          headers: { cookie: `__Host-prb_staff=${SESSION}`, 'x-forwarded-for': '203.0.113.7' },
        }),
      );
      const csp = res.headers.get('content-security-policy') ?? '';
      return csp.split('; ').find((part) => part.startsWith('connect-src'));
    };
    expect(await connect(PATH)).toBe(`connect-src 'self' ${STORE}`);
    for (const path of ['/dashboard', `/drives/${CODE}`, `${PATH}/x`, `/x${PATH}`]) {
      expect(await connect(path), path).toBe("connect-src 'self'");
    }
    vi.stubEnv('FILES_S3_PUBLIC_ENDPOINT', 'x; script-src *');
    expect(await connect(PATH)).toBe("connect-src 'self'");
  });
});

describe('R1-131 the act route', () => {
  function post(
    fields: Record<string, string>,
    options: { cookie?: string | null; uploadId?: string } = {},
  ): Promise<Response> {
    const { cookie = SESSION, uploadId = W } = options;
    const headers = new Headers({
      'content-type': 'application/x-www-form-urlencoded',
      origin: ORIGIN,
      'x-forwarded-for': '203.0.113.7',
    });
    if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
    const request = new NextRequest(`${ORIGIN}${PATH}/${uploadId}/act`, {
      method: 'POST',
      headers,
      body: new URLSearchParams(fields).toString(),
    });
    return actRoute.POST(request, { params: Promise.resolve({ code: CODE, uploadId }) });
  }
  const form = (action: 'approve' | 'remove', extra: Record<string, string> = {}) => ({
    action,
    token: pdfTokenOf(SESSION, CODE, W, action),
    ...(action === 'remove' ? { state: 'waiting' } : {}),
    ...extra,
  });

  it('TC-R1-131-30 a bad token, action, ID, session or reason makes no call', async () => {
    const approve = form('approve');
    expect((await post({ ...approve, token: 'x' })).status).toBe(403);
    expect((await post({ ...approve, action: 'remove', reason: 'x' })).status).toBe(403);
    expect((await post({ action: 'approve' })).status).toBe(403);
    expect(
      (await post({ ...approve, token: pdfTokenOf(SESSION, CODE, P, 'approve') })).status,
    ).toBe(403);
    expect((await post({ ...approve, action: 'delete' })).status).toBe(404);
    expect((await post(approve, { uploadId: '../x' })).status).toBe(404);
    expect((await post(approve, { cookie: null })).headers.get('location')).toMatch(
      /^\/sign-in\/ended/,
    );
    for (const [reason, notice] of [
      [' ', 'reason_required'],
      ['x'.repeat(1001), 'reason_too_long'],
    ] as const) {
      const res = await post(form('remove', { reason }));
      expect(res.headers.get('location')).toBe(`${PATH}?notice=${notice}&upload=${W}`);
    }
    expect((await post(form('remove', { reason: 'x', state: 'gone' }))).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('TC-R1-131-30 each answer of the admin group has its notice or its page', async () => {
    answer(200, {});
    expect((await post(form('approve'))).headers.get('location')).toBe(`${PATH}?notice=approved`);
    expect((await post(form('remove', { reason: 'Wrong' }))).headers.get('location')).toBe(
      `${PATH}?notice=removed`,
    );
    expect(callsOf()).toEqual([`POST ${API}/${W}/approve`, `POST ${API}/${W}/remove`]);
    expect(fetchMock.mock.calls.map(([, init]) => init?.body)).toEqual([
      '{}',
      '{"reason":"Wrong","state":"waiting"}',
    ]);
    for (const [status, error, target] of [
      [409, 'official_pdf_changed', 'changed'],
      [404, 'upload_not_found', 'changed'],
      [403, 'approver_is_uploader', 'own_upload'],
      [422, 'reason_required', `reason_required&upload=${W}`],
      [422, 'reason_too_long', `reason_too_long&upload=${W}`],
    ] as const) {
      answer(status, { error });
      expect((await post(form('approve'))).headers.get('location')).toBe(
        `${PATH}?notice=${target}`,
      );
    }
    for (const [status, error, shown] of [
      [403, 'forbidden', 403],
      [404, 'drive_not_found', 404],
      [500, 'internal_error', 500],
    ] as const) {
      answer(status, { error });
      const res = await post(form('approve'));
      expect(res.status).toBe(shown);
      expect(await res.text()).not.toContain(error);
    }
    answer(401, {});
    expect((await post(form('approve'))).headers.get('location')).toMatch(/^\/sign-in\/ended/);
    fetchMock.mockRejectedValue(new TypeError('x'));
    expect((await post(form('approve'))).status).toBe(503);
  });
});

describe('R1-131 the file route', () => {
  function get(options: { cookie?: string | null; uploadId?: string } = {}): Promise<Response> {
    const { cookie = SESSION, uploadId = W } = options;
    const headers = new Headers({ 'x-forwarded-for': '203.0.113.7' });
    if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
    return fileRoute.GET(new NextRequest(`${ORIGIN}${PATH}/${uploadId}/file`, { headers }), {
      params: Promise.resolve({ code: CODE, uploadId }),
    });
  }

  it('TC-R1-131-14 (console) 303 to a link of the store only; no page and no log has a link', async () => {
    answer(200, { url: LINK, expiresAt: 'x' });
    const res = await get();
    expect([res.status, res.headers.get('location')]).toEqual([303, LINK]);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(callsOf()).toEqual([`GET ${API}/${W}/link`]);
    expect((await get({ uploadId: 'x' })).status).toBe(404);
    expect((await get({ cookie: null })).headers.get('location')).toMatch(/^\/sign-in\/ended/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    for (const [status, shown] of [
      [403, 403],
      [404, 404],
      [500, 503],
    ] as const) {
      answer(status, { error: 'x' });
      expect((await get()).status).toBe(shown);
    }
    answer(401, {});
    expect((await get()).headers.get('location')).toMatch(/^\/sign-in\/ended/);
    answer(200, { url: 'https://evil.test/x' });
    const evil = await get();
    expect(evil.status).toBe(503);
    expect(await evil.text()).not.toContain('evil');
    vi.stubEnv('FILES_S3_PUBLIC_ENDPOINT', 'x');
    answer(200, { url: LINK });
    expect((await get()).status).toBe(503);
    expect(lines).not.toMatch(/X-Amz|evil/);
    expect(fileRoute.HEAD().status).toBe(405);
  });
});

describe('R1-131 the upload in the browser', () => {
  const FILE = new File(['%PDF-1.7'], 'a.pdf', { type: 'application/pdf' });

  /** The admin group gives `body`; the store answers the PUT with `status` (0: a network error). */
  function stubStore(status: number, body: unknown): void {
    fetchMock.mockImplementation((_url, init) => {
      if (init?.method !== 'PUT') return Promise.resolve(Response.json(body));
      return status === 0
        ? Promise.reject(new TypeError('x'))
        : Promise.resolve(new Response(null, { status }));
    });
  }

  it('TC-R1-131-32 the checksum, the link, the PUT and the confirm', async () => {
    const headers = { 'Content-Length': '8', 'content-type': 'application/pdf' };
    stubStore(200, { uploadId: W, url: LINK, headers });
    const steps: string[] = [];
    expect(await uploadOfficialPdf(CODE, FILE, (text) => steps.push(text))).toBeNull();
    const api = `/admin/v1${PATH}`;
    expect(callsOf()).toEqual([`POST ${api}/uploads`, `PUT ${LINK}`, `POST ${api}/${W}/confirm`]);
    const put = fetchMock.mock.calls[1]?.[1];
    expect(put?.credentials).toBe('omit');
    expect([...new Headers(put?.headers).keys()]).toEqual(['content-type']);
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as {
      sha256: string;
    };
    expect(body).toMatchObject({ contentType: 'application/pdf', sizeBytes: 8 });
    expect(body.sha256).toMatch(/^[A-Za-z0-9+/]{43}=$/);
    expect(steps).toEqual([PDF_TEXT.uploading, PDF_TEXT.confirming]);
  });

  it('TC-R1-131-32 each error has a message with the next step', async () => {
    const run = () => uploadOfficialPdf(CODE, FILE, () => undefined);
    answer(401, { error: 'unauthorized' });
    expect(await run()).toContain('session ended');
    answer(422, { error: 'file_invalid', code: 'too_large' });
    expect(await run()).toContain('too large');
    for (const status of [0, 403]) {
      stubStore(status, { uploadId: W, url: LINK, headers: {} });
      expect(await run()).toContain('internet connection');
    }
    fetchMock.mockRejectedValue(new TypeError('x'));
    expect(await run()).toContain('internet connection');

    const text = (http: number, code?: string, fileCode?: string) =>
      uploadErrorText({ http, code, fileCode });
    expect(text(403)).toContain('cannot upload');
    expect(text(409, 'official_pdf_waiting')).toContain('already waits');
    expect(text(409, 'upload_expired')).toContain('try again');
    expect(text(429, 'too_many_uploads')).toContain('1 hour');
    expect(text(503, 'storage_unavailable')).toContain('later');
    expect(text(422, 'file_invalid', 'wrong_type')).toContain('not a PDF');
    expect(text(422, 'file_invalid', 'unreadable')).toContain('password');
    expect(text(422, 'file_invalid', 'too_small')).toContain('empty');
    expect(text(422, 'file_invalid', 'file_missing')).toContain('try again');

    const file = (type: string, size = 5, name = 'a.pdf') => fileProblem({ type, size, name }, 10);
    expect(file('application/pdf')).toBeNull();
    expect(file('', 5, 'A.PDF')).toBeNull();
    expect(file('image/png')).toContain('not a PDF');
    expect(file('', 5, 'a.doc')).toContain('not a PDF');
    expect(file('application/pdf', 0)).toContain('empty');
    expect(file('application/pdf', 11)).toContain('too large');
  });
});
