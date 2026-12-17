// The Aadhaar number in the helpdesk detail (R1-25, R1-12 owner answer Q12, owner Q2): only the
// last 4 digits, the flag unreadable, or null. The admin group only decrypts. A stored number with
// a key ID that is not in the ring gives 1 log line aadhaar_decrypt_failed with the account ID, the
// key ID and the request ID only.
import { describe, expect, it } from 'vitest';
import { eventsOf, records } from './account-world.js';
import { G, H1_AADHAAR, H3_AADHAAR, useHelpdeskWorld } from './helpdesk-world.js';
import { spaced } from './profile-world.js';

const world = useHelpdeskWorld();

const EVENT = 'aadhaar_decrypt_failed';

describe('the Aadhaar number in the helpdesk detail', () => {
  it('TC-R1-25-38 the last 4 digits, the flag unreadable or null, and no other part of the number', async () => {
    const w = world();
    const ids = await w.hw();
    await w.profiles(ids);
    const { m, cookie } = await w.signedIn('SA1');
    const h1 = await G(m, cookie, ids.H1);
    const h3 = await G(m, cookie, ids.H3);
    const h4 = await G(m, cookie, ids.H4);
    const h2 = await G(m, cookie, ids.H2);
    for (const res of [h1, h3, h4, h2]) expect(res.status, res.text).toBe(200);
    const aadhaarOf = (body: unknown) =>
      (body as { profile: { aadhaar: unknown } }).profile.aadhaar;
    expect(aadhaarOf(h1.body)).toStrictEqual({ last4: '0124' });
    expect(aadhaarOf(h3.body)).toStrictEqual({ unreadable: true });
    expect(aadhaarOf(h4.body)).toBeNull();
    expect(aadhaarOf(h2.body)).toBeNull();

    // 1 line for the request of H3, with only the account ID, the key ID and the request ID (and
    // the base fields that each line of M has).
    const lines = eventsOf(m, EVENT);
    expect(lines).toHaveLength(1);
    const line = lines[0] ?? {};
    const all = records(m);
    const base = all
      .map((item) => new Set(Object.keys(item)))
      .reduce((common, keys) => new Set([...common].filter((key) => keys.has(key))));
    const own = Object.keys(line)
      .filter((key) => !base.has(key))
      .sort();
    expect(own.filter((key) => key !== 'event')).toEqual(['accountId', 'keyId', 'requestId']);
    expect(line).toMatchObject({
      event: EVENT,
      accountId: ids.H3,
      keyId: 'k9',
      requestId: h3.headers['x-request-id'],
    });

    const stored = await w.central(async (c) => {
      const result = await c.query<{ bytes: Buffer }>(
        'select aadhaar_ciphertext as bytes from public.candidate_profile where aadhaar_ciphertext is not null',
      );
      return result.rows.map((row) => row.bytes);
    });
    expect(stored).toHaveLength(2);
    const secrets = [
      H1_AADHAAR,
      spaced(H1_AADHAAR),
      H1_AADHAAR.slice(0, 8),
      H3_AADHAAR,
      spaced(H3_AADHAAR),
      H3_AADHAAR.slice(0, 8),
      'aadhaar_ciphertext',
      '"k1"',
      ...stored.flatMap((bytes) => [
        bytes.toString('base64'),
        bytes.toString('hex'),
        `\\\\x${bytes.toString('hex')}`,
      ]),
    ];
    for (const res of [h1, h3, h4, h2]) {
      for (const secret of secrets) expect(res.text.includes(secret), secret).toBe(false);
    }
    // No log line of M has a part of a number.
    for (const text of m.logs.lines) {
      for (const secret of secrets.slice(0, 6)) expect(text.includes(secret)).toBe(false);
    }
    expect(all.length).toBeGreaterThan(1);
  });
});
