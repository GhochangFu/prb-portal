// The SMS relay settings (R1-110): the address is required and checked only with
// SMS_ADAPTER=relay, and SMS_DLT_ENTITY_ID is optional with it. A ConfigError names the variables,
// never a value.
import { ConfigError } from '@prb/config';
import { notifyTestEnv, testPassword } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { createAdapters, loadNotifyConfig, loadOtpConfig } from '../src/index.js';
import type { NotifyConfig } from '../src/index.js';

const URL_VALUE = 'https://sms-relay.example.test';
const ENTITY_ID = '1001000000000000001';
const ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'test',
  ...notifyTestEnv(),
  SMS_ADAPTER: 'relay',
  SMS_RELAY_URL: URL_VALUE,
};
const ZEPTOMAIL: NodeJS.ProcessEnv = {
  EMAIL_ADAPTER: 'zeptomail',
  ZEPTOMAIL_API_KEY: testPassword('zeptomail'),
  ZEPTOMAIL_API_URL: 'https://zeptomail.example.test',
};
const REAL_ENV: NodeJS.ProcessEnv = {
  ...without(ENV, 'NOTIFY_ALLOW_FAKE_SENDERS'),
  NODE_ENV: 'production',
  ...ZEPTOMAIL,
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

// The environment with the value of the variable. `undefined`: the variable is not set.
function withValue(
  values: NodeJS.ProcessEnv,
  name: string,
  value: string | undefined,
): NodeJS.ProcessEnv {
  return { ...without(values, name), ...(value === undefined ? {} : { [name]: value }) };
}

describe('the SMS relay settings', () => {
  it.each([
    ['(a)', URL_VALUE, URL_VALUE],
    ['(b)', `${URL_VALUE}/`, URL_VALUE],
    ['(c)', `${URL_VALUE}:8443`, `${URL_VALUE}:8443`],
  ])('TC-R1-110-42 %s the address %s loads', (_case, url, expected) => {
    const config = loadNotifyConfig({ ...ENV, SMS_RELAY_URL: url });
    expect(config.smsAdapter).toBe('relay');
    expect(config.smsRelayUrl).toBe(expected);
  });

  describe.each<[string, NodeJS.ProcessEnv]>([
    ['test', { NODE_ENV: 'test' }],
    ['development', { NODE_ENV: 'development' }],
    ['production', { NODE_ENV: 'production', NOTIFY_ALLOW_FAKE_SENDERS: 'true' }],
  ])('TC-R1-110-43 NODE_ENV=%s', (_nodeEnv, changes) => {
    it.each<[string, string | undefined]>([
      ['(a)', undefined],
      ['(b)', ''],
      ['(c)', 'http://sms-relay.example.test'],
      ['(d)', 'https://sms-relay.example.test/api/Notification/send-smsserv-php'],
      ['(e)', 'https://user:pw-x@sms-relay.example.test'],
      ['(f)', 'https://sms-relay.example.test?a=1'],
      ['(g)', 'https://sms-relay.example.test#a'],
      ['(h)', 'sms-relay.example.test'],
      ['(i)', 'https://'],
    ])('TC-R1-110-43 %s the address %s is refused and never shown', (_case, url) => {
      const values = withValue({ ...ENV, ...changes }, 'SMS_RELAY_URL', url);
      const error = configError(() => loadNotifyConfig(values));
      expect(error.variables).toEqual(['SMS_RELAY_URL']);
      if (url === undefined || url === '') return;
      for (const text of errorTexts(error)) expect(text).not.toContain(url);
    });
  });

  it.each([
    ['not set', undefined],
    ['good', URL_VALUE],
    ['bad', 'http://x'],
  ])('TC-R1-110-44 (a) with SMS_ADAPTER=fake an address that is %s is ignored', (_case, url) => {
    const values = withValue({ ...ENV, SMS_ADAPTER: 'fake' }, 'SMS_RELAY_URL', url);
    const config = loadNotifyConfig(values);
    expect(config.smsAdapter).toBe('fake');
    expect(Object.keys(config)).not.toContain('smsRelayUrl');
  });

  it('TC-R1-110-44 (b) loadOtpConfig reads no SMS adapter setting', () => {
    const names = Object.keys(loadOtpConfig(ENV));
    expect(names).not.toContain('smsAdapter');
    expect(names).not.toContain('smsRelayUrl');
  });

  it.each([
    ['(a) not set', undefined, ''],
    ['(b) 19 digits', ENTITY_ID, ENTITY_ID],
  ])('TC-R1-110-45 SMS_DLT_ENTITY_ID %s loads', (_case, value, expected) => {
    const config = loadNotifyConfig(withValue(ENV, 'SMS_DLT_ENTITY_ID', value));
    expect(config.smsDltEntityId).toBe(expected);
  });

  it.each<[string, string | undefined, string]>([
    ['(c) 18 digits', '100100000000000000', 'relay'],
    ['(d) 20 digits', '10010000000000000011', 'relay'],
    ['(e) 18 digits and a letter', '100100000000000000a', 'relay'],
    ['(f) not set, with the fake adapter', undefined, 'fake'],
  ])('TC-R1-110-45 SMS_DLT_ENTITY_ID %s is refused', (_case, value, smsAdapter) => {
    const values = withValue({ ...ENV, SMS_ADAPTER: smsAdapter }, 'SMS_DLT_ENTITY_ID', value);
    expect(configError(() => loadNotifyConfig(values)).variables).toEqual(['SMS_DLT_ENTITY_ID']);
  });

  it.each<[string, NodeJS.ProcessEnv]>([
    ['(a) zeptomail', {}],
    ['(b) smtp', { EMAIL_ADAPTER: 'smtp', SMTP_URL: 'smtps://mail.example.test' }],
  ])('TC-R1-110-46 %s: production loads with no NOTIFY_ALLOW_FAKE_SENDERS', (_case, changes) => {
    const config = loadNotifyConfig({ ...REAL_ENV, ...changes });
    expect(config.allowFakeSenders).toBe(false);
    expect(config.smsAdapter).toBe('relay');
  });

  it.each<[string, NodeJS.ProcessEnv, string]>([
    ['(c) the memory email adapter', { EMAIL_ADAPTER: 'memory' }, 'EMAIL_ADAPTER'],
    ['(d) the fake SMS adapter', { SMS_ADAPTER: 'fake' }, 'SMS_ADAPTER'],
  ])('TC-R1-110-46 %s: production refuses it', (_case, changes, variable) => {
    const error = configError(() => loadNotifyConfig({ ...REAL_ENV, ...changes }));
    expect(error.variables).toEqual([variable]);
  });

  const emails: [string, NodeJS.ProcessEnv][] = [
    ['memory', { EMAIL_ADAPTER: 'memory' }],
    ['smtp', { EMAIL_ADAPTER: 'smtp', SMTP_URL: 'smtp://127.0.0.1:1025' }],
    ['zeptomail', ZEPTOMAIL],
  ];
  it.each(
    ['relay', 'fake'].flatMap((sms) => emails.map(([email, env]) => [sms, email, env] as const)),
  )('TC-R1-110-47 createAdapters gives the SMS adapter %s and the email adapter %s', (...pair) => {
    const [sms, email, env] = pair;
    const adapters = createAdapters(loadNotifyConfig({ ...ENV, ...env, SMS_ADAPTER: sms }));
    expect(adapters.sms.provider).toBe(sms);
    expect(adapters.email.provider).toBe(email);
    expect(() => {
      adapters.close();
    }).not.toThrow();
  });

  it('TC-R1-110-47 createAdapters without the address names the variable', () => {
    const config = Object.fromEntries(
      Object.entries(loadNotifyConfig(ENV)).filter(([name]) => name !== 'smsRelayUrl'),
    ) as unknown as NotifyConfig;
    expect(configError(() => createAdapters(config)).variables).toEqual(['SMS_RELAY_URL']);
  });
});
