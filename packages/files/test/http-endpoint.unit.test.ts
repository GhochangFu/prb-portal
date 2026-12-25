// The endpoints of the file store have TLS outside development and test (R1-35, design §16.1): a
// plain http endpoint sends the files of the candidates and the signed links in clear text. The
// rule is the rule of AUDIT_S3_ENDPOINT (packages/audit/src/config.ts).
import { ConfigError } from '@prb/config';
import { describe, expect, it } from 'vitest';
import { loadFilesConfig } from '../src/config.js';

const ENDPOINT = 'FILES_S3_ENDPOINT';
const PUBLIC_ENDPOINT = 'FILES_S3_PUBLIC_ENDPOINT';
const HTTP = 'http://files.prb.example.test';
const HTTPS = 'https://files.prb.example.test';

// NODE_ENV of a server: no value and other names count as production.
const SERVER_ENVS: NodeJS.ProcessEnv[] = [
  { NODE_ENV: 'production' },
  {},
  { NODE_ENV: '' },
  { NODE_ENV: 'staging' },
];

// Settings with the 2 endpoints. Not given: FILES_S3_ENDPOINT is not set (AWS S3).
function settings(publicEndpoint: string, endpoint?: string): NodeJS.ProcessEnv {
  return {
    FILES_S3_BUCKET: 'prb-test',
    FILES_S3_REGION: 'ap-south-1',
    [PUBLIC_ENDPOINT]: publicEndpoint,
    ...(endpoint === undefined ? {} : { [ENDPOINT]: endpoint }),
  };
}

// The variables of the ConfigError, or an empty list when the settings load. No text of the error
// may show the address.
function refused(env: NodeJS.ProcessEnv): string[] {
  try {
    loadFilesConfig(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    const e = error as ConfigError;
    for (const text of [e.message, e.stack ?? '', JSON.stringify(e)]) {
      expect(text).not.toContain('files.prb.example.test');
    }
    return e.variables;
  }
  return [];
}

describe('the endpoints of the file store', () => {
  it.each(SERVER_ENVS)('TC-R1-35-17 an http endpoint is refused with the environment %j', (env) => {
    expect(refused({ ...settings(HTTP, HTTP), ...env })).toEqual([ENDPOINT, PUBLIC_ENDPOINT]);
    // Each of the 2 settings alone.
    expect(refused({ ...settings(HTTPS, HTTP), ...env })).toEqual([ENDPOINT]);
    expect(refused({ ...settings(HTTP, HTTPS), ...env })).toEqual([PUBLIC_ENDPOINT]);
    expect(refused({ ...settings(HTTP), ...env })).toEqual([PUBLIC_ENDPOINT]);
  });

  it('TC-R1-35-17 (https) an https endpoint loads in each environment', () => {
    for (const env of [...SERVER_ENVS, { NODE_ENV: 'development' }, { NODE_ENV: 'test' }]) {
      const config = loadFilesConfig({ ...settings(HTTPS, HTTPS), ...env });
      expect(config.s3).toMatchObject({ endpoint: HTTPS, publicEndpoint: HTTPS });
      expect(refused({ ...settings(HTTPS), ...env })).toEqual([]);
    }
  });

  it('TC-R1-35-17 (development) an http endpoint loads in development and test', () => {
    for (const NODE_ENV of ['development', 'test']) {
      const config = loadFilesConfig({ ...settings(HTTP, HTTP), NODE_ENV });
      expect(config.s3).toMatchObject({ endpoint: HTTP, publicEndpoint: HTTP });
    }
  });
});
