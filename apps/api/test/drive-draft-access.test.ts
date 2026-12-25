// The access to the configuration drafts (R1-108, design §10, §16): who reads and who writes a
// draft, the login of each route, and the origin and the content type of a write.
import type * as Staff from '@prb/staff';
import { CODE } from '@prb/drive-config/test-support';
import supertest from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DRAFTS,
  accept,
  acceptOf,
  basicOf,
  cancelOf,
  cancelSend,
  NO_ID,
  checkOf,
  d1,
  discardOf,
  ds1,
  draftOf,
  matrixInput,
  matrixOf,
  names,
  nextVersion,
  nextVersionOf,
  nothingWritten,
  resultsOf,
  save,
  saveMatrix,
  sendDraft,
  sendOf,
  start,
  startBody,
  stateOf,
  useDraftWorld,
  withCandidateApp,
} from './drive-draft-world.js';
import { CONSOLE_ORIGIN, SESSION, STAFF_COOKIE, expectError } from './staff-world.js';

const finds = vi.hoisted(() => ({ ids: [] as string[] }));
vi.mock('@prb/staff', async (importOriginal) => {
  const actual = await importOriginal<typeof Staff>();
  return {
    ...actual,
    findStaffById: (...args: Parameters<typeof actual.findStaffById>) => {
      finds.ids.push(args[1]);
      return actual.findStaffById(...args);
    },
  };
});

const world = useDraftWorld();
const EVIL_ORIGIN = 'https://evil.example';

beforeEach(() => {
  finds.ids.length = 0;
});

const ACCEPT = { revision: 3, reason: 'Order 12/2026', candidateIds: ['c1'] };
const SEND = { revision: 3, reason: 'Order 12/2026' };

// A call of each route with a valid body, in an order that can run: the draft has the posts of the
// seat matrix, and each write gives the revision of the next one. A 4th value is the answer of the
// store for a write that this draft cannot do: the guard and the check of the body let it pass.
type Call = [method: 'get' | 'post', path: string, body?: object, refusal?: [number, string]];
const callsOf = (id: string): Call[] => [
  ['get', DRAFTS],
  ['get', draftOf(id)],
  ['get', checkOf(id)],
  ['get', matrixOf(id)],
  ['get', resultsOf(id)],
  ['post', DRAFTS, startBody({ driveCode: 'kp_cons_2028' })],
  ['post', basicOf(id), { revision: 1, ...names('KP Constable 2027') }],
  ['post', matrixOf(id), { revision: 2, ...matrixInput() }],
  ['post', acceptOf(id), ACCEPT, [422, 'config_draft_result_unknown']],
  ['post', nextVersionOf(id), { revision: 3 }, [409, 'config_draft_version_free']],
  ['post', cancelOf(id), { requestId: NO_ID }, [409, 'config_draft_send_closed']],
  ['post', discardOf(id), { revision: 3, reason: 'Wrong source version' }],
  ['post', sendOf(id), SEND, [409, 'config_draft_closed']],
];

describe('the access to the configuration drafts', () => {
  it('TC-R1-108-01 a super admin and a PRB admin read a draft, no other role', async () => {
    const w = world();
    const draft = await d1(w);
    const paths = [
      DRAFTS,
      draftOf(draft.id),
      checkOf(draft.id),
      matrixOf(draft.id),
      resultsOf(draft.id),
    ];
    const { id, name: text } = w.account('SA1').account;
    const sa1 = { id, name: text };

    for (const name of ['SA1', 'PA1', 'SA3'] as const) {
      await w.cookie(name);
      finds.ids.length = 0;
      const [list, read, check, matrix, changes] = [
        await w.send(name, 'get', DRAFTS),
        await w.send(name, 'get', draftOf(draft.id)),
        await w.send(name, 'get', checkOf(draft.id)),
        await w.send(name, 'get', matrixOf(draft.id)),
        await w.send(name, 'get', resultsOf(draft.id)),
      ];
      for (const res of [list, read, check, matrix, changes])
        expect(res.status, `${name} ${res.text}`).toBe(200);
      const summary = {
        id: draft.id,
        driveCode: 'kp_cons_2027',
        version: 1,
        state: 'open',
        revision: 1,
        source: { driveCode: CODE, version: 1 },
        createdBy: sa1,
        updatedBy: sa1,
      };
      expect(list.body).toMatchObject({ drafts: [summary] });
      expect(read.body).toMatchObject({ ...summary, writers: [sa1] });
      expect(check.body).toMatchObject({ id: draft.id, revision: 1, status: 'passed' });
      expect(matrix.body).toMatchObject({ revision: 1, state: 'open', matrix: { present: false } });
      expect(changes.body).toStrictEqual({ revision: 1, total: 195, gaps: 0, changed: [] });
      // The guard reads only the account of the caller, and the service reads no account.
      expect(new Set(finds.ids)).toStrictEqual(new Set([w.account(name).account.id]));
      expect(finds.ids).toHaveLength(paths.length);
    }

    await w.cookie('PU1');
    await w.cookie('VO1');
    const before = await stateOf(w);
    for (const path of paths) {
      expectError(await w.send('PU1', 'get', path), 403, 'forbidden');
      expectError(await w.send('VO1', 'get', path), 401, 'unauthorized');
    }
    await nothingWritten(w, before);
  });

  it('TC-R1-108-01 (names) an ID with no account has an empty name', async () => {
    const w = world();
    const draft = await d1(w);
    const gone = '00000000-0000-4000-8000-0000000000aa';
    await w.pg.guardOff('prb_central', (c) =>
      c.query('update public.drive_config_draft set updated_by = $1', [gone]),
    );
    const read = await w.send('SA1', 'get', draftOf(draft.id));
    expect(read.body).toMatchObject({ updatedBy: { id: gone, name: '' } });
  });

  it('TC-R1-108-02 only a super admin starts and saves a draft', async () => {
    const w = world();
    const draft = await ds1(w);
    const body = { revision: 1, ...names('KP Constable 2027') };
    const matrix = { revision: 2, ...matrixInput() };
    const next = startBody({ driveCode: 'kp_cons_2028' });
    for (const name of ['SA1', 'PA1', 'PU1', 'VO1'] as const) await w.cookie(name);
    const before = await stateOf(w);
    for (const [name, status, error] of [
      ['PA1', 403, 'forbidden'],
      ['PU1', 403, 'forbidden'],
      ['VO1', 401, 'unauthorized'],
    ] as const) {
      expectError(await start(w, next, name), status, error);
      expectError(await save(w, draft.id, body, name), status, error);
      expectError(await saveMatrix(w, draft.id, matrix, name), status, error);
      expectError(await accept(w, draft.id, ACCEPT, name), status, error);
      expectError(await sendDraft(w, draft.id, SEND, name), status, error);
      expectError(await cancelSend(w, draft.id, NO_ID, name), status, error);
      expectError(await nextVersion(w, draft.id, 3, name), status, error);
    }
    await nothingWritten(w, before);
    expect((await start(w, next)).status).toBe(201);
    expect((await save(w, draft.id, body)).status).toBe(200);
    expect((await saveMatrix(w, draft.id, matrix)).status).toBe(200);
    expectError(await accept(w, draft.id, ACCEPT), 422, 'config_draft_result_unknown');
    expectError(await nextVersion(w, draft.id, 3), 409, 'config_draft_version_free');
    const res = await sendDraft(w, draft.id, SEND);
    expect(res.status, res.text).toBe(200);
  });

  it('TC-R1-108-03 each route needs a staff session, and the candidate group has no route', async () => {
    const w = world();
    const draft = await ds1(w);
    const ended = await w.cookie('SA2');
    const logout = await w.M.send('delete', SESSION, { cookie: ended });
    expect(logout.status, logout.text).toBe(204);
    await withCandidateApp(w, async (server, candidate) => {
      const before = await stateOf(w);
      const token = candidate.slice(candidate.indexOf('=') + 1);
      for (const options of [
        {},
        { cookie: `${STAFF_COOKIE}=${'A'.repeat(43)}` },
        { cookie: ended },
        { cookie: candidate },
        { cookie: `${STAFF_COOKIE}=${token}` },
      ]) {
        for (const [method, path, body] of callsOf(draft.id)) {
          const res = await w.M.send(method, path, {
            ...options,
            ...(body === undefined ? {} : { body }),
          });
          expectError(res, 401, 'unauthorized');
        }
      }
      for (const [method, path, body] of callsOf(draft.id)) {
        const call = supertest(server)
          [method](path)
          .set('Cookie', candidate)
          .set('Origin', 'https://portal.prb.example.test');
        expectError(await (body === undefined ? call : call.send(body)), 404, 'not_found');
      }
      await nothingWritten(w, before);
    });
  });

  it('TC-R1-108-04 a write from another origin or with another content type is refused', async () => {
    const w = world();
    const draft = await ds1(w);
    const cookie = await w.cookie('SA1');
    const writes = callsOf(draft.id).filter(([method]) => method === 'post');
    expect(writes).toHaveLength(8);
    const before = await stateOf(w);
    for (const [method, path, body] of writes) {
      for (const origin of [null, EVIL_ORIGIN]) {
        const res = await w.M.send(method, path, { cookie, origin, body });
        expect(res.status, `${path} ${String(origin)}`).toBe(403);
      }
      const res = await w.M.send(method, path, {
        cookie,
        origin: CONSOLE_ORIGIN,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'revision=1&part=names&driveCode=kp_cons_2028',
      });
      expectError(res, 415, 'unsupported_media_type');
    }
    await nothingWritten(w, before);
    for (const [method, path, body, refusal] of writes) {
      const res = await w.M.send(method, path, { cookie, body });
      if (refusal === undefined) expect(res.status, res.text).toBeLessThan(300);
      else expectError(res, ...refusal);
    }
  });
});
