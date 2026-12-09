// No secret of the candidate group in a span (R1-40, lead scope): no database or Redis password,
// no value of a query, no Aadhaar number and no mobile number. The memory handle of the candidate
// group comes from the world.
import { SpanKind } from '@opentelemetry/api';
import { createTelemetryMemory } from '@prb/telemetry';
import { startOwnRedis } from '@prb/testing';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.factory.js';
import { loadApiConfig } from '../../src/config.js';
import { LogCapture } from '../helpers.js';
import { A1, P1, SESSION, setCookiesOf, type Server } from '../account-world.js';
import { AA1, PERS1, spaced, useProfileWorld } from '../profile-world.js';
import { hit, spanText } from './hit.js';

const memory = createTelemetryMemory();
const world = useProfileWorld({ telemetry: { memory } });

const REDIS_PASSWORD = 'redis-pw-8841';
const MOB = '9876543210';

function allText(): string[] {
  return memory.spans.map(spanText);
}

describe('no secret of the candidate group in a span', () => {
  it('TC-R1-40-56 no database URL and no Redis password is in a span', async () => {
    // The checks of the helper Hit of the test-case file.
    expect(hit('482913', 'x 482913 y')).toBe(true);
    expect(hit('482913', '14829130')).toBe(false);
    expect(hit('482913', '"482913"')).toBe(true);
    expect(hit('482913', 'a482913')).toBe(false);

    const w = world();
    await w.seedA1();
    const redis = await startOwnRedis({ password: REDIS_PASSWORD });
    const port = new URL(redis.url).port;
    const host = new URL(redis.url).hostname;
    const telemetry = w.handle('prb-api-candidate');
    if (telemetry === undefined) throw new Error('no handle');
    const config = loadApiConfig({
      ...w.env,
      NODE_ENV: 'test',
      API_GROUP: 'candidate',
      PORT: '3000',
      CENTRAL_DATABASE_URL: w.pg.appUrl,
      REDIS_URL: `redis://:${REDIS_PASSWORD}@${host}:${port}`,
      LOG_LEVEL: 'info',
      TRUST_PROXY_HOPS: '1',
    });
    const app = await createApp(config, { logStream: new LogCapture(), telemetry });
    try {
      await app.init();
      const res = await request(app.getHttpServer() as Server)
        .post(SESSION)
        .set('X-Forwarded-For', '203.0.113.7')
        .set('Origin', 'https://portal.prb.example.test')
        .send({ login: A1.mobile, password: P1 });
      expect(res.status).toBe(200);
      expect(setCookiesOf(res).length).toBeGreaterThan(0);
    } finally {
      await app.close();
      await redis.stop();
    }
    const appPassword = decodeURIComponent(new URL(w.pg.appUrl).password);
    expect(appPassword.length).toBeGreaterThan(0);
    expect(memory.spans.some((s) => s.attributes['db.system.name'] === 'redis')).toBe(true);
    for (const text of allText()) {
      expect(text).not.toContain(appPassword);
      expect(text).not.toContain(REDIS_PASSWORD);
    }
    for (const span of memory.spans) {
      const connection = span.attributes['db.connection_string'];
      if (connection !== undefined) expect(JSON.stringify(connection)).not.toContain('@');
    }
  });

  it('TC-R1-40-57 a pg span has the SQL text with parameters and no value', async () => {
    const w = world();
    await w.seedA1();
    const c = await w.c();
    const cookie = await w.login(c, A1.mobile, P1);
    expect((await w.put('personal', cookie, { version: 0, ...PERS1 })).status).toBe(200);
    expect((await w.put('aadhaar', cookie, { version: 1, aadhaar: AA1 })).status).toBe(200);
    expect((await w.getProfile(cookie)).status).toBe(200);

    const pgSpans = memory.spans.filter(
      (s) => s.kind === SpanKind.CLIENT && s.attributes['db.system.name'] === 'postgresql',
    );
    expect(pgSpans.length).toBeGreaterThan(0);
    for (const span of pgSpans) {
      const text = span.attributes['db.query.text'];
      expect(typeof text).toBe('string');
    }
    for (const span of memory.spans) {
      expect(span.attributes['db.postgresql.values']).toBeUndefined();
    }
    // The values of the login and of the profile: the parameters of the queries.
    const values = [AA1, spaced(AA1), MOB, A1.mobile, P1];
    for (const text of allText()) {
      for (const value of values) expect(text).not.toContain(value);
    }
  });
});
