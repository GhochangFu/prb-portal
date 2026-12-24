// The access to the configuration drafts (R1-108, design §10, §16): who reads and who writes a
// draft, the login of each route, and the origin and the content type of a write.
import type * as Staff from '@prb/staff';
import { CODE } from '@prb/drive-config/test-support';
import supertest from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DRAFTS,
  checkOf,
  d1,
  draftOf,
  nothingWritten,
  startBody,
  stateOf,
  useDraftWorld,
  withCandidateApp,
} from './drive-draft-world.js';
import { SESSION, STAFF_COOKIE, expectError } from './staff-world.js';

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

beforeEach(() => {
  finds.ids.length = 0;
});

// A call of each route with a valid body.
const callsOf = (id: string) =>
  [
    ['get', DRAFTS, undefined],
    ['get', draftOf(id), undefined],
    ['get', checkOf(id), undefined],
    ['post', DRAFTS, startBody({ driveCode: 'kp_cons_2028' })],
  ] as const;

describe('the access to the configuration drafts', () => {
  it('TC-R1-108-01 a super admin and a PRB admin read a draft, no other role', async () => {
    const w = world();
    const draft = await d1(w);
    const paths = [DRAFTS, draftOf(draft.id), checkOf(draft.id)];
    const { id, name: text } = w.account('SA1').account;
    const sa1 = { id, name: text };

    for (const name of ['SA1', 'PA1', 'SA3'] as const) {
      await w.cookie(name);
      finds.ids.length = 0;
      const [list, read, check] = [
        await w.send(name, 'get', DRAFTS),
        await w.send(name, 'get', draftOf(draft.id)),
        await w.send(name, 'get', checkOf(draft.id)),
      ];
      for (const res of [list, read, check]) expect(res.status, `${name} ${res.text}`).toBe(200);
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
      // The guard reads only the account of the caller, and the service reads no account.
      expect(new Set(finds.ids)).toStrictEqual(new Set([w.account(name).account.id]));
      expect(finds.ids).toHaveLength(3);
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

  it('TC-R1-108-03 each route needs a staff session, and the candidate group has no route', async () => {
    const w = world();
    const draft = await d1(w);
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
});
