import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, namesOf, portalOriginSchema } from './index.js';

// Made at run time (no password text in the repository).
const DB_PASSWORD = `app-${randomBytes(12).toString('hex')}`;

const base = {
  NODE_ENV: 'test',
  API_GROUP: 'candidate',
  PORT: '3000',
  CENTRAL_DATABASE_URL: 'postgres://u:p@localhost:5432/prb_central',
  REDIS_URL: 'redis://localhost:6379',
  LOG_LEVEL: 'info',
};

function configError(env: NodeJS.ProcessEnv): ConfigError {
  try {
    loadConfig(env);
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError);
    return e as ConfigError;
  }
  throw new Error('loadConfig did not throw');
}

describe('loadConfig', () => {
  it.each(['candidate', 'admin'] as const)(
    'TC-R1-01-01 parses a valid environment for group %s',
    (group) => {
      expect(loadConfig({ ...base, API_GROUP: group })).toEqual({
        nodeEnv: 'test',
        apiGroup: group,
        port: 3000,
        centralDatabaseUrl: 'postgres://u:p@localhost:5432/prb_central',
        redisUrl: 'redis://localhost:6379',
        logLevel: 'info',
        trustProxyHops: 0,
      });
    },
  );

  it.each([
    ['API_GROUP', 'public'],
    ['API_GROUP', 'Candidate'],
    ['API_GROUP', 'candidate '],
    ['API_GROUP', ''],
    ['NODE_ENV', 'staging'],
    ['LOG_LEVEL', 'trace'],
  ])('TC-R1-01-02 rejects %s=%j and names only that variable', (name, value) => {
    expect(configError({ ...base, [name]: value }).variables).toEqual([name]);
  });

  it('TC-R1-01-03 names all 6 variables of an empty environment', () => {
    expect(configError({}).variables.sort()).toEqual([
      'API_GROUP',
      'CENTRAL_DATABASE_URL',
      'LOG_LEVEL',
      'NODE_ENV',
      'PORT',
      'REDIS_URL',
    ]);
  });

  it.each([
    ['1', 1],
    ['65535', 65535],
  ])('TC-R1-01-04 accepts the boundary PORT=%s', (value, port) => {
    const config = loadConfig({ ...base, PORT: value });
    expect(config.port).toBe(port);
    expect(typeof config.port).toBe('number');
  });

  it.each(['0', '65536', '-1', '3000.5', '3e3', ' 3000', 'x', ''])(
    'TC-R1-01-05 rejects PORT=%j',
    (value) => {
      expect(configError({ ...base, PORT: value }).variables).toEqual(['PORT']);
    },
  );

  it('TC-R1-01-06 accepts postgresql:// and rediss:// (TLS) URLs without change', () => {
    const config = loadConfig({
      ...base,
      CENTRAL_DATABASE_URL: 'postgresql://u:p@db.example.test:5432/prb_central',
      REDIS_URL: 'rediss://cache.example.test:6380',
    });
    expect(config.centralDatabaseUrl).toBe('postgresql://u:p@db.example.test:5432/prb_central');
    expect(config.redisUrl).toBe('rediss://cache.example.test:6380');
  });

  it.each([
    ['CENTRAL_DATABASE_URL', 'mysql://u:p@localhost:3306/prb'],
    ['CENTRAL_DATABASE_URL', 'not-a-url'],
    ['REDIS_URL', 'http://localhost:6379'],
    ['REDIS_URL', 'localhost:6379'],
  ])('TC-R1-01-07 rejects %s=%s', (name, value) => {
    expect(configError({ ...base, [name]: value }).variables).toEqual([name]);
  });

  it('TC-R1-01-08 names the bad variables and never shows a value', () => {
    const e = configError({
      ...base,
      CENTRAL_DATABASE_URL: `postgres//prb_app:${DB_PASSWORD}@localhost:5432/prb_central`,
      REDIS_URL: 'redis//:R3dis-Pw7@localhost:6379',
    });
    expect([...e.variables].sort()).toEqual(['CENTRAL_DATABASE_URL', 'REDIS_URL']);
    for (const text of [e.message, String(e), JSON.stringify(e), inspect(e, { depth: 10 })]) {
      expect(text).not.toContain(DB_PASSWORD);
      expect(text).not.toContain('R3dis-Pw7');
    }
  });

  it('TC-R1-01-09 returns only the known settings', () => {
    const config = loadConfig({
      ...base,
      PATH: '/usr/bin',
      HOME: '/home/u',
      OTHER_TOKEN: 'zzz-unused',
    });
    expect(Object.keys(config).sort()).toEqual([
      'apiGroup',
      'centralDatabaseUrl',
      'logLevel',
      'nodeEnv',
      'port',
      'redisUrl',
      'trustProxyHops',
    ]);
    expect(Object.values(config)).not.toContain('zzz-unused');
  });

  it('TC-R1-03-47 TRUST_PROXY_HOPS is 0 by default and refuses a bad value', () => {
    expect(loadConfig(base).trustProxyHops).toBe(0);
    expect(loadConfig({ ...base, TRUST_PROXY_HOPS: '1' }).trustProxyHops).toBe(1);
    // The limits 0 and 10 are accepted. An empty value is an error, not the default.
    expect(loadConfig({ ...base, TRUST_PROXY_HOPS: '0' }).trustProxyHops).toBe(0);
    expect(loadConfig({ ...base, TRUST_PROXY_HOPS: '10' }).trustProxyHops).toBe(10);
    for (const value of ['-1', '11', '1.5', 'abc', '']) {
      expect(configError({ ...base, TRUST_PROXY_HOPS: value }).variables).toEqual([
        'TRUST_PROXY_HOPS',
      ]);
    }
  });
});

describe('the shared rules of the apps', () => {
  it('TC-R1-06-03 (e) (unit) portalOriginSchema accepts an origin, https, or http in development and test', () => {
    for (const nodeEnv of ['development', 'test', 'production']) {
      const schema = portalOriginSchema({ NODE_ENV: nodeEnv });
      expect(schema.safeParse('https://portal.example.test').success, nodeEnv).toBe(true);
      expect(schema.safeParse('https://portal.example.test:8443').success, nodeEnv).toBe(true);
      expect(schema.safeParse('http://localhost:3101').success, nodeEnv).toBe(
        nodeEnv !== 'production',
      );
      for (const bad of [
        'https://portal.example.test/',
        'https://portal.example.test/path',
        'https://portal.example.test?q=1',
        'https://portal.example.test#f',
        'ftp://portal.example.test',
        'portal.example.test',
        '',
      ]) {
        expect(schema.safeParse(bad).success, `${nodeEnv} ${bad}`).toBe(false);
      }
    }
    expect(portalOriginSchema({}).safeParse('http://localhost:3101').success).toBe(false);
  });

  it('TC-R1-01-08 (unit) namesOf gives the variables of a ConfigError, and no other error', () => {
    expect(namesOf(() => loadConfig(base))).toEqual([]);
    expect(namesOf(() => loadConfig({ ...base, PORT: 'x', LOG_LEVEL: 'y' }))).toEqual([
      'PORT',
      'LOG_LEVEL',
    ]);
    const other = new Error('other');
    expect(() =>
      namesOf(() => {
        throw other;
      }),
    ).toThrow(other);
  });
});
