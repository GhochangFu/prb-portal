// The settings of the staff accounts refuse the example keys of .env.example outside development
// and test (R1-35, design §16). The values come from the file, not from a copy.
import { readFileSync } from 'node:fs';
import { ConfigError } from '@prb/config';
import { staffTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadStaffConfig, loadStaffLoginUnlockConfig } from '../src/config.js';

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

// Good settings with new keys and no NODE_ENV. The 2 origins are https, so that only the key can
// stop the loader in production.
function settings(): Settings {
  return { ...staffTestEnv(), REDIS_URL: 'redis://localhost:6379' };
}

const CASES: [string, string, Loader][] = [
  ['loadStaffConfig', 'STAFF_SESSION_HMAC_KEY', loadStaffConfig],
  ['loadStaffConfig', 'STAFF_TOTP_KEY', loadStaffConfig],
  // The break-glass command reads the key with its own loader.
  ['loadStaffLoginUnlockConfig', 'STAFF_SESSION_HMAC_KEY', loadStaffLoginUnlockConfig],
];

describe('the example keys of the staff accounts', () => {
  it.each(CASES)(
    'TC-R1-35-16 (staff) %s refuses the example %s in production and with no NODE_ENV',
    (_loader, name, load) => {
      const value = exampleValue(name);
      const env = settings();
      // The control: the same settings with a new key load.
      expect(refused(load, { ...env, NODE_ENV: 'production' }, value)).toEqual([]);
      expect(refused(load, env, value)).toEqual([]);

      const bad = { ...env, [name]: value };
      expect(refused(load, { ...bad, NODE_ENV: 'production' }, value)).toEqual([name]);
      expect(refused(load, bad, value)).toEqual([name]);
    },
  );

  it.each(CASES)(
    'TC-R1-35-16 (staff, development) %s loads the example %s in development and test',
    (_loader, name, load) => {
      const value = exampleValue(name);
      for (const NODE_ENV of ['development', 'test']) {
        expect(refused(load, { ...settings(), [name]: value, NODE_ENV }, value)).toEqual([]);
      }
    },
  );
});
