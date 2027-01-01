import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import type { DriveAction } from '../lib/admin-api.server.js';
import { formTokenOf } from '../lib/form-token.server.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  act: vi.fn(),
}));

const { act } = await import('../lib/admin-api.server.js');
const { POST } = await import('../app/drives/[code]/versions/[version]/act/route.js');
const actMock = vi.mocked(act);

const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const CODE = 'kp_cons_2024';
const PAGE = `/drives/${CODE}/versions/2`;
const HASH = 'a'.repeat(64);
const GENERIC = 'The action cannot be done now. Try again later.';
const RECHECK_503 = 'The applications cannot be checked now. Nothing has changed. Try again later.';
const NO_ACCESS = 'You do not have access to this page';

function post(
  fields: Record<string, string>,
  options: { cookie?: string | null; code?: string; version?: string } = {},
): Promise<Response> {
  const code = options.code ?? CODE;
  const version = options.version ?? '2';
  const headers = new Headers({
    'content-type': 'application/x-www-form-urlencoded',
    origin: ORIGIN,
    'user-agent': 'prb-test/1.0',
    'x-prb-request-id': '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d',
  });
  const cookie = options.cookie === undefined ? SESSION : options.cookie;
  if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
  const request = new NextRequest(`${ORIGIN}/drives/${code}/versions/${version}/act`, {
    method: 'POST',
    headers,
    body: new URLSearchParams(fields).toString(),
  });
  return POST(request, { params: Promise.resolve({ code, version }) });
}

// The fields of a valid form of the action, with the token of the action.
function form(action: string, extra: Record<string, string> = {}): Record<string, string> {
  return { action, token: formTokenOf(SESSION, CODE, '2', action as DriveAction), ...extra };
}

describe('POST /drives/:code/versions/:version/act', () => {
  beforeEach(() => {
    actMock.mockReset();
  });

  it('TC-R1-29-74 (route) a forged or unknown action makes no call', async () => {
    const forged = await post({ ...form('approve', { contentHash: HASH }), token: 'x'.repeat(43) });
    expect(forged.status).toBe(403);
    expect(await forged.text()).toContain(NO_ACCESS);

    const other = await post({
      action: 'approve',
      contentHash: HASH,
      token: formTokenOf('B'.repeat(43), CODE, '2', 'approve'),
    });
    expect(other.status).toBe(403);

    const noToken = await post({ action: 'approve', contentHash: HASH });
    expect(noToken.status).toBe(403);

    const unknown = await post(form('delete'));
    expect(unknown.status).toBe(404);

    const empty = await post(form('refuse', { reason: '   ' }));
    expect(empty.status).toBe(303);
    expect(empty.headers.get('location')).toBe(`${PAGE}?notice=reason_required`);

    const long = await post(form('recheck-refuse', { reason: 'ক'.repeat(1001) }));
    expect(long.status).toBe(303);
    expect(long.headers.get('location')).toBe(`${PAGE}/recheck?notice=reason_too_long`);

    const badHash = await post(form('approve', { contentHash: 'A'.repeat(64) }));
    expect(badHash.status).toBe(404);

    const badPath = await post(form('prepare'), { code: 'KP' });
    expect(badPath.status).toBe(404);
    const badVersion = await post(form('prepare'), { version: '0' });
    expect(badVersion.status).toBe(404);

    const noSession = await post(form('prepare'), { cookie: null });
    expect(noSession.status).toBe(303);
    expect(noSession.headers.get('location')).toBe(
      '/sign-in/ended?returnTo=%2Fdrives%2Fkp_cons_2024%2Fversions%2F2',
    );
    const badCookie = await post(form('prepare'), { cookie: 'short' });
    expect(badCookie.status).toBe(303);

    expect(actMock).not.toHaveBeenCalled();
  });

  it('TC-R1-29-92 (route) the token of 1 action does not send another action', async () => {
    const approveToken = formTokenOf(SESSION, CODE, '2', 'approve');
    const refuse = await post({ action: 'refuse', reason: 'No', token: approveToken });
    expect(refuse.status).toBe(403);
    expect(await refuse.text()).toContain(NO_ACCESS);
    const publish = await post({ action: 'publish', token: approveToken });
    expect(publish.status).toBe(403);
    const recheck = await post({
      action: 'recheck-approve',
      token: formTokenOf(SESSION, CODE, '2', 'recheck-refuse'),
    });
    expect(recheck.status).toBe(403);
    // An unknown action stays refused as before, whatever the token.
    expect((await post({ action: 'delete', token: approveToken })).status).toBe(404);
    expect(actMock).not.toHaveBeenCalled();
    // The token of the same action is accepted.
    actMock.mockResolvedValueOnce({ status: 200, body: { state: 'refused' } });
    const own = await post(form('refuse', { reason: 'No' }));
    expect(own.status).toBe(303);
    expect(actMock).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-29-75 (route) each action sends its body and goes back to the version page', async () => {
    const cases: [Record<string, string>, string, Record<string, string>, unknown, string][] = [
      [form('prepare'), 'prepare', {}, { state: 'prepared' }, 'prepared'],
      [
        form('approve', { contentHash: HASH }),
        'approve',
        { contentHash: HASH },
        { state: 'approved' },
        'approved',
      ],
      [
        form('refuse', { reason: 'ফি-এর অঙ্ক' }),
        'refuse',
        { reason: 'ফি-এর অঙ্ক' },
        { state: 'refused' },
        'refused',
      ],
      [form('publish'), 'publish', {}, { state: 'awaiting_recheck' }, 'awaiting_recheck'],
      [form('publish'), 'publish', {}, { state: 'published' }, 'published'],
      [form('recheck-approve', { reason: '' }), 'recheck-approve', {}, {}, 'recheck_approved'],
      [
        form('recheck-approve', { reason: 'OK' }),
        'recheck-approve',
        { reason: 'OK' },
        {},
        'recheck_approved',
      ],
      [
        form('recheck-refuse', { reason: 'No' }),
        'recheck-refuse',
        { reason: 'No' },
        {},
        'recheck_refused',
      ],
    ];
    for (const [fields, action, body, answer, notice] of cases) {
      actMock.mockReset();
      actMock.mockResolvedValue({ status: 200, body: answer });
      const res = await post(fields);
      expect(res.status, action).toBe(303);
      expect(res.headers.get('location'), action).toBe(`${PAGE}?notice=${notice}`);
      expect(actMock).toHaveBeenCalledTimes(1);
      const [token, forward, code, version, sent, sentBody] = actMock.mock.calls[0] ?? [];
      expect(token).toBe(SESSION);
      expect(forward).toMatchObject({ origin: ORIGIN, userAgent: 'prb-test/1.0' });
      expect([code, version, sent]).toEqual([CODE, '2', action]);
      expect(sentBody, action).toEqual(body);
    }
  });

  it('TC-R1-29-77 (route) a reason of a re-check approval that M refuses goes to the approval form', async () => {
    actMock.mockResolvedValueOnce({ status: 422, body: { error: 'reason_too_long' } });
    const approve = await post(form('recheck-approve', { reason: 'ক'.repeat(1001) }));
    expect(approve.status).toBe(303);
    expect(approve.headers.get('location')).toBe(`${PAGE}/recheck?notice=approval_reason_too_long`);
    // The refusal of a re-check keeps the notice of the refusal form.
    actMock.mockResolvedValueOnce({ status: 422, body: { error: 'reason_too_long' } });
    const refuse = await post(form('recheck-refuse', { reason: 'No' }));
    expect(refuse.headers.get('location')).toBe(`${PAGE}/recheck?notice=reason_too_long`);
  });

  it('TC-R1-108-136 (route) a person of the version goes back to the re-check page', async () => {
    actMock.mockResolvedValueOnce({ status: 403, body: { error: 'approver_took_part' } });
    const res = await post(form('recheck-approve'));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`${PAGE}/recheck?notice=took_part`);
  });

  it('TC-R1-108-130 (route) a writer of the draft goes back to the page of the form', async () => {
    const refused = { status: 403, body: { error: 'approver_changed_draft' } };
    for (const [fields, target] of [
      [form('recheck-approve'), `${PAGE}/recheck`],
      [form('approve', { contentHash: HASH }), PAGE],
      [form('refuse', { reason: 'No' }), PAGE],
    ] as const) {
      actMock.mockResolvedValueOnce(refused);
      const res = await post(fields);
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe(`${target}?notice=changed_draft`);
    }
  });

  it('TC-R1-29-79 (route) each answer of M maps to a page with no detail', async () => {
    const redirects: [unknown, number, string][] = [
      [{ error: 'invalid_state', state: 'approved' }, 409, `${PAGE}?notice=changed`],
      [{ error: 'content_changed' }, 409, `${PAGE}?notice=changed`],
      [{ error: 'version_in_progress', version: 2 }, 409, `${PAGE}?notice=in_progress&v=2`],
      [{ error: 'approver_is_preparer' }, 403, `${PAGE}?notice=own_version`],
      [{ error: 'test_candidates_failed' }, 422, `${PAGE}?notice=candidates_failed`],
      [{ error: 'recheck_stale' }, 409, `${PAGE}?notice=recheck_stale`],
    ];
    for (const [body, status, location] of redirects) {
      actMock.mockResolvedValueOnce({ status, body });
      const res = await post(form('approve', { contentHash: HASH }));
      expect(res.status, location).toBe(303);
      expect(res.headers.get('location')).toBe(location);
    }

    actMock.mockResolvedValueOnce({ status: 401, body: { error: 'unauthorized' } });
    const ended = await post(form('approve', { contentHash: HASH }));
    expect(ended.status).toBe(303);
    expect(ended.headers.get('location')).toBe(
      '/sign-in/ended?returnTo=%2Fdrives%2Fkp_cons_2024%2Fversions%2F2',
    );

    actMock.mockResolvedValueOnce({ status: 403, body: { error: 'forbidden' } });
    const forbidden = await post(form('approve', { contentHash: HASH }));
    expect(forbidden.status).toBe(403);
    expect(await forbidden.text()).toContain(NO_ACCESS);

    actMock.mockResolvedValueOnce({ status: 404, body: { error: 'version_not_found' } });
    expect((await post(form('prepare'))).status).toBe(404);

    actMock.mockResolvedValueOnce({
      status: 500,
      body: { error: 'internal_error', detail: 'select 1' },
    });
    const failed = await post(form('approve', { contentHash: HASH }));
    expect(failed.status).toBe(500);
    const failedText = await failed.text();
    expect(failedText).toContain(GENERIC);
    for (const detail of ['select', 'internal_error']) expect(failedText).not.toContain(detail);

    actMock.mockResolvedValueOnce({ status: 503, body: { error: 'recheck_unavailable' } });
    const unavailable = await post(form('publish'));
    expect(unavailable.status).toBe(503);
    expect(await unavailable.text()).toContain(RECHECK_503);

    actMock.mockResolvedValueOnce({ network: true });
    const network = await post(form('publish'));
    expect(network.status).toBe(503);
    const networkText = await network.text();
    expect(networkText).toContain(GENERIC);
    expect(networkText).not.toContain('ECONNREFUSED');

    actMock.mockResolvedValueOnce({ status: 400, body: { error: 'bad_request' } });
    expect((await post(form('prepare'))).status).toBe(500);
  });

  it('TC-R1-92-61 (route) the tick goes to M as true, and no other value does', async () => {
    for (const [extra, body] of [
      [{ includeLate: 'yes' }, { includeLate: true }],
      [
        { includeLate: 'yes', reason: 'OK' },
        { includeLate: true, reason: 'OK' },
      ],
      [{ includeLate: 'true' }, {}],
      [{ recheckId: '12' }, { recheckId: '12' }],
      [{ recheckId: 'x' }, {}],
      [{ includeLate: '' }, {}],
    ] as [Record<string, string>, Record<string, unknown>][]) {
      actMock.mockReset();
      actMock.mockResolvedValue({ status: 200, body: {} });
      await post(form('recheck-approve', extra));
      expect(actMock.mock.calls[0]?.[5]).toStrictEqual(body);
    }
    // The other forms do not send it.
    actMock.mockReset();
    actMock.mockResolvedValue({ status: 200, body: {} });
    await post(form('recheck-refuse', { reason: 'No', includeLate: 'yes' }));
    expect(actMock.mock.calls[0]?.[5]).toStrictEqual({ reason: 'No' });
  });

  it('TC-R1-92-63 (route) the answers of a long run and of late applications', async () => {
    actMock.mockResolvedValueOnce({
      status: 200,
      body: { driveCode: CODE, version: 2, state: 'approved', recheckRunning: true },
    });
    expect((await post(form('publish'))).headers.get('location')).toBe(
      `${PAGE}?notice=recheck_started`,
    );
    actMock.mockResolvedValueOnce({ status: 409, body: { error: 'recheck_running' } });
    expect((await post(form('publish'))).headers.get('location')).toBe(
      `${PAGE}?notice=recheck_running`,
    );
    // The tick is on the re-check page.
    for (const error of ['recheck_stale', 'recheck_too_many_late']) {
      actMock.mockResolvedValueOnce({ status: 409, body: { error } });
      expect((await post(form('recheck-approve'))).headers.get('location')).toBe(
        `${PAGE}/recheck?notice=${error}`,
      );
    }
  });

  it('TC-R1-56-15 the act route with the action withdraw', async () => {
    const REASON = 'The advertisement is cancelled by order 7/2026';
    const locations: string[] = [];
    const redirect = (res: Response): string => {
      const location = res.headers.get('location') ?? '';
      locations.push(location);
      return location;
    };

    // (a) The right token and a reason: 1 call with exactly the reason.
    actMock.mockResolvedValueOnce({
      status: 200,
      body: { driveCode: CODE, version: 2, state: 'withdrawn' },
    });
    const done = await post(form('withdraw', { reason: REASON }));
    expect(done.status).toBe(303);
    expect(redirect(done)).toBe(`${PAGE}?notice=withdrawn`);
    expect(actMock).toHaveBeenCalledTimes(1);
    const [, , code, version, action, body] = actMock.mock.calls[0] ?? [];
    expect([code, version, action]).toEqual([CODE, '2', 'withdraw']);
    expect(body).toStrictEqual({ reason: REASON });

    // (b) The token of another action, or no token: the 403 page, no call.
    actMock.mockClear();
    for (const token of [
      formTokenOf(SESSION, CODE, '2', 'approve'),
      formTokenOf(SESSION, CODE, '2', 'publish'),
      undefined,
    ]) {
      const fields: Record<string, string> = { action: 'withdraw', reason: REASON };
      if (token !== undefined) fields.token = token;
      const res = await post(fields);
      expect(res.status, String(token)).toBe(403);
      expect(await res.text()).toContain(NO_ACCESS);
    }

    // (c) No reason: the notice of the missing withdrawal reason, no call.
    for (const reason of ['', '   ']) {
      const res = await post(form('withdraw', { reason }));
      expect(res.status, JSON.stringify(reason)).toBe(303);
      expect(redirect(res)).toBe(`${PAGE}?notice=withdrawal_reason_required`);
    }

    // (d) 1001 code points: the notice reason_too_long, no call.
    const long = await post(form('withdraw', { reason: 'ক'.repeat(1001) }));
    expect(long.status).toBe(303);
    expect(redirect(long)).toBe(`${PAGE}?notice=reason_too_long`);

    // (g) The token of withdraw does not send another action.
    const approve = await post({
      action: 'approve',
      contentHash: HASH,
      token: formTokenOf(SESSION, CODE, '2', 'withdraw'),
    });
    expect(approve.status).toBe(403);
    expect(await approve.text()).toContain(NO_ACCESS);
    expect(actMock).not.toHaveBeenCalled();

    // (e) The answers of M (edit E3: invalid_state gives the notice changed).
    actMock.mockResolvedValueOnce({
      status: 409,
      body: { error: 'invalid_state', state: 'published' },
    });
    const changed = await post(form('withdraw', { reason: REASON }));
    expect(changed.status).toBe(303);
    expect(redirect(changed)).toBe(`${PAGE}?notice=changed`);

    actMock.mockResolvedValueOnce({ status: 422, body: { error: 'reason_required' } });
    const required = await post(form('withdraw', { reason: REASON }));
    expect(redirect(required)).toBe(`${PAGE}?notice=withdrawal_reason_required`);

    actMock.mockResolvedValueOnce({ status: 403, body: { error: 'forbidden' } });
    const forbidden = await post(form('withdraw', { reason: REASON }));
    expect(forbidden.status).toBe(403);
    expect(await forbidden.text()).toContain(NO_ACCESS);

    actMock.mockResolvedValueOnce({ status: 500, body: { error: 'x', detail: 'select * from t' } });
    actMock.mockResolvedValueOnce({ network: true });
    for (const name of ['500', 'network']) {
      const res = await post(form('withdraw', { reason: REASON }));
      expect([500, 503], name).toContain(res.status);
      const text = await res.text();
      expect(text, name).toContain(GENERIC);
      expect(text, name).not.toMatch(/select|ECONNREFUSED|127\.0\.0\.1|api-internal|_/);
    }

    // (f) 401: the sign-in path.
    actMock.mockResolvedValueOnce({ status: 401, body: { error: 'unauthorized' } });
    const ended = await post(form('withdraw', { reason: REASON }));
    expect(ended.status).toBe(303);
    expect(redirect(ended)).toBe('/sign-in/ended?returnTo=%2Fdrives%2Fkp_cons_2024%2Fversions%2F2');

    // No redirect target holds the token, a UUID or the reason.
    const token = formTokenOf(SESSION, CODE, '2', 'withdraw');
    for (const location of locations) {
      expect(location).not.toContain(token);
      expect(location).not.toContain(SESSION);
      expect(location).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
      expect(location).not.toContain('advertisement');
      expect(location).not.toContain(encodeURIComponent(REASON));
    }
  });
});
