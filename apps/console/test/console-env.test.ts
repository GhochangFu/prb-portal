import { readFileSync } from 'node:fs';
import { ConfigError } from '@prb/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  consoleTrustProxyHops,
  loadConsoleEnv,
  loadFilesOrigin,
  loadSessionWarningSeconds,
} from '../lib/console-env.js';

/** The error of loadConsoleEnv for an environment, or undefined. */
function errorOf(env: NodeJS.ProcessEnv): unknown {
  try {
    loadConsoleEnv(env);
    return undefined;
  } catch (error) {
    return error;
  }
}

describe('console settings', () => {
  it.each([
    ['(a) not set', undefined],
    ['(b) empty', ''],
    ['(c) ftp', 'ftp://api.prb.example.test'],
    ['(d) a path', 'http://api:3101/admin'],
    ['(e) a user', 'http://user:pw@api:3101'],
  ])('TC-R1-24-01 %s: ADMIN_API_URL gives a ConfigError with only its name', (_, value) => {
    const env: NodeJS.ProcessEnv =
      value === undefined ? { NODE_ENV: 'test' } : { NODE_ENV: 'test', ADMIN_API_URL: value };
    const error = errorOf(env);
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).variables).toEqual(['ADMIN_API_URL']);
    if (value) expect((error as ConfigError).message).not.toContain(value);
  });

  it.each([
    ['(f)', 'http://api:3101'],
    ['(g)', 'https://api.prb.example.test'],
  ])('TC-R1-24-01 %s: an http or https origin loads', (_, value) => {
    expect(loadConsoleEnv({ NODE_ENV: 'test', ADMIN_API_URL: value })).toEqual({
      adminApiUrl: value,
    });
  });

  it('TC-R1-24-01 .env.example has ADMIN_API_URL with a local fake value', () => {
    const text = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');
    expect(text).toMatch(/^#? ?ADMIN_API_URL=http:\/\/localhost:\d+$/m);
  });

  it('TC-R1-24-01 (docs) the README names ADMIN_API_URL, the dashboard routes and the dev set-up', () => {
    const text = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
    expect(text).toContain('ADMIN_API_URL');
    expect(text).toContain('/admin/v1/dashboard/drives');
    expect(text).toContain('X-Prb-Background');
    expect(text).toContain('pnpm --filter console dev:origin');
  });
});

describe('console TRUST_PROXY_HOPS', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('TC-R1-46-71 (env) the console reads TRUST_PROXY_HOPS, with no default in production', () => {
    const errorOfHops = (): unknown => {
      try {
        consoleTrustProxyHops();
        return undefined;
      } catch (error) {
        return error;
      }
    };
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('TRUST_PROXY_HOPS', undefined);
    expect(consoleTrustProxyHops()).toBe(0);
    for (const value of ['0', '1', '2', '10']) {
      vi.stubEnv('TRUST_PROXY_HOPS', value);
      expect(consoleTrustProxyHops()).toBe(Number(value));
    }
    for (const value of ['', '-1', '11', '1.5', 'abc']) {
      vi.stubEnv('TRUST_PROXY_HOPS', value);
      const error = errorOfHops();
      expect(error, value).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).variables).toEqual(['TRUST_PROXY_HOPS']);
    }
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('TRUST_PROXY_HOPS', undefined);
    const error = errorOfHops();
    expect(error).toBeInstanceOf(ConfigError);
    expect((error as ConfigError).variables).toEqual(['TRUST_PROXY_HOPS']);
    vi.stubEnv('TRUST_PROXY_HOPS', '2');
    expect(consoleTrustProxyHops()).toBe(2);
  });
});

describe('console FILES_S3_PUBLIC_ENDPOINT', () => {
  type NodeEnv = NodeJS.ProcessEnv['NODE_ENV'];

  /** The error of loadFilesOrigin for an environment, or undefined. */
  function filesErrorOf(env: NodeJS.ProcessEnv): unknown {
    try {
      loadFilesOrigin(env);
      return undefined;
    } catch (error) {
      return error;
    }
  }

  it.each([
    ['test', 'http://store.test:8333'],
    ['development', 'http://localhost:9000'],
    ['production', 'https://files.prb.example.test'],
    ['production', 'http://127.0.0.1:3112'],
    ['production', 'http://localhost:3112'],
    ['production', 'http://[::1]:3112'],
  ])('TC-R1-25-62 (env) NODE_ENV %s: %s is the origin of the store', (nodeEnv, value) => {
    expect(loadFilesOrigin({ NODE_ENV: nodeEnv as NodeEnv, FILES_S3_PUBLIC_ENDPOINT: value })).toBe(
      value,
    );
  });

  it.each([
    ['test', undefined],
    ['test', ''],
    ['test', 'ftp://store.test'],
    ['test', 'http://store.test:8333/bucket'],
    ['test', 'http://user:pw@store.test:8333'],
    ['test', 'http://store.test:8333?x=1'],
    ['production', 'http://store.test:8333'],
    ['production', 'http://files.prb.example.test'],
  ])(
    'TC-R1-25-62 (env) NODE_ENV %s: %s gives a ConfigError with only the name',
    (nodeEnv, value) => {
      const env: NodeJS.ProcessEnv =
        value === undefined
          ? { NODE_ENV: nodeEnv as NodeEnv }
          : { NODE_ENV: nodeEnv as NodeEnv, FILES_S3_PUBLIC_ENDPOINT: value };
      const error = filesErrorOf(env);
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).variables).toEqual(['FILES_S3_PUBLIC_ENDPOINT']);
      if (value) expect((error as ConfigError).message).not.toContain(value);
    },
  );

  it('TC-R1-25-62 (env) .env.example names FILES_S3_PUBLIC_ENDPOINT for the console server', () => {
    const text = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');
    expect(text).toMatch(/^# The console server .*FILES_S3_PUBLIC_ENDPOINT/m);
  });
});

describe('console CONSOLE_SESSION_WARNING_SECONDS', () => {
  /** The error of loadSessionWarningSeconds for a value, or undefined. */
  function warningErrorOf(value: string): unknown {
    try {
      loadSessionWarningSeconds({ NODE_ENV: 'test', CONSOLE_SESSION_WARNING_SECONDS: value });
      return undefined;
    } catch (error) {
      return error;
    }
  }

  it('TC-R1-52-01 no value gives 300 (owner answer Q1); 30 and 600 load', () => {
    expect(loadSessionWarningSeconds({ NODE_ENV: 'test' })).toBe(300);
    expect(
      loadSessionWarningSeconds({ NODE_ENV: 'test', CONSOLE_SESSION_WARNING_SECONDS: '30' }),
    ).toBe(30);
    expect(
      loadSessionWarningSeconds({ NODE_ENV: 'test', CONSOLE_SESSION_WARNING_SECONDS: '600' }),
    ).toBe(600);
  });

  it.each(['29', '601', '', '1e2', '120.5', 'two'])(
    'TC-R1-52-01 the value "%s" gives a ConfigError with only the name',
    (value) => {
      const error = warningErrorOf(value);
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).variables).toEqual(['CONSOLE_SESSION_WARNING_SECONDS']);
      if (value) expect((error as ConfigError).message).not.toContain(value);
    },
  );
});
