// The example S3 keys of .env.example are in the repository (R1-35, design §16): the file store refuses
// them outside development and test. The values come from the file: this test has no copy of them.
import { readFileSync } from 'node:fs';
import { ConfigError } from '@prb/config';
import { describe, expect, it } from 'vitest';
import { loadFilesConfig } from '../src/config.js';

const ID = 'FILES_S3_ACCESS_KEY_ID';
const SECRET = 'FILES_S3_SECRET_ACCESS_KEY';
const EXAMPLE = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');

function exampleValue(name: string): string {
  const line = EXAMPLE.split('\n').find((text) => text.startsWith(`${name}=`));
  const value = line?.slice(name.length + 1).trimEnd() ?? '';
  if (value === '') throw new Error(`.env.example has no ${name}`);
  return value;
}

const EXAMPLE_KEYS = { [ID]: exampleValue(ID), [SECRET]: exampleValue(SECRET) };
const OWN_KEYS = { [ID]: 'own-id', [SECRET]: 'own-secret-of-the-test' };
const SETTINGS: NodeJS.ProcessEnv = {
  FILES_S3_BUCKET: 'prb-test',
  FILES_S3_REGION: 'ap-south-1',
  FILES_S3_PUBLIC_ENDPOINT: 'https://files.prb.example.test',
};

// NODE_ENV of a server: no value and other names count as production.
const SERVER_ENVS: NodeJS.ProcessEnv[] = [
  { NODE_ENV: 'production' },
  {},
  { NODE_ENV: '' },
  { NODE_ENV: 'staging' },
];

// The variables of the ConfigError, or an empty list when the settings load. No text of the error
// may show a key.
function refused(env: NodeJS.ProcessEnv): string[] {
  try {
    loadFilesConfig({ ...SETTINGS, ...env });
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    const e = error as ConfigError;
    for (const text of [e.message, e.stack ?? '', JSON.stringify(e)]) {
      for (const value of Object.values(EXAMPLE_KEYS)) expect(text).not.toContain(value);
    }
    return e.variables;
  }
  return [];
}

describe('the example S3 keys', () => {
  it.each(SERVER_ENVS)('TC-R1-35-16 the file store refuses them with the environment %j', (env) => {
    expect(refused({ ...env, ...EXAMPLE_KEYS })).toEqual([ID, SECRET]);
    expect(refused({ ...env, ...OWN_KEYS, [SECRET]: exampleValue(SECRET) })).toEqual([SECRET]);
    // Controls: own keys, and no keys (the role of the host).
    expect(refused({ ...env, ...OWN_KEYS })).toEqual([]);
    expect(refused(env)).toEqual([]);
  });

  it('TC-R1-35-16 (development) the file store loads them in development and test', () => {
    for (const NODE_ENV of ['development', 'test']) {
      expect(refused({ NODE_ENV, ...EXAMPLE_KEYS })).toEqual([]);
    }
  });
});
