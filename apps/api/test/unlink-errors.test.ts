// The error answers of the unlink route (R1-50, design §16): each body is exactly
// { error, requestId }, with no technical detail and no personal data.
import { randomUUID } from 'node:crypto';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { useDuplicateWorld } from './duplicate-world.js';
import { UL1, linkedWorld, mustChangePassword, one, session, ub } from './unlink-world.js';

const world = useDuplicateWorld();

const FORBIDDEN_TEXTS = [
  'duplicate_entry',
  'candidate_link',
  'unlink_reason',
  'unlinked_',
  'candidate_link_unlink',
  'SQLSTATE',
  '42501',
  '23514',
  '    at ',
  '/src/',
  '.ts',
];

describe('the error answers of the unlink route', () => {
  it('TC-R1-50-37 each error answer of the unlink route is { error, requestId } only', async () => {
    const w = world();
    const { m, made, sessions, e } = await linkedWorld(
      w,
      ['C1', 'C2', 'C10'],
      [['C1', 'C2']],
      ['PA1'],
    );
    const e12 = await e('C1', 'C2');
    const e110 = await e('C1', 'C10');
    const pa1 = session(sessions, 'PA1');
    const pu4 = session(sessions, 'PU4');
    const cookie = pa1.cookie;

    const answers: [request.Response, number, string][] = [];
    const add = (res: request.Response, status: number, error: string) => {
      answers.push([res, status, error]);
    };
    add(await ub(m, e12, UL1), 401, 'unauthorized');
    add(await ub(m, e12, UL1, { cookie: pu4.cookie }), 403, 'forbidden');
    add(await ub(m, 'abc', UL1, { cookie }), 400, 'bad_request');
    add(await ub(m, e12, { ...UL1, status: 'open' }, { cookie }), 400, 'bad_request');
    add(
      await ub(m, e12, JSON.stringify(UL1), { cookie, headers: { 'Content-Type': 'text/plain' } }),
      415,
      'unsupported_media_type',
    );
    add(
      await ub(m, e12, { reasonCode: 'x', reason: UL1.reason }, { cookie }),
      422,
      'reason_code_invalid',
    );
    add(await ub(m, e12, { reasonCode: 'other', reason: ' ' }, { cookie }), 422, 'reason_required');
    add(
      await ub(m, e12, { reasonCode: 'other', reason: 'a'.repeat(1001) }, { cookie }),
      422,
      'reason_too_long',
    );
    add(await ub(m, randomUUID(), UL1, { cookie }), 404, 'duplicate_not_found');
    add(await ub(m, e110, UL1, { cookie }), 409, 'duplicate_not_linked');
    await w.central((c) =>
      c.query('revoke update (unlink_reason) on public.candidate_link from prb_app'),
    );
    try {
      add(await ub(m, e12, UL1, { cookie }), 500, 'internal_error');
    } finally {
      await w.central((c) =>
        c.query('grant update (unlink_reason) on public.candidate_link to prb_app'),
      );
    }
    await mustChangePassword(w, pa1.seeded);
    add(await ub(m, e12, UL1, { cookie }), 403, 'password_change_required');

    const names = (['C1', 'C2', 'C10'] as const).map((name) => one(made, name).account.name);
    expect(answers).toHaveLength(12);
    for (const [res, status, error] of answers) {
      expect(res.status, error).toBe(status);
      expect(res.body).toStrictEqual({ error, requestId: res.headers['x-request-id'] });
      const text = `${res.text}\n${JSON.stringify(res.headers)}`;
      for (const word of [...FORBIDDEN_TEXTS, ...names]) {
        expect(text, `${error}: ${word}`).not.toContain(word);
      }
    }
  });
});
