// The settings of the bot check (loadBotCheckConfig). The value of a setting is never in an error.
import { ConfigError } from '@prb/config';
import { testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { loadBotCheckConfig } from '../src/index.js';

function failure(load: () => unknown): ConfigError {
  let error: unknown;
  try {
    load();
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(ConfigError);
  return error as ConfigError;
}

describe('loadBotCheckConfig', () => {
  it('TC-R1-06-03 (bot check) the settings of the bot check', () => {
    const key = testPassword('bot-check-hmac');
    const config = loadBotCheckConfig({
      NODE_ENV: 'production',
      BOT_CHECK_ADAPTER: 'pow',
      BOT_CHECK_HMAC_KEY: key,
    });
    expect(config).toStrictEqual({
      adapter: 'pow',
      hmacKey: key,
      difficultyBits: 18,
      challengeTtlSeconds: 300,
      ipFree: 10,
      deviceFree: 5,
      windowSeconds: 600,
    });
    const none = failure(() => loadBotCheckConfig({ NODE_ENV: 'test', BOT_CHECK_HMAC_KEY: key }));
    expect(none.variables).toEqual(['BOT_CHECK_ADAPTER']);
    for (const text of [none.message, String(none), JSON.stringify(none)]) {
      expect(text).not.toContain(key);
    }
  });
});
