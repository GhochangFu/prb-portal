// Owner decision O15: outside development and test, the worker refuses an email connection
// without TLS. An SMTP_URL with a query or a fragment is refused in each NODE_ENV: nodemailer reads
// options from the query, and they win over the options of the code (lead change L11).
import { ConfigError } from '@prb/config';
import { notifyTestEnv } from '@prb/testing';
import { createTransport } from 'nodemailer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAdapters, loadNotifyConfig } from '../src/index.js';
import type { NotifyConfig } from '../src/index.js';

vi.mock('nodemailer', async (importOriginal) => {
  const real = await importOriginal<typeof import('nodemailer')>();
  return { ...real, createTransport: vi.fn(real.createTransport) };
});

// The environment of TC-R1-05-01 with EMAIL_ADAPTER=smtp. Production needs the setting of owner
// decision O7 for the fake SMS adapter of S0.
function smtpEnv(nodeEnv: string, url: string): NodeJS.ProcessEnv {
  return {
    NODE_ENV: nodeEnv,
    ...notifyTestEnv(),
    EMAIL_ADAPTER: 'smtp',
    SMTP_URL: url,
    ...(nodeEnv === 'production' ? { NOTIFY_ALLOW_FAKE_SENDERS: 'true' } : {}),
  };
}

function configError(values: NodeJS.ProcessEnv): ConfigError {
  try {
    loadNotifyConfig(values);
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError);
    return e as ConfigError;
  }
  throw new Error('loadNotifyConfig did not throw');
}

// The options of the 1 createTransport call of createAdapters.
function transportOptions(config: NotifyConfig): Record<string, unknown> {
  vi.mocked(createTransport).mockClear();
  const adapters = createAdapters(config);
  adapters.close();
  expect(vi.mocked(createTransport)).toHaveBeenCalledTimes(1);
  return vi.mocked(createTransport).mock.calls[0]?.[0] as Record<string, unknown>;
}

afterEach(() => {
  vi.mocked(createTransport).mockClear();
});

describe('TC-R1-05-71 TLS for the email connection', () => {
  it('TC-R1-05-71 (a) (b) production requires TLS for smtp and smtps', () => {
    for (const url of ['smtp://mail.example.test:587', 'smtps://mail.example.test:465']) {
      const config = loadNotifyConfig(smtpEnv('production', url));
      expect(config.smtpRequireTls, url).toBe(true);
      expect(config.smtpUrl, url).toBe(url);
    }
  });

  it.each(['development', 'test'])(
    'TC-R1-05-71 (c) NODE_ENV=%s does not require TLS',
    (nodeEnv) => {
      expect(loadNotifyConfig(smtpEnv(nodeEnv, 'smtp://127.0.0.1:1025')).smtpRequireTls).toBe(
        false,
      );
    },
  );

  it.each([
    'smtp://mail.example.test:587?ignoreTLS=true',
    'smtp://mail.example.test:587?requireTLS=false',
    'smtp://mail.example.test:587?tls.rejectUnauthorized=false',
    'smtp://mail.example.test:587/?ignoreTLS=true',
    'smtp://mail.example.test:587?',
    'smtp://mail.example.test:587#ignoreTLS',
  ])('TC-R1-05-71 (d) SMTP_URL=%s is refused in each NODE_ENV and never shown', (url) => {
    for (const nodeEnv of ['production', 'development', 'test']) {
      const error = configError(smtpEnv(nodeEnv, url));
      expect(error.variables, nodeEnv).toEqual(['SMTP_URL']);
      for (const text of [error.message, String(error), JSON.stringify(error), error.stack ?? '']) {
        expect(text).not.toContain(url);
        expect(text).not.toContain('mail.example.test');
      }
    }
  });

  it('TC-R1-05-71 (e) the transport options of the adapter', () => {
    const production = transportOptions(
      loadNotifyConfig(smtpEnv('production', 'smtp://mail.example.test:587')),
    );
    expect(production).toMatchObject({
      url: 'smtp://mail.example.test:587',
      requireTLS: true,
      ignoreTLS: false,
      tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
    });

    const test = transportOptions(loadNotifyConfig(smtpEnv('test', 'smtp://127.0.0.1:1025')));
    expect(test).toMatchObject({ url: 'smtp://127.0.0.1:1025', requireTLS: false });
  });
});
