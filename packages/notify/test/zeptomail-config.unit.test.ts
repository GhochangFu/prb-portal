// The ZeptoMail settings (R1-110): the key and the address are required and checked only with
// EMAIL_ADAPTER=zeptomail. A ConfigError names the variables, never a value.
import { randomBytes } from 'node:crypto';
import { ConfigError } from '@prb/config';
import { notifyTestEnv, testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { createAdapters, loadNotifyConfig } from '../src/index.js';
import type { NotifyConfig } from '../src/index.js';

const KEY = testPassword('zeptomail');
const URL_VALUE = 'https://zeptomail.example.test';
const ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'test',
  ...notifyTestEnv(),
  EMAIL_ADAPTER: 'zeptomail',
  ZEPTOMAIL_API_KEY: KEY,
  ZEPTOMAIL_API_URL: URL_VALUE,
};

function configError(load: () => unknown): ConfigError {
  try {
    load();
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError);
    return e as ConfigError;
  }
  throw new Error('the function did not throw');
}

// Each text that can show an error: none may hold the given value.
function errorTexts(error: ConfigError): string[] {
  return [
    error.message,
    String(error),
    JSON.stringify(error),
    error.stack ?? '',
    JSON.stringify(error.variables),
  ];
}

// The environment without the names.
function without(values: NodeJS.ProcessEnv, ...names: string[]): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(values).filter(([name]) => !names.includes(name)));
}

// A key of n characters, made at run time.
function randomKey(length: number): string {
  return randomBytes(1024).toString('base64url').slice(0, length);
}

// KEY with a text in the middle.
function keyWith(text: string): string {
  return `${KEY.slice(0, 20)}${text}${KEY.slice(20)}`;
}

describe('the ZeptoMail settings', () => {
  it('TC-R1-110-01 the key and the address load', () => {
    const config = loadNotifyConfig(ENV);
    expect(config.emailAdapter).toBe('zeptomail');
    expect(config.zeptomailApiKey).toBe(KEY);
    expect(config.zeptomailApiUrl).toBe(URL_VALUE);
    expect(Object.keys(config)).not.toContain('smtpUrl');
  });

  it.each<[string, NodeJS.ProcessEnv, string[]]>([
    ['(a) no key', without(ENV, 'ZEPTOMAIL_API_KEY'), ['ZEPTOMAIL_API_KEY']],
    ['(b) an empty key', { ...ENV, ZEPTOMAIL_API_KEY: '' }, ['ZEPTOMAIL_API_KEY']],
    ['(c) no address', without(ENV, 'ZEPTOMAIL_API_URL'), ['ZEPTOMAIL_API_URL']],
    ['(d) an empty address', { ...ENV, ZEPTOMAIL_API_URL: '' }, ['ZEPTOMAIL_API_URL']],
    [
      '(e) no key and no address',
      without(ENV, 'ZEPTOMAIL_API_KEY', 'ZEPTOMAIL_API_URL'),
      ['ZEPTOMAIL_API_KEY', 'ZEPTOMAIL_API_URL'],
    ],
  ])('TC-R1-110-02 %s is refused', (_case, values, variables) => {
    expect(configError(() => loadNotifyConfig(values)).variables).toEqual(variables);
  });

  it.each([
    ['(a) 16 characters', randomKey(16)],
    ['(b) 1024 characters', randomKey(1024)],
  ])('TC-R1-110-03 a key of %s loads', (_case, key) => {
    expect(loadNotifyConfig({ ...ENV, ZEPTOMAIL_API_KEY: key }).zeptomailApiKey).toBe(key);
  });

  it.each([
    ['(c) 15 characters', randomKey(15)],
    ['(d) 1025 characters', randomKey(1025)],
    ['(e) the scheme in front', `Zoho-enczapikey ${KEY}`],
    ['(f) a space', keyWith(' ')],
    ['(g) a line break', keyWith('\r\n')],
    ['(h) a line break at the end', `${KEY}\n`],
    ['(i) a letter that is not ASCII', keyWith('é')],
    ['(j) U+007F', keyWith('\u007f')],
  ])('TC-R1-110-03 a key with %s is refused and never shown', (_case, key) => {
    const error = configError(() => loadNotifyConfig({ ...ENV, ZEPTOMAIL_API_KEY: key }));
    expect(error.variables).toEqual(['ZEPTOMAIL_API_KEY']);
    for (const text of errorTexts(error)) {
      expect(text).not.toContain(key);
      expect(text).not.toContain(KEY);
    }
  });

  describe.each<[string, NodeJS.ProcessEnv]>([
    ['test', { NODE_ENV: 'test' }],
    ['development', { NODE_ENV: 'development' }],
    ['production', { NODE_ENV: 'production', NOTIFY_ALLOW_FAKE_SENDERS: 'true' }],
  ])('TC-R1-110-04 NODE_ENV=%s', (_nodeEnv, changes) => {
    it.each([
      ['(a)', 'https://zeptomail.example.test/', 'https://zeptomail.example.test'],
      ['(b)', 'https://zeptomail.example.test:8443', 'https://zeptomail.example.test:8443'],
    ])('TC-R1-110-04 %s the address %s loads', (_case, url, expected) => {
      const config = loadNotifyConfig({ ...ENV, ...changes, ZEPTOMAIL_API_URL: url });
      expect(config.zeptomailApiUrl).toBe(expected);
    });

    it.each([
      ['(c)', 'http://zeptomail.example.test'],
      ['(d)', 'https://zeptomail.example.test/v1.1/email'],
      ['(e)', 'https://user:pw-x@zeptomail.example.test'],
      ['(f)', 'https://zeptomail.example.test?a=1'],
      ['(g)', 'https://zeptomail.example.test#a'],
      ['(h)', 'zeptomail.example.test'],
      ['(i)', 'https://'],
    ])('TC-R1-110-04 %s the address %s is refused and never shown', (_case, url) => {
      const error = configError(() =>
        loadNotifyConfig({ ...ENV, ...changes, ZEPTOMAIL_API_URL: url }),
      );
      expect(error.variables).toEqual(['ZEPTOMAIL_API_URL']);
      for (const text of errorTexts(error)) expect(text).not.toContain(url);
    });
  });

  describe.each<[string, NodeJS.ProcessEnv]>([
    ['(a) memory', { EMAIL_ADAPTER: 'memory' }],
    ['(b) smtp', { EMAIL_ADAPTER: 'smtp', SMTP_URL: 'smtp://127.0.0.1:1025' }],
  ])('TC-R1-110-05 EMAIL_ADAPTER %s', (_adapter, changes) => {
    it.each<[string, NodeJS.ProcessEnv]>([
      ['with', { ...ENV, ...changes }],
      [
        'with bad values of',
        { ...ENV, ZEPTOMAIL_API_KEY: 'a b', ZEPTOMAIL_API_URL: 'http://', ...changes },
      ],
      ['without', { ...without(ENV, 'ZEPTOMAIL_API_KEY', 'ZEPTOMAIL_API_URL'), ...changes }],
    ])('TC-R1-110-05 %s the 2 settings: they are not in the result', (_case, values) => {
      const config = loadNotifyConfig(values);
      expect(config.emailAdapter).toBe(changes.EMAIL_ADAPTER);
      expect(Object.keys(config)).not.toContain('zeptomailApiKey');
      expect(Object.keys(config)).not.toContain('zeptomailApiUrl');
      expect(Object.values(config)).not.toContain(KEY);
    });
  });

  it.each([
    ['(a) not set', undefined],
    ['(b) false', 'false'],
  ])('TC-R1-110-06 production with NOTIFY_ALLOW_FAKE_SENDERS %s refuses the fake SMS', (_c, v) => {
    const values: NodeJS.ProcessEnv = {
      ...ENV,
      NODE_ENV: 'production',
      ...(v === undefined ? {} : { NOTIFY_ALLOW_FAKE_SENDERS: v }),
    };
    expect(configError(() => loadNotifyConfig(values)).variables).toEqual(['SMS_ADAPTER']);
  });

  it('TC-R1-110-06 (c) production with NOTIFY_ALLOW_FAKE_SENDERS=true loads', () => {
    const config = loadNotifyConfig({
      ...ENV,
      NODE_ENV: 'production',
      NOTIFY_ALLOW_FAKE_SENDERS: 'true',
    });
    expect(config.allowFakeSenders).toBe(true);
    expect(config.emailAdapter).toBe('zeptomail');
  });

  it('TC-R1-110-08 (a) createAdapters gives the ZeptoMail adapter', () => {
    const adapters = createAdapters(loadNotifyConfig(ENV));
    expect(adapters.email.provider).toBe('zeptomail');
    expect(adapters.sms.provider).toBe('fake');
    expect(() => {
      adapters.close();
    }).not.toThrow();
  });

  it.each([
    ['(b)', 'zeptomailApiKey', 'ZEPTOMAIL_API_KEY'],
    ['(c)', 'zeptomailApiUrl', 'ZEPTOMAIL_API_URL'],
  ])('TC-R1-110-08 %s createAdapters without %s names the variable', (_case, field, variable) => {
    const config = Object.fromEntries(
      Object.entries(loadNotifyConfig(ENV)).filter(([name]) => name !== field),
    ) as unknown as NotifyConfig;
    expect(configError(() => createAdapters(config)).variables).toEqual([variable]);
  });
});
