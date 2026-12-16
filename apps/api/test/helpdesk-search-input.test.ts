// The input of the helpdesk search (R1-25): no list of all candidates, a minimum search input, no
// SQL from the request, and a fixed body form (legacy 1 and 3, design §16).
import { describe, expect, it } from 'vitest';
import { S, useHelpdeskWorld } from './helpdesk-world.js';
import { expectError } from './staff-world.js';

const world = useHelpdeskWorld();

async function signedInSA1() {
  const w = world();
  const ids = await w.hw();
  const { m, cookie } = await w.signedIn('SA1');
  return { w, ids, m, cookie };
}

describe('the input of the helpdesk search', () => {
  it('TC-R1-25-29 name alone is not enough: the minimum search input', async () => {
    const { w, m, cookie } = await signedInSA1();
    const before = await w.counts();
    const bad = [
      { kind: 'name_dob', value: 'ANANYA MONDAL' },
      { kind: 'name_dob', dateOfBirth: '2003-08-14' },
      { kind: 'name_dob', value: 'A', dateOfBirth: '2003-08-14' },
      { kind: 'name_dob', value: '%', dateOfBirth: '2003-08-14' },
      { kind: 'name_dob', value: 'ANANYA MONDAL', dateOfBirth: '2003-02-29' },
      { kind: 'name_dob', value: 'ANANYA MONDAL', dateOfBirth: '' },
      { kind: 'name_dob', value: 'আ'.repeat(101), dateOfBirth: '2003-08-14' },
    ];
    for (const body of bad) expectError(await S(m, cookie, body), 400, 'bad_request');
    expect(await w.counts()).toEqual(before);
    const last = await S(m, cookie, {
      kind: 'name_dob',
      value: 'আ'.repeat(100),
      dateOfBirth: '2003-08-14',
    });
    expect(last.status).toBe(200);
    expect(last.body).toStrictEqual({ kind: 'name_dob', items: [], more: false });
    const after = await w.counts();
    expect(after).toEqual({
      ...before,
      'prb_central.audit_event': (before['prb_central.audit_event'] ?? 0) + 1,
    });
  });

  it('TC-R1-25-32 SQL in a search value is only text', async () => {
    const { w, m, cookie } = await signedInSA1();
    const accounts = () =>
      w.central(async (c) => (await c.query('select id from public.candidate_account')).rowCount);
    const count = await accounts();
    const refused = [
      { kind: 'mobile', value: "' or 1=1--" },
      { kind: 'application_no', value: "KS26000001' OR '1'='1" },
      { kind: 'name_dob', value: 'ANANYA MONDAL', dateOfBirth: "2003-08-14' or '1'='1" },
    ];
    for (const body of refused) expectError(await S(m, cookie, body), 400, 'bad_request');
    const empty = [
      { kind: 'email', value: "x'or'1'='1@example.com" },
      {
        kind: 'name_dob',
        value: "A'); drop table candidate_account;--",
        dateOfBirth: '2003-08-14',
      },
    ];
    for (const body of empty) {
      const res = await S(m, cookie, body);
      expect(res.status, res.text).toBe(200);
      expect(res.body).toStrictEqual({ kind: body.kind, items: [], more: false });
    }
    expect(await accounts()).toBe(count);
    expect(m.logs.text).not.toMatch(/syntax error/i);
  });

  it('TC-R1-25-33 a body that the route does not know gives 400, a body over 1024 bytes 413', async () => {
    const { w, m, cookie } = await signedInSA1();
    const before = await w.counts();
    const bad: unknown[] = [
      { kind: 'aadhaar', value: '234567890124' },
      { kind: 'MOBILE', value: '9876543210' },
      { kind: 'mobile', value: '9876543210', dateOfBirth: '2003-08-14' },
      { kind: 'mobile', value: '9876543210', sort: 'name' },
      { kind: 'mobile', value: '9876543210', table: 'candidate_account' },
      { kind: 'mobile', value: 9876543210 },
      ['mobile'],
      { kind: 'mobile', value: '9876543210', limit: 1000 },
    ];
    for (const body of bad) expectError(await S(m, cookie, body), 400, 'bad_request');
    for (const raw of [
      '{"kind":"mobile","kind":"mobile","value":"9876543210"}',
      'kind=mobile&value=9876543210',
    ]) {
      expectError(await S(m, cookie, undefined, { raw }), 400, 'bad_request');
    }
    const head = '{"kind":"mobile","value":"9876543210","pad":"';
    const big = `${head}${'x'.repeat(1025 - head.length - 2)}"}`;
    expect(Buffer.byteLength(big)).toBe(1025);
    expectError(await S(m, cookie, undefined, { raw: big }), 413, 'payload_too_large');
    expectError(
      await S(
        m,
        cookie,
        { kind: 'mobile', value: '9876543210' },
        { query: '?kind=mobile&value=9876543210' },
      ),
      400,
      'bad_request',
    );
    expect(await w.counts()).toEqual(before);
    expect(m.logs.text).not.toContain('9876543210');
  });
});
