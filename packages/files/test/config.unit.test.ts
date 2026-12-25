import { readFileSync } from 'node:fs';
import { ConfigError } from '@prb/config';
import { describe, expect, it } from 'vitest';
import { loadFilesConfig } from '../src/config.js';

const SECRET = 'zz-secret-value-of-the-test-1234567890';
const BASE: NodeJS.ProcessEnv = {
  // http is allowed only in development and test (R1-35).
  NODE_ENV: 'test',
  FILES_S3_BUCKET: 'prb-test',
  FILES_S3_ENDPOINT: 'http://localhost:9000',
  FILES_S3_PUBLIC_ENDPOINT: 'http://localhost:9000',
  FILES_S3_REGION: 'ap-south-1',
  FILES_S3_ACCESS_KEY_ID: 'fake-id',
  FILES_S3_SECRET_ACCESS_KEY: SECRET,
};

function failure(env: NodeJS.ProcessEnv): ConfigError {
  try {
    loadFilesConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return error as ConfigError;
  }
  throw new Error('The settings parser did not throw.');
}

function without(name: string): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(BASE).filter(([key]) => key !== name));
}

describe('loadFilesConfig', () => {
  it('TC-R1-15-43 (a) all settings set give the values and the defaults', () => {
    expect(loadFilesConfig(BASE)).toEqual({
      s3: {
        bucket: 'prb-test',
        endpoint: 'http://localhost:9000',
        publicEndpoint: 'http://localhost:9000',
        region: 'ap-south-1',
        accessKeyId: 'fake-id',
        secretAccessKey: SECRET,
      },
      uploadLinkTtlSeconds: 300,
      readLinkTtlSeconds: 60,
      uploadConfirmTtlSeconds: 1800,
      uploadLinksPerHour: 20,
    });
  });

  it('TC-R1-15-43 (a) the numeric settings and the empty settings', () => {
    const config = loadFilesConfig({
      ...without('FILES_S3_ENDPOINT'),
      FILES_S3_ACCESS_KEY_ID: '',
      FILES_S3_SECRET_ACCESS_KEY: '',
      UPLOAD_LINK_TTL_SECONDS: '900',
      READ_LINK_TTL_SECONDS: '1',
      UPLOAD_CONFIRM_TTL_SECONDS: '60',
      UPLOAD_LINKS_PER_HOUR: '1000',
    });
    expect(config.s3.endpoint).toBeUndefined();
    expect(config.s3.accessKeyId).toBeUndefined();
    expect(config.s3.secretAccessKey).toBeUndefined();
    expect(config.uploadLinkTtlSeconds).toBe(900);
    expect(config.readLinkTtlSeconds).toBe(1);
    expect(config.uploadConfirmTtlSeconds).toBe(60);
    expect(config.uploadLinksPerHour).toBe(1000);
  });

  it('TC-R1-15-43 (b) no bucket names FILES_S3_BUCKET only', () => {
    expect(failure(without('FILES_S3_BUCKET')).variables).toEqual(['FILES_S3_BUCKET']);
    expect(failure({ ...BASE, FILES_S3_BUCKET: '' }).variables).toEqual(['FILES_S3_BUCKET']);
  });

  it('TC-R1-15-43 (c, d) a number out of range or not a number names the setting', () => {
    const cases: [string, string][] = [
      ['UPLOAD_LINK_TTL_SECONDS', '0'],
      ['UPLOAD_LINK_TTL_SECONDS', '901'],
      ['UPLOAD_LINK_TTL_SECONDS', '30.5'],
      ['UPLOAD_LINK_TTL_SECONDS', 'abc'],
      ['READ_LINK_TTL_SECONDS', '0'],
      ['READ_LINK_TTL_SECONDS', '301'],
      ['UPLOAD_CONFIRM_TTL_SECONDS', '59'],
      ['UPLOAD_CONFIRM_TTL_SECONDS', '86401'],
      ['UPLOAD_LINKS_PER_HOUR', '0'],
      ['UPLOAD_LINKS_PER_HOUR', '1001'],
    ];
    for (const [name, value] of cases) {
      expect(failure({ ...BASE, [name]: value }).variables, `${name}=${value}`).toEqual([name]);
    }
  });

  it('TC-R1-15-43 an endpoint that is not an http or https origin is refused', () => {
    const bad = [
      'http://localhost:9000/path',
      'http://localhost:9000/?a=b',
      'http://user:pass@localhost:9000',
      'ftp://localhost:9000',
      'localhost:9000',
      'not a url',
    ];
    for (const value of bad) {
      expect(failure({ ...BASE, FILES_S3_PUBLIC_ENDPOINT: value }).variables).toEqual([
        'FILES_S3_PUBLIC_ENDPOINT',
      ]);
      expect(failure({ ...BASE, FILES_S3_ENDPOINT: value }).variables).toEqual([
        'FILES_S3_ENDPOINT',
      ]);
    }
    expect(
      loadFilesConfig({ ...BASE, FILES_S3_PUBLIC_ENDPOINT: 'https://files.example.org' }).s3
        .publicEndpoint,
    ).toBe('https://files.example.org');
  });

  it('TC-R1-15-43 only 1 of the 2 key settings is refused', () => {
    expect(failure(without('FILES_S3_SECRET_ACCESS_KEY')).variables).toEqual([
      'FILES_S3_SECRET_ACCESS_KEY',
    ]);
    expect(failure(without('FILES_S3_ACCESS_KEY_ID')).variables).toEqual([
      'FILES_S3_ACCESS_KEY_ID',
    ]);
    const env = { ...without('FILES_S3_ACCESS_KEY_ID'), FILES_S3_SECRET_ACCESS_KEY: undefined };
    expect(loadFilesConfig(env).s3.secretAccessKey).toBeUndefined();
  });

  it('TC-R1-15-43 the error shows no value of the environment', () => {
    const env = { ...BASE, FILES_S3_PUBLIC_ENDPOINT: `http://user:${SECRET}@host/x` };
    const error = failure({ ...env, UPLOAD_LINK_TTL_SECONDS: `901${SECRET}` });
    expect(error.variables).toEqual(['FILES_S3_PUBLIC_ENDPOINT', 'UPLOAD_LINK_TTL_SECONDS']);
    for (const text of [String(error), JSON.stringify(error), error.message]) {
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain('user:');
    }
  });
});

describe('.env.example', () => {
  const NAMES = [
    'FILES_S3_BUCKET',
    'FILES_S3_ENDPOINT',
    'FILES_S3_PUBLIC_ENDPOINT',
    'FILES_S3_REGION',
    'FILES_S3_ACCESS_KEY_ID',
    'FILES_S3_SECRET_ACCESS_KEY',
    'UPLOAD_LINK_TTL_SECONDS',
    'READ_LINK_TTL_SECONDS',
    'UPLOAD_CONFIRM_TTL_SECONDS',
    'UPLOAD_LINKS_PER_HOUR',
  ];

  it('TC-R1-15-43 (env example) .env.example has each new setting with a fake value', () => {
    const text = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');
    for (const name of NAMES) {
      const line = text.split('\n').find((l) => new RegExp(`^#? ?${name}=`).test(l));
      expect(line, name).toBeDefined();
      const value = (line ?? '').replace(/^#? ?[A-Z0-9_]+=/, '');
      expect(value, name).not.toBe('');
      expect(value, name).not.toMatch(/[A-Za-z0-9+/]{20,}/);
    }
  });

  it('TC-R1-15-43 (env example) the values of the file pass the parser', () => {
    const text = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');
    const env: NodeJS.ProcessEnv = { NODE_ENV: 'development' };
    for (const name of NAMES) {
      const match = new RegExp(`^#? ?${name}=(.*)$`, 'm').exec(text);
      env[name] = match?.[1] ?? '';
    }
    expect(() => loadFilesConfig(env)).not.toThrow();
  });
});
