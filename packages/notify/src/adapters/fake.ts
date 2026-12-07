// The fake SMS adapter and the memory email adapter, for development and tests. They keep the
// messages in memory and send nothing. The settings refuse them when NODE_ENV is not development
// or test.
import type { EmailAdapter, EmailMessage, SendResult, SmsAdapter, SmsMessage } from './types.js';

// The adapter keeps at most this count of sent messages and of call times (the last ones).
const KEPT_MAX = 10_000;

export interface FakeControls<M> {
  // The successful calls. At most the last 10,000.
  readonly sent: M[];
  // All calls, also the calls that threw.
  readonly calls: number;
  // Date.now() of each call. At most the last 10,000.
  readonly callTimes: number[];
  // The next count calls throw the error of the function. Infinity: each call.
  failNext(count: number, error: () => Error): void;
}

function createMemoryAdapter<M extends object>(
  provider: string,
  idPrefix: string,
): { readonly provider: string; send(message: M): Promise<SendResult> } & FakeControls<M> {
  const sent: M[] = [];
  const callTimes: number[] = [];
  let calls = 0;
  let successes = 0;
  let failures = 0;
  let failure: (() => Error) | null = null;

  return {
    provider,
    sent,
    callTimes,
    get calls() {
      return calls;
    },
    failNext(count: number, error: () => Error): void {
      failures = count;
      failure = error;
    },
    send(message: M): Promise<SendResult> {
      calls += 1;
      callTimes.push(Date.now());
      if (callTimes.length > KEPT_MAX) callTimes.splice(0, callTimes.length - KEPT_MAX);
      if (failures > 0 && failure !== null) {
        failures -= 1;
        return Promise.reject(failure());
      }
      successes += 1;
      sent.push({ ...message });
      if (sent.length > KEPT_MAX) sent.splice(0, sent.length - KEPT_MAX);
      return Promise.resolve({ providerMessageId: `${idPrefix}-${String(successes)}` });
    },
  };
}

// The fake SMS adapter. Provider 'fake'. The message IDs are fake-sms-1, fake-sms-2, ...
export function createFakeSmsAdapter(): SmsAdapter & FakeControls<SmsMessage> {
  return createMemoryAdapter<SmsMessage>('fake', 'fake-sms');
}

// The memory email adapter. Provider 'memory'. The message IDs are memory-email-1, ...
export function createMemoryEmailAdapter(): EmailAdapter & FakeControls<EmailMessage> {
  return createMemoryAdapter<EmailMessage>('memory', 'memory-email');
}
