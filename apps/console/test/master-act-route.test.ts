// The 2 act routes of the master data (R1-107 Task 7): POST /master-data/:list/act (add) and POST
// /master-data/:list/:code/act (names, active, unit). The path, the session cookie, the form token,
// the checks before the call, the body of the call, and the redirect or the plain page of each
// answer. actMaster is a spy: no network.
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import { masterTokenOf } from '../lib/form-token.server.js';
import type { ActAnswer } from '../lib/hold-view.js';
import type { MasterAction } from '../lib/master-view.js';
import { endedPath } from '../lib/session-ended.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  actMaster: vi.fn(),
}));

const { actMaster } = await import('../lib/admin-api.server.js');
const { POST: addPost } = await import('../app/master-data/[list]/act/route.js');
const { POST: rowPost } = await import('../app/master-data/[list]/[code]/act/route.js');
const actMock = vi.mocked(actMaster);

const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const OTHER_SESSION = 'B'.repeat(43);
const REQUEST_ID = '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const VERSION = '2026-12-23T10:11:12.123456Z';
const REASON = 'REASON-MARK-7';
const NUL = String.fromCharCode(0);
const NO_ACCESS = 'You do not have access to this page';
const CALL = {
  token: SESSION,
  forward: {
    ip: '203.0.113.7',
    userAgent: 'prb-test/1.0',
    requestId: REQUEST_ID,
    origin: ORIGIN,
  },
};

type Fields = Record<string, string>;

function post(
  list: string,
  code: string | null,
  fields: Fields,
  cookie: string | null = SESSION,
): Promise<Response> {
  const headers = new Headers({
    'content-type': 'application/x-www-form-urlencoded',
    origin: ORIGIN,
    'user-agent': 'prb-test/1.0',
    'x-forwarded-for': '203.0.113.7',
    'x-prb-request-id': REQUEST_ID,
  });
  if (cookie !== null) headers.set('cookie', `__Host-prb_staff=${cookie}`);
  const request = new NextRequest(`${ORIGIN}/master-data/x/act`, {
    method: 'POST',
    headers,
    body: new URLSearchParams(fields).toString(),
  });
  return code === null
    ? addPost(request, { params: Promise.resolve({ list }) })
    : rowPost(request, { params: Promise.resolve({ list, code }) });
}

// A form with its good token.
function send(
  list: string,
  code: string | null,
  action: MasterAction,
  fields: Fields,
): Promise<Response> {
  return post(list, code, { token: masterTokenOf(SESSION, list, code, action), action, ...fields });
}

const ADD: Fields = {
  code: 'TP113',
  parent: 'TS11',
  unit: '17',
  nameEn: 'New PS',
  nameBn: 'নতুন থানা',
  reason: REASON,
};
const NAMES: Fields = { nameEn: 'Nadia', nameBn: 'নদিয়া', version: VERSION, reason: REASON };

const good = (active = true): ActAnswer => ({ status: 200, body: { row: { active } } });
const refused = (status: number, error: string): ActAnswer => ({ status, body: { error } });

function location(res: Response): string | null {
  expect(res.status).toBe(303);
  expect(res.headers.get('cache-control')).toBe('no-store');
  return res.headers.get('location');
}

describe('the act routes of the master data', () => {
  beforeEach(() => {
    actMock.mockReset();
  });

  it('TC-R1-107-63 a form with no good form token gives 403, a bad path gives 404, with no call', async () => {
    const token = (
      list: string,
      code: string | null,
      action: MasterAction,
      session = SESSION,
    ): Fields => ({ token: masterTokenOf(session, list, code, action) });
    const names = { action: 'names', ...NAMES };
    const forms: [string, Fields][] = [
      ['no token', names],
      ['an empty token', { ...names, token: '' }],
      ['another row', { ...names, ...token('districts', 'TD2', 'names') }],
      ['another list', { ...names, ...token('subdivisions', 'TD1', 'names') }],
      ['another action', { ...names, ...token('districts', 'TD1', 'active') }],
      ['the add form', { ...names, ...token('districts', null, 'add') }],
      ['another session', { ...names, ...token('districts', 'TD1', 'names', OTHER_SESSION) }],
    ];
    for (const [label, fields] of forms) {
      const res = await post('districts', 'TD1', fields);
      expect(res.status, label).toBe(403);
      expect(res.headers.get('cache-control'), label).toBe('no-store');
      const body = await res.text();
      expect(body, label).toContain(NO_ACCESS);
      expect(body, label).not.toContain(REASON);
    }
    for (const [label, fields] of [
      ['no token', ADD],
      ['another list', { ...ADD, ...token('subdivisions', null, 'add') }],
      ['a row', { ...ADD, ...token('police-stations', 'TP113', 'names') }],
      ['another session', { ...ADD, ...token('police-stations', null, 'add', OTHER_SESSION) }],
    ] as const) {
      expect((await post('police-stations', null, fields)).status, label).toBe(403);
    }
    // A bad list or a bad code in the path, also with the token of that path.
    for (const [list, code] of [
      ['districts', 'td1'],
      ['districts', "TD1' OR '1'='1"],
      ['states', 'TD1'],
      ['police_station', 'TP111'],
      ['States', 'IN-WB'],
    ] as const) {
      const res = await send(list, code, 'names', NAMES);
      expect(res.status, `${list} ${code}`).toBe(404);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
    expect((await send('candidate_profile', null, 'add', ADD)).status).toBe(404);
    // An action that the row does not have.
    expect((await send('districts', 'TD1', 'unit', NAMES)).status).toBe(404);
    expect((await send('districts', 'TD1', 'add', NAMES)).status).toBe(404);
    expect(actMock).not.toHaveBeenCalled();
  });

  it('TC-R1-107-63 (route) no session cookie gives the sign-in, with no call', async () => {
    for (const cookie of [null, 'abc']) {
      expect(location(await post('districts', 'TD1', NAMES, cookie))).toBe(
        endedPath('/master-data/districts/TD1'),
      );
      expect(location(await post('districts', null, ADD, cookie))).toBe(
        endedPath('/master-data/districts/new'),
      );
    }
    expect(actMock).not.toHaveBeenCalled();
  });

  it('TC-R1-107-63 (route) a good add sends the fields of the list and opens the new row', async () => {
    actMock.mockResolvedValue({ status: 201, body: {} });
    // `active` and `version` are not fields of the add form.
    const sent = { ...ADD, active: 'false', version: VERSION };
    expect(location(await send('police-stations', null, 'add', sent))).toBe(
      '/master-data/police-stations/TP113?notice=added',
    );
    expect(actMock).toHaveBeenCalledTimes(1);
    const names = { nameEn: 'New PS', nameBn: 'নতুন থানা', reason: REASON };
    expect(actMock).toHaveBeenLastCalledWith(
      { list: 'police-stations', code: null, action: 'add' },
      { code: 'TP113', parent: 'TS11', commissionerate: '17', ...names },
      CALL,
    );
    // No commissionerate: null.
    await send('police-stations', null, 'add', { ...ADD, unit: '' });
    expect(actMock.mock.calls.at(-1)?.[1]).toEqual({
      code: 'TP113',
      parent: 'TS11',
      commissionerate: null,
      ...names,
    });
    // A list with no parent and no commissionerate sends none of the 2 keys.
    await send('districts', null, 'add', { ...ADD, code: 'TD3' });
    expect(actMock.mock.calls.at(-1)?.[1]).toEqual({ code: 'TD3', ...names });
    await send('subdivisions', null, 'add', { ...ADD, code: 'TS31', parent: 'TD1' });
    expect(actMock.mock.calls.at(-1)?.[1]).toEqual({ code: 'TS31', parent: 'TD1', ...names });
  });

  it('TC-R1-107-63 (route) the change forms send a boolean, a null and the version', async () => {
    const page = '/master-data/police-stations/TP111';
    const target = { list: 'police-stations', code: 'TP111' };
    actMock.mockResolvedValueOnce(good());
    expect(location(await send('police-stations', 'TP111', 'names', NAMES))).toBe(
      `${page}?notice=renamed`,
    );
    expect(actMock).toHaveBeenLastCalledWith({ ...target, action: 'names' }, NAMES, CALL);

    for (const active of [false, true]) {
      actMock.mockResolvedValueOnce(good(active));
      const fields = { active: String(active), version: VERSION, reason: REASON };
      expect(location(await send('police-stations', 'TP111', 'active', fields))).toBe(
        `${page}?notice=${active ? 'active' : 'inactive'}`,
      );
      expect(actMock).toHaveBeenLastCalledWith(
        { ...target, action: 'active' },
        { active, version: VERSION, reason: REASON },
        CALL,
      );
    }

    for (const unit of ['17', '']) {
      actMock.mockResolvedValueOnce(good());
      const fields = { unit, version: VERSION, reason: REASON };
      expect(location(await send('police-stations', 'TP111', 'unit', fields))).toBe(
        `${page}?notice=unit`,
      );
      expect(actMock).toHaveBeenLastCalledWith(
        { ...target, action: 'unit' },
        { commissionerate: unit === '' ? null : unit, version: VERSION, reason: REASON },
        CALL,
      );
    }
    expect(actMock).toHaveBeenCalledTimes(5);
  });

  it('TC-R1-107-63 (route) a form error before the call goes back to the form, with no call', async () => {
    const add = await send('subdivisions', null, 'add', {
      ...ADD,
      code: 'ts 1',
      parent: '',
      unit: '',
      nameEn: '',
      reason: ' ',
    });
    const to = new URL(location(add) ?? '', ORIGIN);
    expect(to.pathname).toBe('/master-data/subdivisions/new');
    // The typed values stay (P16), the reason does not.
    expect([...to.searchParams]).toEqual([
      ['form', 'add'],
      ['error', 'master_code_invalid'],
      ['error', 'master_parent_unknown'],
      ['error', 'name_en_invalid'],
      ['error', 'reason_required'],
      ['code', 'ts 1'],
      ['nameBn', 'নতুন থানা'],
    ]);
    expect(location(await send('districts', 'TD1', 'names', { ...NAMES, nameBn: ' ' }))).toBe(
      '/master-data/districts/TD1?form=names&error=name_bn_invalid',
    );
    expect(
      location(
        await send('districts', 'TD1', 'active', { active: 'false', version: VERSION, reason: '' }),
      ),
    ).toBe('/master-data/districts/TD1/active?form=active&error=reason_required');
    expect(
      location(
        await send('police-stations', 'TP111', 'unit', {
          unit: 'x y',
          version: VERSION,
          reason: 'a'.repeat(1001),
        }),
      ),
    ).toBe(
      '/master-data/police-stations/TP111?form=unit&error=master_commissionerate_unknown&error=reason_too_long',
    );
    expect(actMock).not.toHaveBeenCalled();
  });

  it('TC-R1-107-63 (route) a value that no form of the console sends gives a plain 400, with no call', async () => {
    const active = { active: 'false', version: VERSION, reason: REASON };
    const answers = [
      await send('districts', 'TD1', 'names', { ...NAMES, version: 'x' }),
      await send('districts', 'TD1', 'names', { ...NAMES, version: '' }),
      await send('districts', 'TD1', 'names', { ...NAMES, nameEn: `a${NUL}` }),
      await send('districts', 'TD1', 'names', { ...NAMES, nameBn: `ক${NUL}` }),
      await send('districts', 'TD1', 'names', { ...NAMES, reason: `a${NUL}` }),
      await send('districts', 'TD1', 'active', { ...active, active: '0' }),
      await send('districts', 'TD1', 'active', { ...active, active: '' }),
      await send('districts', null, 'add', { ...ADD, nameEn: `a${NUL}` }),
      await send('districts', null, 'add', { ...ADD, reason: `a${NUL}` }),
    ];
    for (const [index, res] of answers.entries()) {
      expect(res.status, String(index)).toBe(400);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.text()).not.toContain(REASON);
    }
    expect(actMock).not.toHaveBeenCalled();
  });

  it('TC-R1-107-63 (route) each refusal of the admin group gives its answer', async () => {
    const page = '/master-data/districts/TD1';
    const failed = 'The action cannot be done now';
    const cases: [ActAnswer, number, string][] = [
      [refused(409, 'master_changed'), 303, `${page}?notice=changed`],
      [refused(409, 'no_change'), 303, `${page}?notice=no-change`],
      [refused(409, 'master_wb_required'), 303, '/master-data?notice=load-first'],
      [refused(422, 'master_name_invalid'), 303, `${page}?form=names&error=master_name_invalid`],
      [refused(422, 'reason_too_long'), 303, `${page}?form=names&error=reason_too_long`],
      [refused(401, 'unauthorized'), 303, endedPath(page)],
      [refused(403, 'forbidden'), 403, NO_ACCESS],
      [refused(404, 'master_not_found'), 404, 'Row not found'],
      [refused(500, 'internal_error'), 500, failed],
      [refused(503, 'masters_busy'), 503, failed],
      [{ network: true }, 503, failed],
    ];
    for (const [answer, status, expected] of cases) {
      actMock.mockResolvedValueOnce(answer);
      const res = await send('districts', 'TD1', 'names', NAMES);
      const label = JSON.stringify(answer);
      expect(res.status, label).toBe(status);
      expect(res.headers.get('cache-control'), label).toBe('no-store');
      if (status === 303) {
        expect(res.headers.get('location'), label).toBe(expected);
        continue;
      }
      const body = await res.text();
      expect(body, label).toContain(expected);
      for (const text of ['internal_error', 'masters_busy', 'master_', REASON]) {
        expect(body.includes(text), `${label} has ${text}`).toBe(false);
      }
    }

    // The page "make inactive" shows why the row stays active.
    for (const error of ['master_in_use', 'master_wb_required']) {
      actMock.mockResolvedValueOnce(refused(409, error));
      expect(
        location(
          await send('districts', 'TD1', 'active', {
            active: 'false',
            version: VERSION,
            reason: REASON,
          }),
        ),
      ).toBe(`${page}/active?form=active&error=${error}`);
    }

    // The add form keeps the typed values after an error of the admin group (P16).
    actMock.mockResolvedValueOnce(refused(409, 'master_duplicate'));
    const kept = new URL(location(await send('police-stations', null, 'add', ADD)) ?? '', ORIGIN);
    expect(kept.pathname).toBe('/master-data/police-stations/new');
    expect(Object.fromEntries(kept.searchParams)).toEqual({
      form: 'add',
      error: 'master_duplicate',
      code: 'TP113',
      parent: 'TS11',
      unit: '17',
      nameEn: 'New PS',
      nameBn: 'নতুন থানা',
    });
    expect(kept.search).not.toContain(REASON);
    actMock.mockResolvedValueOnce(refused(409, 'master_wb_required'));
    expect(location(await send('police-stations', null, 'add', ADD))).toBe(
      '/master-data?notice=load-first',
    );
    actMock.mockResolvedValueOnce(refused(401, 'unauthorized'));
    expect(location(await send('police-stations', null, 'add', ADD))).toBe(
      endedPath('/master-data/police-stations/new'),
    );
  });
});
