// The settings of the candidate group refuse the example SESSION_HMAC_KEY of .env.example outside
// development and test (R1-35, design §16). The value comes from the file, not from a copy.
import { readFileSync } from 'node:fs';
import { ConfigError } from '@prb/config';
import { accountTestEnv, notifyTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadApiConfig } from '../src/config.js';

const EXAMPLE = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');

function exampleValue(name: string): string {
  const line = EXAMPLE.split('\n').find((text) => text.startsWith(`${name}=`));
  const value = line?.slice(name.length + 1).trimEnd() ?? '';
  if (value === '') throw new Error(`.env.example has no ${name}`);
  return value;
}

type Settings = Record<string, string>;
type Loader = (env: NodeJS.ProcessEnv) => unknown;

// The variables of the ConfigError of the loader, or an empty list when the settings load. No text
// of the error may show the value.
function refused(load: Loader, env: Settings, value: string): string[] {
  try {
    load(env);
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    const e = error as ConfigError;
    for (const text of [e.message, e.stack ?? '', JSON.stringify(e)]) {
      expect(text).not.toContain(value);
    }
    return e.variables;
  }
  return [];
}

const NAME = 'SESSION_HMAC_KEY';

// Good settings of the candidate group with new keys and no NODE_ENV.
function settings(): Settings {
  return {
    API_GROUP: 'candidate',
    PORT: '3000',
    CENTRAL_DATABASE_URL: 'postgres://prb_app@localhost:5432/prb_central',
    REDIS_URL: 'redis://localhost:6379',
    LOG_LEVEL: 'info',
    TRUST_PROXY_HOPS: '1',
    ...notifyTestEnv(),
    ...accountTestEnv(),
  };
}

describe('the example key of the candidate session', () => {
  it('TC-R1-35-16 (api) the example key is refused in production and with no NODE_ENV', () => {
    const value = exampleValue(NAME);
    const env = settings();
    // The control: with a new key production loads. With no NODE_ENV the API names only NODE_ENV.
    expect(refused(loadApiConfig, { ...env, NODE_ENV: 'production' }, value)).toEqual([]);
    expect(refused(loadApiConfig, env, value)).toEqual(['NODE_ENV']);

    const bad = { ...env, [NAME]: value };
    expect(refused(loadApiConfig, { ...bad, NODE_ENV: 'production' }, value)).toEqual([NAME]);
    expect(refused(loadApiConfig, bad, value)).toEqual(['NODE_ENV', NAME]);
  });

  it('TC-R1-35-16 (api, development) the example key loads in development and test', () => {
    const value = exampleValue(NAME);
    for (const NODE_ENV of ['development', 'test']) {
      expect(refused(loadApiConfig, { ...settings(), [NAME]: value, NODE_ENV }, value)).toEqual([]);
    }
  });
});
