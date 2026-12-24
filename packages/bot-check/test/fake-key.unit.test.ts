// The settings of the bot check refuse the example key of .env.example outside development and
// test (R1-35, design §16). The value comes from the file, not from a copy.
import { readFileSync } from 'node:fs';
import { ConfigError } from '@prb/config';
import { testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadBotCheckConfig } from '../src/index.js';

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

const NAME = 'BOT_CHECK_HMAC_KEY';

function settings(key: string): Settings {
  return { BOT_CHECK_ADAPTER: 'pow', [NAME]: key };
}

describe('the example key of the bot check', () => {
  it('TC-R1-35-16 (bot check) the example key is refused in production and with no NODE_ENV', () => {
    const value = exampleValue(NAME);
    // The control: the same settings with a new key load.
    const good = settings(testPassword('bot-check-hmac'));
    expect(refused(loadBotCheckConfig, { ...good, NODE_ENV: 'production' }, value)).toEqual([]);
    expect(refused(loadBotCheckConfig, good, value)).toEqual([]);

    const bad = settings(value);
    expect(refused(loadBotCheckConfig, { ...bad, NODE_ENV: 'production' }, value)).toEqual([NAME]);
    expect(refused(loadBotCheckConfig, bad, value)).toEqual([NAME]);
  });

  it('TC-R1-35-16 (bot check, development) the example key loads in development and test', () => {
    const value = exampleValue(NAME);
    for (const NODE_ENV of ['development', 'test']) {
      expect(refused(loadBotCheckConfig, { ...settings(value), NODE_ENV }, value)).toEqual([]);
    }
  });
});
