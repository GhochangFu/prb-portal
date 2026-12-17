// POST /holds/:drive/:id/act (R1-68 Task 13): the path, the session cookie, the form token, the
// checks of the decision and the reason before the call, the body of the call, and the redirect or
// the plain page of each answer of the admin group. actHold is a spy: no network.
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import { holdTokenOf } from '../lib/form-token.server.js';
import type { ActAnswer } from '../lib/hold-view.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  actHold: vi.fn(),
}));

const { actHold } = await import('../lib/admin-api.server.js');
const { POST } = await import('../app/holds/[drive]/[id]/act/route.js');
const actMock = vi.mocked(actHold);

const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const OTHER_SESSION = 'B'.repeat(43);
const DRIVE = 'kpsi26';
const ID = '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4';
const ID_2 = '1c8a4d2f-3e5b-4c6d-9e7f-8091a2b3c4d5';
const PAGE = `/holds/${DRIVE}/${ID}`;
const ENDED = `/sign-in/ended?returnTo=${encodeURIComponent(PAGE)}`;
const REQUEST_ID = '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const RD = 'Same person: the first application stays valid';
const NO_ACCESS = 'You do not have access to this page';
const FORWARD = {
  ip: '203.0.113.7',
  userAgent: 'prb-test/1.0',
  requestId: REQUEST_ID,
  origin: ORIGIN,
};

function post(
  fields: Record<string, string>,
  options: { cookie?: string | null; drive?: string; id?: string } = {},
): Promise<Response> {
  const drive = options.drive ?? DRIVE;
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
  const request = new NextRequest(`${ORIGIN}/holds/${drive}/${id}/act`, {
    method: 'POST',
    headers,
    body: new URLSearchParams(fields).toString(),
  });
  return POST(request, { params: Promise.resolve({ drive, id }) });
}

const token = (drive = DRIVE, id = ID, session = SESSION): string =>
  holdTokenOf(session, drive, id);

function form(extra: Record<string, string>): Record<string, string> {
  return { token: token(), ...extra };
}

describe('POST /holds/:drive/:id/act', () => {
  beforeEach(() => {
    actMock.mockReset();
  });

  it('TC-R1-68-78 (route) an empty reason gives 303 with the form error and no call', async () => {
    for (const reason of ['', '   ', '\t\n ']) {
      const answer = await post(form({ decision: 'cancel', reason }));
      expect(answer.status, JSON.stringify(reason)).toBe(303);
      expect(answer.headers.get('location')).toBe(`${PAGE}?form=decision&error=reason_required`);
      expect(answer.headers.get('cache-control')).toBe('no-store');
    }
    const long = await post(form({ decision: 'cancel', reason: 'a'.repeat(1001) }));
    expect(long.headers.get('location')).toBe(`${PAGE}?form=decision&error=reason_too_long`);
    const none = await post(form({ reason: '' }));
    expect(none.headers.get('location')).toBe(
      `${PAGE}?form=decision&error=decision_required&error=reason_required`,
    );
    const lift = await post(form({ decision: 'lift', reason: RD }));
    expect(lift.headers.get('location')).toBe(`${PAGE}?form=decision&error=decision_required`);
    expect(actMock).not.toHaveBeenCalled();

    // A 422 of the admin group gives the same form error.
    actMock.mockResolvedValueOnce({ status: 422, body: { error: 'reason_too_long' } });
    const refused = await post(form({ decision: 'release', reason: RD }));
    expect(refused.headers.get('location')).toBe(`${PAGE}?form=decision&error=reason_too_long`);
  });

  it('TC-R1-68-83 (route) a good form posts 1 call and answers 303 with the notice cancelled', async () => {
    actMock.mockResolvedValueOnce({ status: 200, body: { id: ID, state: 'cancelled' } });
    const answer = await post(
      form({
        decision: 'cancel',
        reason: RD,
        // Fields of the browser that never go into the body.
        state: 'submitted',
        applicationId: '42',
        decidedBy: '7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d',
      }),
    );
    expect(answer.status).toBe(303);
    expect(answer.headers.get('location')).toBe(`${PAGE}?notice=cancelled`);
    expect(answer.headers.get('cache-control')).toBe('no-store');
    expect(actMock).toHaveBeenCalledTimes(1);
    expect(actMock).toHaveBeenCalledWith(SESSION, FORWARD, DRIVE, ID, {
      decision: 'cancel',
      reason: RD,
    });

    // The path ID in capital letters: the token of the ID in lower case, the page in lower case.
    actMock.mockResolvedValueOnce({ status: 200, body: { id: ID, state: 'submitted' } });
    const upper = await post(form({ decision: 'release', reason: RD }), {
      id: ID.toUpperCase(),
    });
    expect(upper.headers.get('location')).toBe(`${PAGE}?notice=released`);
    expect(actMock).toHaveBeenLastCalledWith(SESSION, FORWARD, DRIVE, ID, {
      decision: 'release',
      reason: RD,
    });

    // 1000 code points of Bengali text: the reason is byte-equal.
    const bengali = 'কি'.repeat(500);
    actMock.mockResolvedValueOnce({ status: 200, body: {} });
    await post(form({ decision: 'cancel', reason: bengali }));
    expect(actMock).toHaveBeenLastCalledWith(SESSION, FORWARD, DRIVE, ID, {
      decision: 'cancel',
      reason: bengali,
    });
  });

  it('TC-R1-68-80 (route) a 409 answers 303 with the notice already-decided', async () => {
    actMock.mockResolvedValueOnce({ status: 409, body: { error: 'hold_already_decided' } });
    const answer = await post(form({ decision: 'cancel', reason: 'Wrong application' }));
    expect(answer.status).toBe(303);
    expect(answer.headers.get('location')).toBe(`${PAGE}?notice=already-decided`);

    // Each other answer of the admin group.
    const cases: [ActAnswer, number, string][] = [
      [{ status: 401, body: null }, 303, ENDED],
      [{ status: 404, body: { error: 'hold_not_found' } }, 404, 'Held application not found'],
      [{ status: 409, body: { error: 'zz_zz' } }, 500, 'The action cannot be done now'],
      [{ status: 500, body: { error: 'internal_error' } }, 500, 'The action cannot be done now'],
      [{ status: 502, body: null }, 503, 'The action cannot be done now'],
      [{ status: 504, body: null }, 503, 'The action cannot be done now'],
      [{ network: true }, 503, 'The action cannot be done now'],
    ];
    for (const [result, status, expected] of cases) {
      actMock.mockResolvedValueOnce(result);
      const res = await post(form({ decision: 'release', reason: RD }));
      const label = JSON.stringify(result);
      expect(res.status, label).toBe(status);
      expect(res.headers.get('cache-control'), label).toBe('no-store');
      const body = await res.text();
      if (status === 303) expect(res.headers.get('location'), label).toBe(expected);
      else expect(body, label).toContain(expected);
      if (status >= 500) {
        expect(body).toContain('The action cannot be done now. Try again later.');
        expect(body).toContain(`Request ID: ${REQUEST_ID}`);
      }
      for (const text of ['internal_error', 'hold_', RD]) {
        expect(body.includes(text), `${label} has ${text}`).toBe(false);
      }
    }
  });

  it('TC-R1-68-79 (route) no session, a bad token, a bad path and a 403 of the admin group', async () => {
    // No session cookie, or a cookie of a bad form: the session end, no call.
    for (const cookie of [null, 'abc']) {
      const answer = await post(form({ decision: 'release', reason: RD }), { cookie });
      expect(answer.status).toBe(303);
      expect(answer.headers.get('location')).toBe(ENDED);
    }
    // A token of another session, drive or hold, or no token: 403 with no name and no number.
    for (const fields of [
      { decision: 'release', reason: RD, token: token(DRIVE, ID, OTHER_SESSION) },
      { decision: 'release', reason: RD, token: token('wbpc26') },
      { decision: 'release', reason: RD, token: token(DRIVE, ID_2) },
      { decision: 'release', reason: RD },
    ]) {
      const answer = await post(fields);
      expect(answer.status).toBe(403);
      expect(answer.headers.get('cache-control')).toBe('no-store');
      const body = await answer.text();
      expect(body).toContain(NO_ACCESS);
      for (const text of ['TN24', 'ANANYA', RD]) expect(body).not.toContain(text);
    }
    // A path that is not a drive and a hold ID: 404.
    for (const path of [
      { drive: 'KPSI26', id: ID },
      { drive: "kpsi26' OR '1'='1", id: ID },
      { drive: DRIVE, id: 'abc' },
    ]) {
      const answer = await post(form({ decision: 'release', reason: RD }), path);
      expect(answer.status, JSON.stringify(path)).toBe(404);
    }
    expect(actMock).not.toHaveBeenCalled();

    // The admin group refuses (no hold.decide for the drive): 403.
    actMock.mockResolvedValueOnce({ status: 403, body: { error: 'forbidden' } });
    const refused = await post(form({ decision: 'release', reason: RD }));
    expect(refused.status).toBe(403);
    expect(await refused.text()).toContain(NO_ACCESS);
    expect(actMock).toHaveBeenCalledTimes(1);
  });
});
