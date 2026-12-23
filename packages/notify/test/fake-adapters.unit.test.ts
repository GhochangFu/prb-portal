// The controls of the fake SMS adapter and of the memory email adapter: the failures of the next
// calls, the count of all calls and the limit of the kept messages.
import { describe, expect, it } from 'vitest';
import {
  PermanentSendError,
  TransientSendError,
  createFakeSmsAdapter,
  createMemoryEmailAdapter,
} from '../src/index.js';
import type { SmsMessage } from '../src/index.js';

function sms(to: string): SmsMessage {
  return {
    to,
    text: 'text',
    dltTemplateId: '1007000000000000011',
    header: 'WBPRBT',
    entityId: '1001000000000000001',
    unicode: false,
    registered: true,
  };
}

const EMAIL = {
  to: 'known@example.test',
  from: 'no-reply@prb.example.test',
  subject: 's',
  text: 't',
};

describe('the fake adapters', () => {
  it('TC-R1-05-49 (support) failNext fails the next calls, then the adapter sends again', async () => {
    const fake = createFakeSmsAdapter();
    expect(fake.provider).toBe('fake');
    fake.failNext(2, () => new PermanentSendError('refused'));

    await expect(fake.send(sms('+919876500001'))).rejects.toThrow(PermanentSendError);
    await expect(fake.send(sms('+919876500001'))).rejects.toThrow(PermanentSendError);
    expect(fake.calls).toBe(2);
    expect(fake.sent).toHaveLength(0);

    expect(await fake.send(sms('+919876500002'))).toStrictEqual({
      providerMessageId: 'fake-sms-1',
    });
    expect(fake.calls).toBe(3);
    expect(fake.callTimes).toHaveLength(3);
    expect(fake.sent.map((message) => message.to)).toEqual(['+919876500002']);
  });

  it('TC-R1-05-48 (support) failNext(Infinity) fails each call; calls counts each call', async () => {
    const email = createMemoryEmailAdapter();
    expect(email.provider).toBe('memory');
    email.failNext(Infinity, () => new TransientSendError('down'));
    for (let i = 0; i < 5; i += 1) {
      await expect(email.send(EMAIL)).rejects.toThrow(TransientSendError);
    }
    expect(email.calls).toBe(5);
    expect(email.sent).toHaveLength(0);

    email.failNext(0, () => new TransientSendError('down'));
    expect(await email.send(EMAIL)).toStrictEqual({ providerMessageId: 'memory-email-1' });
    expect(email.calls).toBe(6);
    expect(email.sent).toStrictEqual([EMAIL]);
    // The adapter keeps a copy: a change of the message of the caller does not change it.
    expect(email.sent[0]).not.toBe(EMAIL);
  });

  it('TC-R1-05-55 (support) a fake adapter keeps only the last 10,000 messages and call times', async () => {
    const fake = createFakeSmsAdapter();
    for (let i = 1; i <= 10_005; i += 1) {
      await fake.send(sms(`+91${String(9876500000 + i)}`));
    }
    expect(fake.calls).toBe(10_005);
    expect(fake.sent).toHaveLength(10_000);
    expect(fake.callTimes).toHaveLength(10_000);
    expect(fake.sent[0]?.to).toBe('+919876500006');
    expect(fake.sent[9_999]?.to).toBe('+919876510005');
    expect(await fake.send(sms('+919876500001'))).toStrictEqual({
      providerMessageId: 'fake-sms-10006',
    });
  });

  it('TC-R1-110-87 the fake adapter sends a message that is not registered', async () => {
    const fake = createFakeSmsAdapter();
    const message: SmsMessage = {
      to: '+919876500001',
      text: 'A change of your contact details for West Bengal Police Recruitment Board was completed. If it was not you, contact the WBPRB helpdesk at once. WBPRB',
      dltTemplateId: '1007000000000000015',
      header: 'WBPRBR',
      entityId: '1001000000000000001',
      unicode: false,
      registered: false,
    };
    expect(await fake.send(message)).toStrictEqual({ providerMessageId: 'fake-sms-1' });
    expect(fake.sent).toStrictEqual([message]);
  });
});
