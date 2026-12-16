// POST /duplicates/:id/act (R1-26 Task 12): the path, the session cookie, the action, the form
// token of the action, the reason checks before the call, the body of the call, and the redirect
// or the plain page of each answer of the admin group. actDuplicate is a spy: no network.
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import type { DuplicateAction } from '../lib/duplicate-view.js';
import { duplicateTokenOf } from '../lib/form-token.server.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  actDuplicate: vi.fn(),
}));

const { actDuplicate } = await import('../lib/admin-api.server.js');
const { POST } = await import('../app/duplicates/[id]/act/route.js');
const actMock = vi.mocked(actDuplicate);

const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const OTHER_SESSION = 'B'.repeat(43);
const ID = '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4';
const ID_2 = '1c8a4d2f-3e5b-4c6d-9e7f-8091a2b3c4d5';
const PAGE = `/duplicates/${ID}`;
const REQUEST_ID = '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const R1 = 'Same person: same photo and same address';
const U1 = 'Different persons: the photos and the signatures differ';
const NO_ACCESS = 'You do not have access to this page';
const FORWARD = {
  ip: '203.0.113.7',
  userAgent: 'prb-test/1.0',
  requestId: REQUEST_ID,
  origin: ORIGIN,
};

function post(
  fields: Record<string, string>,
  options: { cookie?: string | null; id?: string } = {},
): Promise<Response> {
  const id = options.id ?? ID;
  const headers = new Headers({
    'content-type': 'application/x-www-form-urlencoded',
    origin: ORIGIN,
    'user-agent': 'prb-test/1.0',
    'x-forwarded-for': '203.0.113.7',
    'x-prb-request-id': REQUEST_ID,
  });
  const cookie = options.cookie === undefined ? SESSION : options.cookie;
  if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
  const request = new NextRequest(`${ORIGIN}/duplicates/${id}/act`, {
    method: 'POST',
    headers,
    body: new URLSearchParams(fields).toString(),
  });
  return POST(request, { params: Promise.resolve({ id }) });
}

const token = (action: DuplicateAction, id = ID, session = SESSION): string =>
  duplicateTokenOf(session, id, action);

// The fields of a valid form of the action, with the token of the action.
function form(action: DuplicateAction, extra: Record<string, string> = {}): Record<string, string> {
  return { action, token: token(action), ...extra };
}

describe('POST /duplicates/:id/act', () => {
  beforeEach(() => {
    actMock.mockReset();
  });

  it('TC-R1-26-38 (route) a POST with no session cookie goes to the session end and makes no call', async () => {
    const answer = await post(form('confirm', { reason: R1 }), { cookie: null });
    expect(answer.status).toBe(303);
    expect(answer.headers.get('location')).toBe(`/sign-in/ended?returnTo=%2Fduplicates%2F${ID}`);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    const bad = await post(form('confirm', { reason: R1 }), { cookie: 'abc' });
    expect(bad.status).toBe(303);
    expect(bad.headers.get('location')).toBe(`/sign-in/ended?returnTo=%2Fduplicates%2F${ID}`);
    expect(actMock).not.toHaveBeenCalled();
  });

  it('TC-R1-26-40 (route) the token is bound to the session, the entry and the action, and the body has only the fields of the action', async () => {
    const refused = [
      // (a) the token of the refusal sends a confirm.
      await post({ action: 'confirm', token: token('refuse'), reason: R1 }),
      // (b) the token of the confirm sends an unlink.
      await post({ action: 'unlink', token: token('confirm'), reasonCode: 'other', reason: R1 }),
      // (d) the token of another entry.
      await post({ action: 'confirm', token: token('confirm', ID_2), reason: R1 }),
      // (f) no token.
      await post({ action: 'confirm', reason: R1 }),
      // (g) the token of another session.
      await post({ action: 'confirm', token: token('confirm', ID, OTHER_SESSION), reason: R1 }),
    ];
    for (const answer of refused) {
      expect(answer.status).toBe(403);
      expect(await answer.text()).toContain(NO_ACCESS);
      expect(answer.headers.get('cache-control')).toBe('no-store');
    }
    // (c) an action that is not known, (e) a path that is not an entry ID.
    const merge = await post({ action: 'merge', token: token('confirm'), reason: R1 });
    expect(merge.status).toBe(404);
    const badPath = await post(form('confirm', { reason: R1 }), { id: 'abc' });
    expect(badPath.status).toBe(404);
    expect(actMock).not.toHaveBeenCalled();

    // (h) the extra fields of the browser do not go into the body.
    actMock.mockResolvedValueOnce({ status: 200, body: { id: ID, status: 'duplicate' } });
    const done = await post(
      form('confirm', {
        reason: R1,
        accountA: '5e0f2a1b-9c8d-4e7f-a6b5-c4d3e2f1a0b9',
        status: 'open',
        decidedBy: '7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d',
        decision: 'not_duplicate',
      }),
    );
    expect(done.status).toBe(303);
    expect(done.headers.get('location')).toBe(`${PAGE}?notice=confirmed`);
    expect(actMock).toHaveBeenCalledTimes(1);
    expect(actMock).toHaveBeenCalledWith(SESSION, FORWARD, ID, 'confirm', {
      decision: 'duplicate',
      reason: R1,
    });

    // The path ID in capital letters: the token of the ID in lower case, and the page in lower case.
    actMock.mockResolvedValueOnce({ status: 200, body: { id: ID, status: 'not_duplicate' } });
    const upper = await post(form('refuse', { reason: R1 }), { id: ID.toUpperCase() });
    expect(upper.headers.get('location')).toBe(`${PAGE}?notice=refused`);
    expect(actMock).toHaveBeenLastCalledWith(SESSION, FORWARD, ID, 'refuse', {
      decision: 'not_duplicate',
      reason: R1,
    });
  });

  it('TC-R1-26-43 (route) the reason and the reason code are checked before the call', async () => {
    const confirmError = (code: string): string => `${PAGE}?form=confirm&error=${code}`;
    for (const reason of ['', '   ', '\t\n ']) {
      const answer = await post(form('confirm', { reason }));
      expect(answer.status, JSON.stringify(reason)).toBe(303);
      expect(answer.headers.get('location')).toBe(confirmError('reason_required'));
    }
    const long = await post(form('confirm', { reason: 'a'.repeat(1001) }));
    expect(long.headers.get('location')).toBe(confirmError('reason_too_long'));
    const unlinkCode = await post(form('unlink', { reasonCode: '', reason: U1 }));
    expect(unlinkCode.headers.get('location')).toBe(
      `${PAGE}?form=unlink&error=reason_code_invalid`,
    );
    const unlinkReason = await post(form('unlink', { reasonCode: 'other', reason: '' }));
    expect(unlinkReason.headers.get('location')).toBe(`${PAGE}?form=unlink&error=reason_required`);
    const both = await post(form('unlink', { reasonCode: '  ', reason: ' ' }));
    expect(both.headers.get('location')).toBe(
      `${PAGE}?form=unlink&error=reason_code_invalid&error=reason_required`,
    );
    expect(actMock).not.toHaveBeenCalled();

    // (e) 1000 code points of Bengali text: 1 call with the reason byte-equal.
    const bengali = 'কি'.repeat(500);
    actMock.mockResolvedValueOnce({ status: 200, body: {} });
    const sent = await post(form('confirm', { reason: bengali }));
    expect(sent.headers.get('location')).toBe(`${PAGE}?notice=confirmed`);
    expect(actMock).toHaveBeenLastCalledWith(SESSION, FORWARD, ID, 'confirm', {
      decision: 'duplicate',
      reason: bengali,
    });

    // (g) a code that is not in the list goes to the admin group, which refuses it.
    actMock.mockResolvedValueOnce({ status: 422, body: { error: 'reason_code_invalid' } });
    const merge = await post(form('unlink', { reasonCode: 'merge', reason: U1 }));
    expect(merge.headers.get('location')).toBe(`${PAGE}?form=unlink&error=reason_code_invalid`);
    expect(actMock).toHaveBeenLastCalledWith(SESSION, FORWARD, ID, 'unlink', {
      reasonCode: 'merge',
      reason: U1,
    });

    // (i) 1000 emoji (1000 code points): 1 call.
    const emoji = '😀'.repeat(1000);
    actMock.mockResolvedValueOnce({ status: 200, body: { stillLinked: false } });
    const unlinked = await post(form('unlink', { reasonCode: 'other', reason: emoji }));
    expect(unlinked.headers.get('location')).toBe(`${PAGE}?notice=unlinked`);
    expect(actMock).toHaveBeenLastCalledWith(SESSION, FORWARD, ID, 'unlink', {
      reasonCode: 'other',
      reason: emoji,
    });
    expect(actMock).toHaveBeenCalledTimes(3);
  });

  it('TC-R1-26-53 (route) each answer of the admin group gives its redirect or its plain page', async () => {
    const cases: [
      DuplicateAction,
      { status: number; body: unknown } | { network: true },
      number,
      string,
    ][] = [
      ['confirm', { status: 200, body: {} }, 303, `${PAGE}?notice=confirmed`],
      ['refuse', { status: 200, body: {} }, 303, `${PAGE}?notice=refused`],
      ['unlink', { status: 200, body: { stillLinked: false } }, 303, `${PAGE}?notice=unlinked`],
      [
        'unlink',
        { status: 200, body: { stillLinked: true } },
        303,
        `${PAGE}?notice=unlinked-still-linked`,
      ],
      [
        'confirm',
        { status: 409, body: { error: 'duplicate_already_decided' } },
        303,
        `${PAGE}?notice=already-decided`,
      ],
      [
        'unlink',
        { status: 409, body: { error: 'duplicate_not_linked' } },
        303,
        `${PAGE}?notice=not-linked`,
      ],
      [
        'confirm',
        { status: 422, body: { error: 'reason_too_long' } },
        303,
        `${PAGE}?form=confirm&error=reason_too_long`,
      ],
      ['refuse', { status: 401, body: null }, 303, `/sign-in/ended?returnTo=%2Fduplicates%2F${ID}`],
      ['confirm', { status: 403, body: { error: 'forbidden' } }, 403, NO_ACCESS],
      [
        'confirm',
        { status: 404, body: { error: 'duplicate_not_found' } },
        404,
        'Duplicate pair not found',
      ],
      [
        'confirm',
        { status: 500, body: { error: 'internal_error' } },
        500,
        'The action cannot be done now',
      ],
      ['confirm', { status: 409, body: { error: 'zz_zz' } }, 500, 'The action cannot be done now'],
      ['confirm', { network: true }, 503, 'The action cannot be done now'],
    ];
    for (const [action, result, status, expected] of cases) {
      actMock.mockResolvedValueOnce(result);
      const fields =
        action === 'unlink'
          ? form(action, { reasonCode: 'other', reason: U1 })
          : form(action, { reason: R1 });
      const answer = await post(fields);
      const label = `${action} ${JSON.stringify(result)}`;
      expect(answer.status, label).toBe(status);
      expect(answer.headers.get('cache-control'), label).toBe('no-store');
      const body = await answer.text();
      if (status === 303) expect(answer.headers.get('location'), label).toBe(expected);
      else expect(body, label).toContain(expected);
      if (status >= 500) {
        expect(body).toContain('The action cannot be done now. Try again later.');
        expect(body).toContain(`Request ID: ${REQUEST_ID}`);
      }
      for (const text of ['internal_error', 'duplicate_', R1, U1]) {
        expect(body.includes(text), `${label} has ${text}`).toBe(false);
      }
    }
  });

  it('TC-R1-26-48 (route) a gateway answer 502, 503 or 504 (the admin group does not answer) gives 503', async () => {
    for (const status of [502, 503, 504]) {
      actMock.mockResolvedValueOnce({ status, body: null });
      const answer = await post(form('confirm', { reason: R1 }));
      expect(answer.status, String(status)).toBe(503);
      const body = await answer.text();
      expect(body).toContain('The action cannot be done now. Try again later.');
      expect(body).toContain(`Request ID: ${REQUEST_ID}`);
    }
  });

  it('TC-R1-26-83 (route) each 303 keeps only the parsed queue filters of the form', async () => {
    const K = `${'A'.repeat(20)}.0123456789abcdef`;
    const queue = { status: 'open', age: '7' };
    // The success notice: the filters after the notice, in the order of queueHref.
    actMock.mockResolvedValueOnce({ status: 200, body: { id: ID, status: 'duplicate' } });
    const done = await post(form('confirm', { reason: R1, age: '7', status: 'open' }));
    expect(done.status).toBe(303);
    expect(done.headers.get('location')).toBe(`${PAGE}?notice=confirmed&status=open&age=7`);
    // The token of the action is the same with the filters: the call is made.
    expect(actMock).toHaveBeenCalledTimes(1);
    expect(actMock).toHaveBeenLastCalledWith(SESSION, FORWARD, ID, 'confirm', {
      decision: 'duplicate',
      reason: R1,
    });

    // All 4 values.
    actMock.mockResolvedValueOnce({ status: 200, body: { id: ID, status: 'not_duplicate' } });
    const all = await post(
      form('refuse', { reason: R1, status: 'duplicate', drive: 'kpsi26', age: '30', cursor: K }),
    );
    expect(all.headers.get('location')).toBe(
      `${PAGE}?notice=refused&status=duplicate&drive=kpsi26&age=30&cursor=${K}`,
    );

    // Hostile values are dropped; a valid value next to them stays.
    const hostile = {
      drive: '//evil.example',
      status: 'x',
      age: 'https://evil.example/',
      cursor: 'a\r\nSet-Cookie: x=1',
    };
    actMock.mockResolvedValueOnce({ status: 200, body: { id: ID, status: 'duplicate' } });
    const bad = await post(form('confirm', { reason: R1, ...hostile }));
    expect(bad.headers.get('location')).toBe(`${PAGE}?notice=confirmed`);
    actMock.mockResolvedValueOnce({ status: 200, body: { id: ID, status: 'duplicate' } });
    const mixed = await post(form('confirm', { reason: R1, ...hostile, age: '7' }));
    expect(mixed.headers.get('location')).toBe(`${PAGE}?notice=confirmed&status=open&age=7`);
    actMock.mockResolvedValueOnce({ status: 200, body: { id: ID, status: 'duplicate' } });
    const url = await post(
      form('confirm', { reason: R1, status: 'https://evil.example/duplicates?status=open' }),
    );
    expect(url.headers.get('location')).toBe(`${PAGE}?notice=confirmed`);

    // The form error before the call, and the form error and the notice of the admin group.
    const empty = await post(form('confirm', { reason: '', ...queue }));
    expect(empty.headers.get('location')).toBe(
      `${PAGE}?form=confirm&error=reason_required&status=open&age=7`,
    );
    actMock.mockResolvedValueOnce({ status: 422, body: { error: 'reason_too_long' } });
    const long = await post(form('confirm', { reason: R1, ...queue }));
    expect(long.headers.get('location')).toBe(
      `${PAGE}?form=confirm&error=reason_too_long&status=open&age=7`,
    );
    actMock.mockResolvedValueOnce({ status: 409, body: { error: 'duplicate_already_decided' } });
    const decided = await post(form('confirm', { reason: R1, ...queue }));
    expect(decided.headers.get('location')).toBe(
      `${PAGE}?notice=already-decided&status=open&age=7`,
    );
    // The session end: the pair page with the filters in returnTo.
    actMock.mockResolvedValueOnce({ status: 401, body: { error: 'unauthorized' } });
    const ended = await post(form('confirm', { reason: R1, ...queue }));
    expect(ended.headers.get('location')).toBe(
      `/sign-in/ended?returnTo=${encodeURIComponent(`${PAGE}?status=open&age=7`)}`,
    );
    const noCookie = await post(form('confirm', { reason: R1, ...queue }), { cookie: null });
    expect(noCookie.headers.get('location')).toBe(
      `/sign-in/ended?returnTo=${encodeURIComponent(`${PAGE}?status=open&age=7`)}`,
    );

    // Each Location is a relative path of the pair page, with no hostile text.
    for (const answer of [done, all, bad, mixed, url, empty, long, decided]) {
      const location = answer.headers.get('location') ?? '';
      expect(location.startsWith(`${PAGE}?`), location).toBe(true);
      for (const absent of ['//', 'evil', '\r', '\n', 'Set-Cookie']) {
        expect(location.includes(absent), `${location} ${absent}`).toBe(false);
      }
    }
  });
});
