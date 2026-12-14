// The error answers of the duplicate routes (R1-08, design §16): each body is exactly
// { error, requestId }, with no technical detail and no personal data.
import { randomUUID } from 'node:crypto';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { R1, dd, dg, dl, loggedIn, useDuplicateWorld, withE12 } from './duplicate-world.js';
import { expectNotInText } from './helpers.js';

const world = useDuplicateWorld();

const FORBIDDEN_TEXTS = [
  'duplicate_entry',
  'candidate_link',
  'SQLSTATE',
  '42501',
  '23505',
  '    at ',
  '/src/',
  '.ts',
];

describe('the error answers of the duplicate routes', () => {
  it('TC-R1-08-71 each error answer of the duplicate routes is { error, requestId } only', async () => {
    const w = world();
    const { c1, c2, e12 } = await withE12(w);
    const c3 = await w.candidate('C3', { saved: false });
    const c4 = await w.candidate('C4', { saved: false });
    const e34 = await w.seedEntry(c3, c4);
    const { m, cookie } = await loggedIn(w, 'PU4');
    const pu1 = await loggedIn(w, 'PU1', m);
    const body = { decision: 'duplicate', reason: R1 };

    const answers: [request.Response, number, string][] = [];
    const add = (res: request.Response, status: number, error: string) => {
      answers.push([res, status, error]);
    };
    add(await dl(m, { cookie }, '?limit=0'), 400, 'bad_request');
    add(await dl(m), 401, 'unauthorized');
    add(await dg(m, e12, { cookie: pu1.cookie }), 403, 'forbidden');
    add(await dg(m, randomUUID(), { cookie }), 404, 'duplicate_not_found');
    add(
      await dd(m, e12, JSON.stringify(body), { cookie, headers: { 'Content-Type': 'text/plain' } }),
      415,
      'unsupported_media_type',
    );
    add(
      await dd(m, e12, { decision: 'duplicate', reason: ' ' }, { cookie }),
      422,
      'reason_required',
    );
    add(
      await dd(m, e12, { decision: 'duplicate', reason: 'a'.repeat(1001) }, { cookie }),
      422,
      'reason_too_long',
    );
    await w.central((c) => c.query('revoke insert on public.candidate_link from prb_app'));
    try {
      add(await dd(m, e34, body, { cookie }), 500, 'internal_error');
    } finally {
      await w.central((c) => c.query('grant insert on public.candidate_link to prb_app'));
    }
    expect((await dd(m, e12, body, { cookie })).status).toBe(200);
    add(await dd(m, e12, body, { cookie }), 409, 'duplicate_already_decided');

    const names = [c1, c2, c3, c4].map((one) => one.account.name);
    for (const [res, status, error] of answers) {
      expect(res.status, error).toBe(status);
      expect(res.body).toStrictEqual({ error, requestId: res.headers['x-request-id'] });
      const text = `${res.text}\n${JSON.stringify(res.headers)}`;
      for (const word of [...FORBIDDEN_TEXTS, ...names]) {
        expectNotInText(text, word, `${error}: ${word}`);
      }
    }
  });
});
