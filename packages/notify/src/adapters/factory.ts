// The send adapters of the settings (design 18): 1 adapter for each channel.
import { ConfigError } from '@prb/config';
import type { NotifyConfig } from '../config.js';
import { createFakeSmsAdapter, createMemoryEmailAdapter } from './fake.js';
import { createSmsRelayAdapter } from './sms-relay.js';
import { createSmtpEmailAdapter } from './smtp.js';
import type { EmailAdapter, SmsAdapter } from './types.js';
import { createZeptomailEmailAdapter } from './zeptomail.js';

// The SMS adapter does not depend on the email adapter.
function smsAdapterOf(config: NotifyConfig): SmsAdapter {
  if (config.smsAdapter !== 'relay') return createFakeSmsAdapter();
  // loadNotifyConfig refuses relay without the address. A settings object made in another way too.
  if (config.smsRelayUrl === undefined) throw new ConfigError(['SMS_RELAY_URL']);
  return createSmsRelayAdapter({ baseUrl: config.smsRelayUrl });
}

export function createAdapters(config: NotifyConfig): {
  sms: SmsAdapter;
  email: EmailAdapter;
  close(): void;
} {
  const sms = smsAdapterOf(config);
  if (config.emailAdapter === 'memory') {
    return { sms, email: createMemoryEmailAdapter(), close: () => undefined };
  }
  // loadNotifyConfig refuses zeptomail without the key or the address. A settings object made in
  // another way too.
  if (config.emailAdapter === 'zeptomail') {
    const { zeptomailApiKey: apiKey, zeptomailApiUrl: baseUrl } = config;
    if (apiKey === undefined) throw new ConfigError(['ZEPTOMAIL_API_KEY']);
    if (baseUrl === undefined) throw new ConfigError(['ZEPTOMAIL_API_URL']);
    const email = createZeptomailEmailAdapter({ baseUrl, apiKey });
    return { sms, email, close: () => undefined };
  }
  // loadNotifyConfig refuses smtp without SMTP_URL. A settings object made in another way too.
  if (config.smtpUrl === undefined) throw new ConfigError(['SMTP_URL']);
  const email = createSmtpEmailAdapter({ url: config.smtpUrl, requireTls: config.smtpRequireTls });
  return {
    sms,
    email,
    close: () => {
      email.close();
    },
  };
}
