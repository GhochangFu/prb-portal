import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  loadConfig,
  namesOf,
  portalOriginSchema,
  requireTrustProxyHops,
} from './index.js';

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
        redisQueueUrl: 'redis://localhost:6379',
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
      'redisQueueUrl',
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

describe('REDIS_QUEUE_URL (R1-39)', () => {
  // ENV of the test-case file: no REDIS_QUEUE_URL key.
  const ENV = {
    NODE_ENV: 'test',
    API_GROUP: 'candidate',
    PORT: '3000',
    CENTRAL_DATABASE_URL: 'postgres://prb_app:fake@127.0.0.1:5432/prb_central',
    REDIS_URL: 'redis://127.0.0.1:6379',
    LOG_LEVEL: 'info',
  };

  function expectCE(env: NodeJS.ProcessEnv, ...names: string[]): ConfigError {
    const e = configError(env);
    expect(e.variables).toEqual(names);
    expect(e.message).toBe(`Invalid or missing settings: ${names.join(', ')}`);
    return e;
  }

  it('TC-R1-39-01 no REDIS_QUEUE_URL gives the value of REDIS_URL', () => {
    const config = loadConfig(ENV);
    expect(config.redisQueueUrl).toBe('redis://127.0.0.1:6379');
    expect(config.redisUrl).toBe('redis://127.0.0.1:6379');
  });

  it('TC-R1-39-02 an empty REDIS_QUEUE_URL gives the value of REDIS_URL', () => {
    expect(loadConfig({ ...ENV, REDIS_QUEUE_URL: '' }).redisQueueUrl).toBe(
      'redis://127.0.0.1:6379',
    );
  });

  it('TC-R1-39-03 a set REDIS_QUEUE_URL is used and REDIS_URL does not change', () => {
    const config = loadConfig({ ...ENV, REDIS_QUEUE_URL: 'redis://queue-redis:6380' });
    expect(config.redisQueueUrl).toBe('redis://queue-redis:6380');
    expect(config.redisUrl).toBe('redis://127.0.0.1:6379');
  });

  it('TC-R1-39-04 the TLS form, a password and a database number are accepted unchanged', () => {
    for (const value of [
      'rediss://queue.example.net:6380',
      'rediss://queue.example.net',
      'redis://:queue-pw-4471@queue-redis:6380/2',
    ]) {
      expect(loadConfig({ ...ENV, REDIS_QUEUE_URL: value }).redisQueueUrl).toBe(value);
    }
  });

  it('TC-R1-39-05 REDIS_QUEUE_URL has the rule of REDIS_URL', () => {
    const V = [
      'redis://h:6379',
      'rediss://h',
      'REDIS://h:6379',
      'redis://h',
      'redis://:pw@h:6379/1',
      'redis://[::1]:6379',
      'http://h:6379',
      'https://h',
      'redis://',
      'redis:///0',
      'h:6379',
      '   ',
      'redis+sentinel://h:26379',
      'unix:///tmp/redis.sock',
    ];
    V.forEach((v, index) => {
      if (index < 6) {
        expect(() => loadConfig({ ...ENV, REDIS_URL: v }), v).not.toThrow();
        expect(() => loadConfig({ ...ENV, REDIS_QUEUE_URL: v }), v).not.toThrow();
      } else {
        expectCE({ ...ENV, REDIS_URL: v }, 'REDIS_URL');
        expectCE({ ...ENV, REDIS_QUEUE_URL: v }, 'REDIS_QUEUE_URL');
      }
    });
  });

  it('TC-R1-39-06 a bad scheme names REDIS_QUEUE_URL only', () => {
    const e = expectCE({ ...ENV, REDIS_QUEUE_URL: 'http://queue-redis:6379' }, 'REDIS_QUEUE_URL');
    expect(e.message).toBe('Invalid or missing settings: REDIS_QUEUE_URL');
  });

  it('TC-R1-39-07 no host, no scheme and only spaces are refused', () => {
    for (const value of ['redis://', 'queue-redis:6379', '   ']) {
      expectCE({ ...ENV, REDIS_QUEUE_URL: value }, 'REDIS_QUEUE_URL');
    }
  });

  it('TC-R1-39-08 the error does not show the value', () => {
    const e = expectCE(
      { ...ENV, REDIS_QUEUE_URL: 'ftp://:queue-pw-4471@queue-redis:6380' },
      'REDIS_QUEUE_URL',
    );
    for (const text of [e.message, String(e), e.stack ?? '', JSON.stringify(e)]) {
      for (const secret of ['queue-pw-4471', 'queue-redis', '6380', 'ftp:']) {
        expect(text).not.toContain(secret);
      }
    }
  });

  it('TC-R1-39-09 a bad REDIS_URL with no REDIS_QUEUE_URL names REDIS_URL only', () => {
    const e = expectCE({ ...ENV, REDIS_URL: 'http://cache:6379' }, 'REDIS_URL');
    expect(e.variables).not.toContain('REDIS_QUEUE_URL');
  });

  it('TC-R1-39-10 2 bad URLs give 1 error with the 2 names', () => {
    expectCE(
      { ...ENV, REDIS_URL: 'http://cache:6379', REDIS_QUEUE_URL: 'http://queue:6379' },
      'REDIS_URL',
      'REDIS_QUEUE_URL',
    );
  });

  it('TC-R1-39-11 a good queue URL with a bad REDIS_URL names REDIS_URL only', () => {
    expectCE(
      { ...ENV, REDIS_URL: 'redis://', REDIS_QUEUE_URL: 'redis://queue-redis:6380' },
      'REDIS_URL',
    );
  });
});

describe('requireTrustProxyHops', () => {
  it('TC-R1-46-70 (config) TRUST_PROXY_HOPS has no default when NODE_ENV is production', () => {
    let error: unknown;
    try {
      requireTrustProxyHops({ ...base, NODE_ENV: 'production' });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).variables).toEqual(['TRUST_PROXY_HOPS']);
    for (const value of ['0', '1', '2', '10']) {
      expect(() => {
        requireTrustProxyHops({ ...base, NODE_ENV: 'production', TRUST_PROXY_HOPS: value });
      }, value).not.toThrow();
    }
    // Outside production the default 0 stays.
    for (const nodeEnv of ['development', 'test']) {
      expect(() => {
        requireTrustProxyHops({ ...base, NODE_ENV: nodeEnv });
      }, nodeEnv).not.toThrow();
    }
  });
});
