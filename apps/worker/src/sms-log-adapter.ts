// The SMS log adapter of the script dev:sms-log (local development only). Like the fake adapter of
// @prb/notify it sends nothing, but it appends 1 line for each SMS to a file: the time, the number
// and the text. Thus a developer can read the OTP of a mobile number. The file holds OTP codes:
// dev-sms-log.ts uses this adapter only with NODE_ENV=development.
import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { SendResult, SmsAdapter, SmsMessage } from '@prb/notify';

export function createSmsLogAdapter(file: string, now: () => Date = () => new Date()): SmsAdapter {
  let count = 0;
  return {
    provider: 'fake',
    async send(message: SmsMessage): Promise<SendResult> {
      count += 1;
      const id = `sms-log-${String(count)}`;
      // 1 line for each SMS, also for a text with a new line.
      const text = message.text.replace(/\r?\n/g, ' ');
      await mkdir(dirname(file), { recursive: true });
      await appendFile(file, `${now().toISOString()}  to ${message.to}  ${text}\n`, 'utf8');
      return { providerMessageId: id };
    },
  };
}
