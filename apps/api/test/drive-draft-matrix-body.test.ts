// The body of the seat matrix (R1-108, design §16): this route reads at most 512 KiB, each other
// route of the admin group keeps the limit of 100 KB and its JSON parser.
import type { SeatMatrixInput } from '@prb/drive-config/draft';
import { CODE } from '@prb/drive-config/test-support';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  NO_ID,
  basicOf,
  draftOf,
  ds1,
  editor,
  matrixInput,
  matrixOf,
  names,
  nothingWritten,
  saveMatrix,
  stateOf,
  useDraftWorld,
} from './drive-draft-world.js';
import { CONSOLE_ORIGIN, IPA, expectError } from './staff-world.js';

const world = useDraftWorld();

const LIMIT = 524_288;
const JSON_TYPE = { 'Content-Type': 'application/json' };

// 50 posts with 6 categories, and 20 kinds with codes of 32 characters.
const codeOf = (index: number): string => `p${String(index)}`;
function largeMatrix(): SeatMatrixInput {
  const kinds = Array.from({ length: 20 }, (_, index) => ({
    code: `k${String(index)}_`.padEnd(32, 'x'),
    nameEn: `Kind ${String(index)}`,
    nameBn: 'ধরন',
  }));
  return {
    kinds,
    posts: Array.from({ length: 50 }, (_, index) => ({
      post: codeOf(index),
      split: false,
      cells: ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'].map((category) => ({
        category,
        seats: category === 'UR' ? 20 : 0,
        horizontal: kinds.map(({ code }) => ({ kind: code, seats: category === 'UR' ? 1 : 0 })),
        gender: null,
      })),
    })),
  };
}

// A JSON text with spaces at the end, with exactly this number of bytes.
function padded(body: object, bytes: number): string {
  const text = JSON.stringify(body);
  return text + ' '.repeat(bytes - Buffer.byteLength(text));
}

describe('the body of the seat matrix', () => {
  it('TC-R1-108-98 a matrix with 50 posts and 20 kinds is read and checked', async () => {
    const w = world();
    const draft = editor(w, await ds1(w));
    await draft.save({
      part: 'posts',
      posts: Array.from({ length: 50 }, (_, index) => ({
        from: null,
        code: codeOf(index),
        nameEn: `Post ${String(index)}`,
        nameBn: 'পদ',
        total: 20,
      })),
    });
    const matrix = largeMatrix();
    expect(Buffer.byteLength(JSON.stringify(matrix))).toBeGreaterThan(250_000);
    await draft.saveMatrix(matrix);
    expect((await draft.check()).errors).toStrictEqual([]);
  });

  it('TC-R1-108-98 (limit) 512 KiB pass, and 1 byte more is refused before the login check', async () => {
    const w = world();
    const draft = await ds1(w);
    const body = { revision: 1, ...matrixInput() };
    const cookie = await w.cookie('SA1');
    const before = await stateOf(w);
    const large = padded(body, LIMIT + 1);
    for (const path of [matrixOf(draft.id), matrixOf(draft.id).toUpperCase()]) {
      for (const own of [{ cookie }, {}]) {
        const res = await w.M.send('post', path, { ...own, body: large, headers: JSON_TYPE });
        expectError(res, 413, 'payload_too_large');
        // The same with no Content-Length.
        const call = request(w.M.server)
          .post(path)
          .set({ ...JSON_TYPE, Origin: CONSOLE_ORIGIN, 'X-Forwarded-For': IPA })
          .set(own.cookie === undefined ? {} : { Cookie: own.cookie });
        for (let start = 0; start < large.length; start += 65_536) {
          call.write(large.slice(start, start + 65_536));
        }
        const chunked = await call;
        expectError(chunked, 413, 'payload_too_large');
      }
    }
    const open = await w.M.send('post', matrixOf(draft.id), {
      body: padded(body, LIMIT),
      headers: JSON_TYPE,
    });
    expectError(open, 401, 'unauthorized');
    await nothingWritten(w, before);
    const res = await saveMatrix(w, draft.id, padded(body, LIMIT) as unknown as object, 'SA1', {
      headers: JSON_TYPE,
    });
    expect(res.status, res.text).toBe(200);
    // The path in capital letters is the same route.
    const upper = await w.M.send('post', matrixOf(draft.id).toUpperCase(), {
      cookie,
      body: padded({ ...body, revision: 2 }, LIMIT),
      headers: JSON_TYPE,
    });
    expect(upper.status, upper.text).toBe(200);
  });

  it('TC-R1-108-98 (others) the other routes keep their limit and their parser', async () => {
    const w = world();
    const draft = await ds1(w);
    const { id } = draft;
    const before = await stateOf(w);
    const text = 'x'.repeat(101 * 1024);
    for (const [path, body] of [
      [basicOf(id), { revision: 1, ...names(text) }],
      [`${draftOf(id)}/send`, { revision: 1, reason: text }],
      [`${matrixOf(id)}/x`, { revision: 1, reason: text }],
      ['/admin/v1/master-data/states', { reason: text }],
    ] as const) {
      expectError(await w.send('SA1', 'post', path, { body }), 413, 'payload_too_large');
    }
    await nothingWritten(w, before);

    const reason = 'Order 12/2026';
    // This world has no drive database: the length of the reason comes before the drive.
    const holds = `/admin/v1/drives/${CODE}/holds/${NO_ID}/decision`;
    const version = '2026-12-23T10:00:00.123456Z';
    for (const [path, body, status] of [
      ['/admin/v1/helpdesk/search', { kind: 'mobile', value: '9876543210' }, 200],
      ['/admin/v1/contact-requests/find', { kind: 'mobile', value: '9876543210' }, 200],
      [`/admin/v1/candidate-locks/${NO_ID}/lock`, { reason }, 404],
      ['/admin/v1/master-data/states/IN-XX/active', { active: false, version, reason }, 404],
      [`/admin/v1/duplicates/${NO_ID}/unlink`, { reasonCode: 'other', reason }, 404],
      [holds, { decision: 'release', reason: 'x'.repeat(1001) }, 422],
    ] as const) {
      const name = path.includes('/duplicates/') || path === holds ? 'PA1' : 'SA1';
      const res = await w.send(name, 'post', path, { body });
      expect(res.status, `${path} ${res.text}`).toBe(status);
      // The parser gives the keys: 1 more key is refused.
      const more = await w.send(name, 'post', path, { body: { ...body, x: 1 } });
      expect(more.status, `${path} ${more.text}`).toBe(400);
    }
  });

  it('TC-R1-108-98 (form) another type, a coded body and a text that is not an object', async () => {
    const w = world();
    const draft = await ds1(w);
    const cookie = await w.cookie('SA1');
    const before = await stateOf(w);
    const text = JSON.stringify({ revision: 1, ...matrixInput() });
    const send = (body: string | Buffer, headers: Record<string, string>) => {
      const call = request(w.M.server)
        .post(matrixOf(draft.id))
        .set({ Origin: CONSOLE_ORIGIN, 'X-Forwarded-For': IPA, Cookie: cookie, ...headers });
      call.write(body);
      return call;
    };
    for (const headers of [
      { ...JSON_TYPE, 'Content-Encoding': 'gzip' },
      { ...JSON_TYPE, 'Content-Encoding': 'br' },
      { 'Content-Type': 'text/plain' },
      { 'Content-Type': 'application/json-patch+json' },
    ]) {
      expectError(await send(text, headers), 415, 'unsupported_media_type');
    }
    for (const body of [
      '{',
      ' ',
      'null',
      '5',
      '"x"',
      '[]',
      Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]),
    ]) {
      expectError(await send(body, JSON_TYPE), 400, 'bad_request');
    }
    // With no body, the login check answers first, as for each other route.
    const empty = (headers: Record<string, string>) =>
      request(w.M.server)
        .post(matrixOf(draft.id))
        .set({ Origin: CONSOLE_ORIGIN, 'X-Forwarded-For': IPA, ...headers });
    expectError(await empty({}), 401, 'unauthorized');
    expectError(await empty({ Cookie: cookie }), 400, 'bad_request');
    await nothingWritten(w, before);
    const good = {
      'Content-Type': 'Application/JSON; charset=utf-8',
      'Content-Encoding': 'Identity',
    };
    const res = await send(text, good);
    expect(res.status, res.text).toBe(200);
  });
});
