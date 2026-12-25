// The 2 act routes of the configuration drafts (R1-108 Task 6): POST /drives/config-drafts/act
// (start) and POST /drives/config-drafts/:id/act (the parts and the discard). The checks before the
// call, the body of the call, and the redirect or the plain page of each answer. The API client is
// a spy: no network.
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import type { PostAnswer } from '../lib/admin-api.server.js';
import { DRAFT_TEXT } from '../lib/draft-messages.js';
import type { DraftAction, DraftView } from '../lib/draft-view.js';
import { formatIstDateTime } from '../lib/drive-view.js';
import { draftTokenOf } from '../lib/form-token.server.js';
import { endedPath } from '../lib/session-ended.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  actDraft: vi.fn(),
  getDraft: vi.fn(),
  getDraftMatrix: vi.fn(),
}));

const { actDraft, getDraft, getDraftMatrix } = await import('../lib/admin-api.server.js');
const { POST: startPost } = await import('../app/drives/config-drafts/act/route.js');
const { POST: draftPost } = await import('../app/drives/config-drafts/[id]/act/route.js');
const actMock = vi.mocked(actDraft);
const getMock = vi.mocked(getDraft);

const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const ID = '0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b11';
const OTHER = '9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
const PAGE = `/drives/config-drafts/${ID}`;
const REQUEST_ID = '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const NUL = String.fromCharCode(0);
const FORWARD = { ip: '203.0.113.7', userAgent: 'prb-test/1.0', requestId: REQUEST_ID };
const CALL = { token: SESSION, forward: { ...FORWARD, origin: ORIGIN } };

type Fields = Record<string, string>;

function post(
  id: string | null,
  fields: Fields,
  cookie: string | null = SESSION,
  more: [string, string][] = [],
): Promise<Response> {
  const headers = new Headers({
    'content-type': 'application/x-www-form-urlencoded',
    origin: ORIGIN,
    'user-agent': 'prb-test/1.0',
    'x-forwarded-for': '203.0.113.7',
    'x-prb-request-id': REQUEST_ID,
  });
  if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
  const request = new NextRequest(`${ORIGIN}/drives/config-drafts/x/act`, {
    method: 'POST',
    headers,
    // more: a field with many values.
    body: new URLSearchParams([...Object.entries(fields), ...more]).toString(),
  });
  return id === null ? startPost(request) : draftPost(request, { params: Promise.resolve({ id }) });
}

// A form with its good token and revision 3.
function send(
  action: DraftAction,
  fields: Fields,
  more: [string, string][] = [],
): Promise<Response> {
  const id = action === 'start' ? null : ID;
  const form = { token: draftTokenOf(SESSION, id, action), action, revision: '3', ...fields };
  return post(id, form, SESSION, more);
}

const NAMES: Fields = {
  'names-nameEn': 'TYPED-English',
  'names-nameBn': 'টাইপ করা নাম',
  'names-advertisementNo': 'TYPED/2027',
};
const DATES: Fields = {
  'dates-opensAt': '2027-03-01T00:00:01',
  'dates-closesAt': '2027-03-31T23:59',
  'dates-ageReferenceDate-day': '1',
  'dates-ageReferenceDate-month': '1',
  'dates-ageReferenceDate-year': '2027',
};
const WINDOW: Fields = {
  'edit-window-enabled': 'true',
  'edit-window-opensAt': '2027-04-01T00:00:00',
  'edit-window-closesAt': '2027-04-07T23:59:59',
  'edit-window-maxEdits': '2',
};
const POSTS: Fields = {
  rows: '3',
  step: 'save',
  ...Object.fromEntries(
    [0, 1, 2].flatMap((n) => [
      [`post-${String(n)}-from`, n === 2 ? '' : String(n)],
      [`post-${String(n)}-code`, `typedcode${String(n)}`],
      [`post-${String(n)}-nameEn`, `Typed post ${String(n)}`],
      [`post-${String(n)}-nameBn`, `টাইপ ${String(n)}`],
      [`post-${String(n)}-total`, String(707 + 10 * n)],
    ]),
  ),
};
const FEES: Fields = {
  rows: '2',
  'fees-enabled': 'true',
  'fees-chargePaise': '23',
  'fee-0-id': 'fee_full',
  'fee-0-applicationFee': '160',
  'fee-0-processingCharge': '20.5',
  'fee-1-id': 'fee_sc_st',
  'fee-1-applicationFee': '0',
  'fee-1-processingCharge': '20',
};
const START: Fields = { drive: 'kp_cons_2024', version: '1', driveCode: 'TYPED CODE' };

// The values that a person types (not the hidden ones).
const typedOf = (fields: Fields): string[] =>
  Object.entries(fields)
    .filter(([name]) => !/^(rows|step|post-\d+-from|fee-\d+-id|.*-enabled|dates-age.*)$/.test(name))
    .map(([, value]) => value);

const refused = (status: number, error: string): PostAnswer => ({
  status,
  body: { error, requestId: 'API-DETAIL' },
});

function location(res: Response): string | null {
  expect(res.status).toBe(303);
  expect(res.headers.get('cache-control')).toBe('no-store');
  return res.headers.get('location');
}

async function page(res: Response, status: number): Promise<string> {
  expect(res.status).toBe(status);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(res.headers.get('location')).toBeNull();
  return res.text();
}

const DRAFT = {
  id: ID,
  updatedBy: { id: OTHER, name: 'Second <Admin>' },
  updatedAt: '2026-12-24T06:07:08.000Z',
  basic: {
    names: { en: 'Present English', bn: 'বর্তমান নাম' },
    advertisementNo: 'PRESENT/1',
  },
} as DraftView;

describe('the act routes of the configuration drafts', () => {
  let stdout: MockInstance<typeof process.stdout.write>;

  beforeEach(() => {
    actMock.mockReset();
    getMock.mockReset();
    vi.mocked(getDraftMatrix).mockReset();
    stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    // No log line has a typed value.
    const lines = stdout.mock.calls.map(([line]) => String(line)).join('');
    stdout.mockRestore();
    expect(lines).not.toMatch(/typed|টাইপ|1,500|abc/i);
  });

  it('TC-R1-108-55 a form with no session, token, action or ID makes no call', async () => {
    const token = draftTokenOf(SESSION, ID, 'names');
    for (const cookie of [null, 'abc']) {
      expect(location(await post(ID, { action: 'names', token, ...NAMES }, cookie))).toBe(
        endedPath(PAGE),
      );
    }
    expect(location(await post(null, START, null))).toBe(endedPath('/drives/config-drafts'));
    for (const given of [
      {},
      { token: '' },
      { token: draftTokenOf(SESSION, OTHER, 'names') },
      { token: draftTokenOf(SESSION, ID, 'dates') },
      { token: draftTokenOf('B'.repeat(43), ID, 'names') },
    ]) {
      const html = await page(await post(ID, { action: 'names', ...NAMES, ...given }), 403);
      expect(html).not.toContain('TYPED');
    }
    for (const action of ['', 'delete', 'constructor', 'start']) {
      await page(await post(ID, { action, token, ...NAMES }), 404);
    }
    const start = draftTokenOf(SESSION, null, 'start');
    for (const action of ['', 'names']) {
      await page(await post(null, { action, token: start, ...START }), 404);
    }
    for (const id of ['x', `${ID}x`, 'new']) {
      await page(await post(id, { action: 'names', token, ...NAMES }), 404);
    }
    expect(actMock).not.toHaveBeenCalled();
    expect(getMock).not.toHaveBeenCalled();
  });

  it('TC-R1-108-55 (malformed) a value that no form of the console sends gives a plain 400', async () => {
    const forms: [DraftAction, Fields][] = [
      ['names', { ...NAMES, revision: '' }],
      ['names', { ...NAMES, revision: '0' }],
      ['names', { ...NAMES, revision: '1.5' }],
      ['names', { ...NAMES, 'names-nameBn': `ক${NUL}` }],
      ['dates', { ...DATES, 'dates-ageReferenceDate-day': NUL }],
      ['edit-window', { ...WINDOW, 'edit-window-enabled': '' }],
      ['posts', { ...POSTS, rows: '61' }],
      ['posts', { ...POSTS, 'post-1-from': 'x' }],
      ['posts', { ...POSTS, 'post-1-from': '-1' }],
      ['posts', { ...POSTS, 'post-1-from': '1.5' }],
      ['posts', { ...POSTS, 'post-2-nameEn': NUL }],
      ['fees', { ...FEES, rows: '0' }],
      ['fees', { ...FEES, rows: '201' }],
      ['fees', { ...FEES, 'fees-enabled': 'on' }],
      ['start', { ...START, driveCode: NUL }],
      ['start', { ...START, drive: '../x' }],
      ['start', { ...START, version: '0' }],
      ['discard', { reason: NUL }],
    ];
    for (const [action, fields] of forms) {
      const html = await page(await send(action, fields), 400);
      expect(html, action).toContain(DRAFT_TEXT.badRequest);
      expect(html, action).not.toMatch(/typed/i);
    }
    expect(actMock).not.toHaveBeenCalled();
  });

  it('TC-R1-108-48 (route) each part sends only its own object, with numbers and a list', async () => {
    const rows = [0, 1, 2].map((n) => ({
      from: n === 2 ? null : n,
      code: `typedcode${String(n)}`,
      nameEn: `Typed post ${String(n)}`,
      nameBn: `টাইপ ${String(n)}`,
      total: 707 + 10 * n,
    }));
    const newRow = { from: null, code: '', nameEn: '', nameBn: '', total: null };
    const names = {
      nameEn: 'TYPED-English',
      nameBn: 'টাইপ করা নাম',
      advertisementNo: 'TYPED/2027',
    };
    const cases: [DraftAction, Fields, object][] = [
      ['names', NAMES, { part: 'names', names }],
      [
        'dates',
        DATES,
        {
          part: 'dates',
          dates: {
            opensAt: '2027-03-01T00:00:01+05:30',
            closesAt: '2027-03-31T23:59:00+05:30',
            ageReferenceDate: '2027-01-01',
          },
        },
      ],
      [
        'edit-window',
        WINDOW,
        {
          part: 'editWindow',
          editWindow: {
            opensAt: '2027-04-01T00:00:00+05:30',
            closesAt: '2027-04-07T23:59:59+05:30',
            maxEdits: 2,
          },
        },
      ],
      [
        'edit-window',
        { ...WINDOW, 'edit-window-enabled': 'false' },
        { part: 'editWindow', editWindow: null },
      ],
      ['posts', POSTS, { part: 'posts', posts: rows }],
      ['posts', { ...POSTS, step: 'add-row' }, { part: 'posts', posts: [...rows, newRow] }],
      ['posts', { ...POSTS, step: 'remove-0' }, { part: 'posts', posts: rows.slice(1) }],
      [
        'fees',
        FEES,
        {
          part: 'fees',
          fees: {
            esahaj: { enabled: true, chargePaise: 2300 },
            rows: [
              { id: 'fee_full', applicationFee: 16000, processingCharge: 2050 },
              { id: 'fee_sc_st', applicationFee: 0, processingCharge: 2000 },
            ],
          },
        },
      ],
    ];
    actMock.mockResolvedValue({ status: 200, body: {} });
    for (const [action, fields, body] of cases) {
      expect(location(await send(action, { ...fields, rules: 'x' }))).toBe(
        `${PAGE}?notice=${action}-saved&check=1#${action}`,
      );
      expect(actMock).toHaveBeenLastCalledWith({ id: ID, action }, { revision: 3, ...body }, CALL);
    }
    expect(actMock).toHaveBeenCalledTimes(cases.length);
    expect(getMock).not.toHaveBeenCalled();
  });

  it('TC-R1-108-91 (route) a value that the console cannot send keeps each typed value', async () => {
    const forms: [DraftAction, Fields, string, string][] = [
      ['posts', { ...POSTS, 'post-1-total': 'abc' }, 'Post 2: total', 'not_a_number'],
      [
        'edit-window',
        { ...WINDOW, 'edit-window-maxEdits': 'x' },
        'Number of edits',
        'not_a_number',
      ],
      [
        'fees',
        { ...FEES, 'fee-1-applicationFee': '1,500' },
        'Fee row 2: application fee',
        'amount_invalid',
      ],
    ];
    for (const [action, fields, label, error] of forms) {
      const html = await page(await send(action, fields), 422);
      const sentence = DRAFT_TEXT.formErrors[error as keyof typeof DRAFT_TEXT.formErrors];
      expect(html, action).toContain(`<li>${label}: ${sentence}</li>`);
      expect(html, action).toContain(DRAFT_TEXT.formRefusedTitle);
      for (const value of typedOf(fields)) expect(html, action).toContain(`>${value}</td>`);
      expect(html, action).toContain(`href="${PAGE}#${action}"`);
      expect(html, action).toContain(REQUEST_ID);
      expect(html, action).not.toContain('Value now');
    }
    expect(typedOf(POSTS)).toHaveLength(12);
    expect(actMock).not.toHaveBeenCalled();
    expect(getMock).not.toHaveBeenCalled();
  });

  it('TC-R1-108-91 (route) a save that the API refuses keeps each typed value as text', async () => {
    const fields = { ...POSTS, 'post-0-nameEn': '<b>x</b>' };
    for (const [status, code] of [
      [400, 'invalid_body'],
      [413, 'payload_too_large'],
      [422, 'config_draft_invalid'],
    ] as const) {
      actMock.mockReset();
      actMock.mockResolvedValueOnce(refused(status, code));
      const html = await page(await send('posts', fields), 422);
      expect(actMock).toHaveBeenCalledTimes(1);
      expect(html).toContain(DRAFT_TEXT.saveRefused);
      expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
      expect(html).not.toContain('<b>');
      for (const value of typedOf(POSTS).filter((text) => text !== 'Typed post 0')) {
        expect(html).toContain(value);
      }
      expect(html).toContain(`href="${PAGE}#posts"`);
      for (const detail of [code, 'API-DETAIL']) expect(html).not.toContain(detail);
    }
    expect(getMock).not.toHaveBeenCalled();
  });

  it('TC-R1-108-49 (route) a conflict names the last writer and shows both values', async () => {
    actMock.mockResolvedValueOnce(refused(409, 'config_draft_changed'));
    getMock.mockResolvedValueOnce({ status: 'ok', value: DRAFT });
    const html = await page(await send('names', NAMES), 409);
    expect(getMock).toHaveBeenCalledTimes(1);
    expect(getMock).toHaveBeenCalledWith(SESSION, FORWARD, ID);
    expect(html).toContain('Second &lt;Admin&gt;');
    expect(html).toContain(formatIstDateTime(DRAFT.updatedAt));
    for (const value of ['Present English', 'বর্তমান নাম', 'PRESENT/1', ...Object.values(NAMES)]) {
      expect(html).toContain(`>${value}</td>`);
    }
    expect(html).toContain('Value now');
    expect(html).toContain(`href="${PAGE}#names"`);
  });

  it('TC-R1-108-49 (no read) a conflict keeps the typed values when the draft cannot be read', async () => {
    actMock.mockResolvedValueOnce(refused(409, 'config_draft_changed'));
    getMock.mockResolvedValueOnce({ status: 'unavailable' });
    const html = await page(await send('names', NAMES), 409);
    for (const value of Object.values(NAMES)) expect(html).toContain(`>${value}</td>`);
    expect(html).not.toContain('Value now');
    expect(html).not.toContain('undefined');
  });

  it('TC-R1-108-55 (answers) each other answer of the API to a save', async () => {
    const cases: [PostAnswer, number, string][] = [
      [refused(409, 'config_draft_closed'), 303, `${PAGE}?notice=closed`],
      [refused(401, 'unauthorized'), 303, endedPath(PAGE)],
      [refused(403, 'forbidden'), 403, DRAFT_TEXT.noAccess],
      [refused(404, 'config_draft_not_found'), 404, DRAFT_TEXT.notFound],
      [refused(500, 'internal_error'), 500, DRAFT_TEXT.actionFailed],
      [refused(503, 'busy'), 503, DRAFT_TEXT.actionFailed],
      [{ network: true }, 503, DRAFT_TEXT.actionFailed],
    ];
    for (const [answer, status, expected] of cases) {
      actMock.mockResolvedValueOnce(answer);
      const res = await send('names', NAMES);
      if (status === 303) {
        expect(location(res)).toBe(expected);
        continue;
      }
      const html = await page(res, status);
      expect(html).toContain(expected);
      expect(html).toContain(REQUEST_ID);
      expect(html).not.toMatch(/API-DETAIL|internal_error|forbidden|config_draft|TYPED/);
    }
    expect(getMock).not.toHaveBeenCalled();
  });

  it('TC-R1-108-55 (start) the start opens the draft or goes back with a code of the list', async () => {
    const cases: [PostAnswer, string][] = [
      [{ status: 201, body: { id: ID } }, `${PAGE}?notice=started`],
      [
        { status: 409, body: { error: 'config_draft_exists', draftId: OTHER } },
        `/drives/config-drafts/${OTHER}?notice=exists`,
      ],
      ...(
        [
          [404, 'version_not_found', 'version_not_found'],
          [409, 'drive_exists', 'drive_exists'],
          [409, 'config_draft_open_limit', 'open_limit'],
          [422, 'config_draft_code_invalid', 'code_invalid'],
          [422, 'test_candidates_missing', 'test_candidates_missing'],
          [429, 'config_draft_day_limit', 'day_limit'],
          // The API refuses a drive code of more than 200 characters with 400.
          [400, 'invalid_body', 'code_invalid'],
        ] as const
      ).map(([status, code, error]): [PostAnswer, string] => [
        refused(status, code),
        `/drives/config-drafts/new?drive=kp_cons_2024&version=1&error=${error}`,
      ]),
      [refused(401, 'unauthorized'), endedPath('/drives/config-drafts')],
    ];
    for (const [answer, expected] of cases) {
      actMock.mockResolvedValueOnce(answer);
      expect(location(await send('start', START))).toBe(expected);
      expect(actMock).toHaveBeenLastCalledWith(
        { id: null, action: 'start' },
        { sourceDrive: 'kp_cons_2024', sourceVersion: 1, driveCode: 'TYPED CODE' },
        CALL,
      );
    }
    actMock.mockResolvedValueOnce({ status: 201, body: { id: '//evil.example' } });
    await page(await send('start', START), 500);
  });

  it('TC-R1-108-67 (reason) a line break of the reason counts as 1 space, as in the admin group', async () => {
    // A browser sends a line break as 2 characters. The admin group stores 1000 characters here.
    const reason = `${'a'.repeat(499)}\r\n${'b'.repeat(500)}`;
    const lists: [string, string][] = [['id', 'kp-tc-01']];
    for (const action of ['accept', 'send'] as const) {
      actMock.mockResolvedValueOnce({ status: 200, body: {} });
      const answer = await send(action, { reason, step: 'selected' }, lists);
      expect(location(answer), action).toContain(`notice=${action}-saved`);
      expect(actMock.mock.lastCall?.[1], action).toMatchObject({ reason });
      // Only a control character: the admin group finds no reason.
      expect(location(await send(action, { reason: '\u0001', step: 'selected' }, lists))).toContain(
        'error=reason_required',
      );
    }
    expect(actMock).toHaveBeenCalledTimes(2);
  });

  it('TC-R1-108-59 (route) the discard needs a reason, and the reason is never in a URL', async () => {
    const back = `${PAGE}/discard`;
    expect(location(await send('discard', { reason: '  ' }))).toBe(`${back}?error=reason_required`);
    const long = `TYPED${'a'.repeat(1000)}`;
    const html = await page(await send('discard', { reason: long }), 422);
    expect(html).toContain(long);
    expect(html).toContain(`href="${back}"`);
    expect(actMock).not.toHaveBeenCalled();

    actMock.mockResolvedValueOnce({ status: 200, body: {} });
    expect(location(await send('discard', { reason: 'TYPED reason' }))).toBe(
      '/drives/config-drafts?notice=discarded',
    );
    expect(actMock).toHaveBeenLastCalledWith(
      { id: ID, action: 'discard' },
      { revision: 3, reason: 'TYPED reason' },
      CALL,
    );
    actMock.mockResolvedValueOnce(refused(409, 'config_draft_changed'));
    getMock.mockResolvedValueOnce({ status: 'ok', value: DRAFT });
    expect(await page(await send('discard', { reason: 'TYPED reason' }), 409)).toContain(
      'TYPED reason',
    );
  });

  // 1 post, 1 category, 1 kind.
  const SEATS: Fields = {
    step: 'save',
    kinds: '1',
    'seat-kind-0-code': 'exsm',
    'seat-kind-0-nameEn': 'TYPED kind',
    'seat-kind-0-nameBn': 'টাইপ',
    posts: '1',
    'seat-0-post': 'si',
    'seat-0-0-category': 'UR',
    'seat-0-0-seats': '39',
    'seat-0-0-h-0': '2',
  };
  const SEATS_BODY = {
    revision: 3,
    kinds: [{ code: 'exsm', nameEn: 'TYPED kind', nameBn: 'টাইপ' }],
    posts: [
      {
        post: 'si',
        split: false,
        cells: [
          { category: 'UR', seats: 39, horizontal: [{ kind: 'exsm', seats: 2 }], gender: null },
        ],
      },
    ],
  };
  const SEATS_PAGE = `${PAGE}/seat-matrix`;

  it('TC-R1-108-99 (console, route) the matrix goes to its own page after a save', async () => {
    actMock.mockResolvedValue({ status: 200, body: {} });
    const saved = `${SEATS_PAGE}?notice=seat-matrix-saved&check=1#seat-matrix`;
    expect(location(await send('seat-matrix', { ...SEATS, unknown: 'x' }))).toBe(saved);
    expect(actMock).toHaveBeenLastCalledWith({ id: ID, action: 'seat-matrix' }, SEATS_BODY, CALL);
    expect(location(await send('seat-matrix', { ...SEATS, step: 'add-kind' }))).toBe(
      `${SEATS_PAGE}?notice=seat-matrix-saved&rows=2&check=1#seat-matrix`,
    );
    expect(actMock).toHaveBeenLastCalledWith({ id: ID, action: 'seat-matrix' }, SEATS_BODY, CALL);
    expect(location(await send('seat-matrix', { ...SEATS, step: 'remove-kind-0' }))).toBe(saved);
    expect(actMock.mock.lastCall?.[1]).toMatchObject({
      kinds: [],
      posts: [{ cells: [{ seats: 39, horizontal: [] }] }],
    });
  });

  it('TC-R1-108-99 (console, no call) a bad form gives 400, a text that is no number 422', async () => {
    for (const bad of [{ kinds: 'x' }, { posts: '61' }, { step: 'x' }, { 'seat-0-post': '' }]) {
      await page(await send('seat-matrix', { ...SEATS, ...bad }), 400);
    }
    for (const typed of ['১২', '-1', '1.5', '12345678']) {
      const html = await page(
        await send('seat-matrix', { ...SEATS, 'seat-0-0-seats': typed }),
        422,
      );
      expect(html).toContain(`<li>Post si, UR: seats: ${DRAFT_TEXT.formErrors.not_a_number}</li>`);
      expect(html).toContain(`>${typed}</td>`);
      expect(html).toContain('>TYPED kind</td>');
      expect(html).toContain(`href="${SEATS_PAGE}#seat-matrix"`);
    }
    expect(actMock).not.toHaveBeenCalled();
  });

  it('TC-R1-108-65 (console) a conflict shows the typed matrix beside the matrix now', async () => {
    actMock.mockResolvedValue(refused(409, 'config_draft_changed'));
    getMock.mockResolvedValue({ status: 'ok', value: DRAFT });
    const now = {
      present: true,
      categories: ['UR'],
      kinds: [],
      posts: [
        {
          post: 'si',
          split: false,
          cells: [{ category: 'UR', seats: 57, horizontal: [], gender: null }],
        },
      ],
    };
    vi.mocked(getDraftMatrix).mockResolvedValueOnce({
      status: 'ok',
      value: { revision: 4, state: 'open', matrix: now },
    });
    const html = await page(await send('seat-matrix', SEATS), 409);
    expect(html).toContain('Second &lt;Admin&gt;');
    expect(html).toContain('<td>57</td><td>39</td>');
    // The typed values stay also when the matrix cannot be read now.
    vi.mocked(getDraftMatrix).mockResolvedValueOnce({ status: 'unavailable' });
    const typed = await page(await send('seat-matrix', SEATS), 409);
    expect(typed).toContain('<td>39</td>');
    expect(typed).not.toContain('Value now');
  });

  it('TC-R1-108-67 (console) the accept sends the marked results, or each result of the page', async () => {
    actMock.mockResolvedValue({ status: 200, body: {} });
    const lists: [string, string][] = [
      ['id', 'c 1'],
      ['id', 'c2'],
      ['shown', 'c 1'],
      ['shown', 'c2'],
      ['shown', 'c3'],
    ];
    const fields = { reason: 'TYPED reason' };
    for (const [step, candidateIds] of [
      ['selected', ['c 1', 'c2']],
      ['all', ['c 1', 'c2', 'c3']],
    ] as const) {
      expect(location(await send('accept', { ...fields, step }, lists))).toBe(
        `${PAGE}/results?notice=accept-saved`,
      );
      expect(actMock).toHaveBeenLastCalledWith(
        { id: ID, action: 'accept' },
        { revision: 3, reason: 'TYPED reason', candidateIds },
        CALL,
      );
    }
    actMock.mockClear();
    const html = await page(await send('accept', { ...fields, step: 'selected' }), 422);
    expect(html).toContain(DRAFT_TEXT.formErrors.no_result);
    expect(html).toContain('TYPED reason');
    expect(html).toContain(`href="${PAGE}/results"`);
    expect(location(await send('accept', { reason: '', step: 'all' }, lists))).toBe(
      `${PAGE}/results?error=reason_required`,
    );
    const many = Array.from({ length: 1001 }, (_, n): [string, string] => ['id', `c${String(n)}`]);
    for (const [step, given] of [
      ['', lists],
      ['save', lists],
      ['selected', [['id', '']]],
      ['selected', [['id', 'a'.repeat(65)]]],
      ['selected', [['id', NUL]]],
      [
        'selected',
        [
          ['id', 'c1'],
          ['id', 'c1'],
        ],
      ],
      ['selected', many],
    ] as [string, [string, string][]][]) {
      await page(await send('accept', { ...fields, step }, given), 400);
    }
    expect(actMock).not.toHaveBeenCalled();
    for (const [code, text] of [
      ['config_draft_not_acceptable', DRAFT_TEXT.refusals.not_acceptable],
      ['config_draft_result_unknown', DRAFT_TEXT.refusals.result_unknown],
    ] as const) {
      actMock.mockResolvedValueOnce(refused(422, code));
      const refusal = await page(await send('accept', { ...fields, step: 'all' }, lists), 422);
      expect(refusal).toContain(text);
      expect(refusal).toContain('TYPED reason');
    }
  });

  it('TC-R1-108-106 (console) the cancel sends only the request, the next version only the revision', async () => {
    actMock.mockResolvedValue({ status: 200, body: {} });
    expect(location(await send('cancel', { requestId: OTHER }))).toBe(
      `${PAGE}?notice=cancel-saved`,
    );
    expect(actMock).toHaveBeenLastCalledWith(
      { id: ID, action: 'cancel' },
      { requestId: OTHER },
      CALL,
    );
    expect(location(await send('next-version', {}))).toBe(`${PAGE}?notice=next-version-saved`);
    expect(actMock).toHaveBeenLastCalledWith(
      { id: ID, action: 'next-version' },
      { revision: 3 },
      CALL,
    );
    await page(await send('cancel', { requestId: 'x' }), 400);
    expect(actMock).toHaveBeenCalledTimes(2);

    const cases: [DraftAction, Fields, PostAnswer, string][] = [
      ['cancel', { requestId: OTHER }, refused(409, 'config_draft_send_closed'), 'send-closed'],
      ['next-version', {}, refused(409, 'config_draft_version_free'), 'version-free'],
      ['next-version', {}, refused(409, 'drive_exists'), 'drive-exists'],
      ['next-version', {}, refused(409, 'config_draft_changed'), 'changed'],
      ['next-version', {}, refused(409, 'config_draft_closed'), 'closed'],
    ];
    for (const [action, fields, answer, notice] of cases) {
      actMock.mockResolvedValueOnce(answer);
      expect(location(await send(action, fields)), notice).toBe(`${PAGE}?notice=${notice}`);
    }
    // No typed value: a refusal has no table.
    actMock.mockResolvedValueOnce(refused(422, 'config_draft_invalid'));
    expect(await page(await send('next-version', {}), 422)).not.toContain('<table');
    expect(getMock).not.toHaveBeenCalled();
  });
});
