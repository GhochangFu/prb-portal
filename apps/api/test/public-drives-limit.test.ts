// The limit of 1 address of the public read route (R1-97, real Redis). Redis and the log have no
// address. The test of the stopped Redis is the last test of the file.
import { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { eventsOf, expectError } from './account-world.js';
import { setClock, useDriveListWorld } from './drive-list-world.js';
import { C3, OPEN_C3, later, pub, pubForwarded, windowsOf } from './public-drives-world.js';

const world = useDriveListWorld();

const FIRST = '203.0.113.10';
const SECOND = '203.0.113.11';
const LIMIT = 5;

describe('the limit of 1 address of the public list', () => {
  it('TC-R1-97-09 the limit of 1 address', async () => {
    const w = world();
    w.configure({ PUBLIC_DRIVES_IP_LIMIT: String(LIMIT) });
    setClock(w, C3);
    const c = await w.c();
    for (let n = 1; n <= LIMIT; n += 1) {
      expect((await pub(c, { ip: FIRST })).status, String(n)).toBe(200);
    }
    setClock(w, later(C3, 20));
    const refused = await pub(c, { ip: FIRST });
    expectError(refused, 429, 'too_many_requests');
    expect(refused.headers['retry-after']).toBe('40');
    expect(refused.headers['cache-control']).toBe('no-store');
    expect((await pub(c, { ip: SECOND })).status).toBe(200);

    // The window of the first address is 60 s from its first request.
    setClock(w, later(C3, 59.999));
    expect((await pub(c, { ip: FIRST })).status).toBe(429);
    setClock(w, later(C3, 60));
    expect((await pub(c, { ip: FIRST })).status).toBe(200);

    // 1 key for each address: a keyed hash.
    const keys = await w.keys('public:drives:ip:*');
    expect(keys).toHaveLength(2);
    for (const key of keys) expect(key).toMatch(/^public:drives:ip:[0-9a-f]{64}$/);
    expect(await w.dump()).not.toContain('203.0.113');
    expect(c.logs.lines.join('\n')).not.toContain('203.0.113');
  });

  it('TC-R1-97-10 a false X-Forwarded-For gives no new limit', async () => {
    const w = world();
    w.configure({ PUBLIC_DRIVES_IP_LIMIT: String(LIMIT) });
    setClock(w, C3);
    const c = await w.c();
    // The test app has 1 trusted proxy: it adds the last value.
    for (let n = 1; n <= LIMIT; n += 1) {
      const res = await pubForwarded(c, `198.51.100.${String(n)}, ${FIRST}`);
      expect(res.status, String(n)).toBe(200);
    }
    expectError(await pubForwarded(c, `198.51.100.99, ${FIRST}`), 429, 'too_many_requests');

    const bad = "' or 1=1 --";
    expect((await pubForwarded(c, `${bad}, ${SECOND}`)).status).toBe(200);
    // As the only value it is the address that the proxy gave: not an address.
    expectError(await pubForwarded(c, bad), 400, 'bad_request');
    expect(c.logs.lines.join('\n')).not.toContain('1=1');
    expect(await w.keys('public:drives:ip:*')).toHaveLength(2);
  });

  it('TC-R1-97-09 (Redis hangs) the list answers before the time-out of the portal', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    expect((await pub(c, { ip: FIRST })).status).toBe(200);
    const redis = new Redis(w.ra.url);
    try {
      // Redis takes the commands and gives no answer for this time.
      await redis.call('CLIENT', 'PAUSE', '4000', 'ALL');
      const start = performance.now();
      expect((await pub(c, { ip: FIRST })).status).toBe(200);
      expect(performance.now() - start).toBeLessThan(1500);
      expect(eventsOf(c, 'public_drives_limit_failed')).toHaveLength(1);
      // The next test needs a Redis that answers.
      await redis.ping();
    } finally {
      redis.disconnect();
    }
  });

  it('TC-R1-97-09 (Redis) with no Redis the list stays open, with 1 line for the limit', async () => {
    const w = world();
    setClock(w, C3);
    const c = await w.c();
    await w.ra.stopServer();
    try {
      const start = performance.now();
      const res = await pub(c, { ip: FIRST });
      expect(performance.now() - start).toBeLessThan(1500);
      expect(res.status).toBe(200);
      expect(windowsOf(res)).toEqual(OPEN_C3.map((code) => `open ${code}`));
      const lines = eventsOf(c, 'public_drives_limit_failed');
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ level: 40, requestId: res.headers['x-request-id'] });
      expect(JSON.stringify(lines[0])).not.toMatch(/203\.0\.113|redis:\/\//);
    } finally {
      await w.ra.startServer();
    }
  });
});
