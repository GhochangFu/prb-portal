import { notifyTestEnv } from '@prb/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  NOTIFICATION_JOB,
  NOTIFICATION_QUEUE,
  NotifyError,
  createNotifier,
  decryptJobPayload,
  loadOtpConfig,
} from '../src/index.js';
import type { EncryptedJobData, EnqueueInput, NotificationJobOptions } from '../src/index.js';

const T0 = Date.parse('2026-12-07T10:00:00.000Z');
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

type Add = (
  name: string,
  data: EncryptedJobData,
  options: NotificationJobOptions,
) => Promise<unknown>;

// A notifier with a spy as the queue: attempts 4, backoff 2000 ms, the clock at T0.
function setup() {
  const J1 = loadOtpConfig({ NODE_ENV: 'test', ...notifyTestEnv() }).notifyJobKey;
  const add = vi.fn<Add>().mockResolvedValue({});
  const notifier = createNotifier({
    queue: { add },
    jobKey: J1,
    attempts: 4,
    backoffMs: 2000,
    now: () => new Date(T0),
  });
  return { J1, add, notifier };
}

function smsInput(change: Partial<EnqueueInput> = {}): EnqueueInput {
  return {
    templateCode: 'otp_registration_sms',
    channel: 'sms',
    recipient: '+91 98765 00001',
    variables: { code: '482913' },
    purpose: 'registration',
    ...change,
  };
}

// The error of a call that must reject.
async function rejected(call: () => Promise<unknown>): Promise<unknown> {
  try {
    await call();
  } catch (e) {
    return e;
  }
  throw new Error('the call did not reject');
}

async function expectNotifyError(call: () => Promise<unknown>, code: string): Promise<void> {
  const error = await rejected(call);
  expect(error).toBeInstanceOf(NotifyError);
  expect((error as NotifyError).code).toBe(code);
}

describe('notifier', () => {
  it('TC-R1-05-45 (notifier) enqueue adds 1 encrypted job with the options', async () => {
    expect(NOTIFICATION_QUEUE).toBe('notification');
    expect(NOTIFICATION_JOB).toBe('send');
    const { J1, add, notifier } = setup();
    const result = await notifier.enqueue(smsInput({ expiresAt: new Date(T0 + 300_000) }));

    expect(add).toHaveBeenCalledTimes(1);
    const [name, data, options] = add.mock.calls[0] ?? [];
    expect(name).toBe('send');
    expect(result.jobId).toMatch(UUID_V4);
    expect(options).toEqual({
      jobId: result.jobId,
      attempts: 4,
      backoff: { type: 'exponential', delay: 2000 },
      priority: 1,
      removeOnComplete: { count: 1000 },
      removeOnFail: { count: 5000 },
    });
    expect(Object.keys(data ?? {})).toEqual(['v', 'enc']);
    expect(JSON.stringify(data)).not.toContain('482913');
    expect(decryptJobPayload(J1, result.jobId, data)).toEqual({
      templateCode: 'otp_registration_sms',
      channel: 'sms',
      recipient: '9876500001',
      variables: { code: '482913' },
      purpose: 'registration',
      expiresAt: '2026-12-07T10:05:00.000Z',
      queuedAt: '2026-12-07T10:00:00.000Z',
    });

    // Without expiresAt: priority 10 and expiresAt null.
    const other = await notifier.enqueue(smsInput());
    expect(add).toHaveBeenCalledTimes(2);
    const [, otherData, otherOptions] = add.mock.calls[1] ?? [];
    expect(otherOptions?.priority).toBe(10);
    expect(otherOptions?.jobId).toBe(other.jobId);
    expect(other.jobId).toMatch(UUID_V4);
    expect(other.jobId).not.toBe(result.jobId);
    expect(decryptJobPayload(J1, other.jobId, otherData).expiresAt).toBeNull();
  });

  it('TC-R1-05-41 an unknown template is refused', async () => {
    const { add, notifier } = setup();
    // (a) a code that is not in the registry; (b) an empty code.
    await expectNotifyError(
      () => notifier.enqueue(smsInput({ templateCode: 'otp_login_sms' })),
      'unknown_template',
    );
    await expectNotifyError(
      () => notifier.enqueue(smsInput({ templateCode: '' })),
      'unknown_template',
    );
    // (c) an SMS template on the email channel; (d) an email template on the SMS channel.
    await expectNotifyError(
      () => notifier.enqueue(smsInput({ channel: 'email', recipient: 'known@example.test' })),
      'template_channel_mismatch',
    );
    await expectNotifyError(
      () => notifier.enqueue(smsInput({ templateCode: 'otp_registration_email' })),
      'template_channel_mismatch',
    );
    expect(add).not.toHaveBeenCalled();
  });

  it('TC-R1-05-42 the variables must meet the template', async () => {
    const { add, notifier } = setup();
    const withVariables = (variables: Record<string, string>) =>
      notifier.enqueue(smsInput({ variables }));

    await expectNotifyError(() => withVariables({}), 'missing_template_variable');
    await expectNotifyError(
      () => withVariables({ code: '482913', extra: 'x' }),
      'unknown_template_variable',
    );
    const invalid: unknown[] = ['', 'a'.repeat(31), '4829\n13', '{#var#}', 482913];
    for (const code of invalid) {
      await expectNotifyError(
        () => withVariables({ code } as unknown as Record<string, string>),
        'invalid_template_variable',
      );
    }
    expect(add).not.toHaveBeenCalled();

    await withVariables({ code: 'a'.repeat(30) });
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('TC-R1-05-42 (purpose) enqueue needs a valid purpose', async () => {
    const { add, notifier } = setup();
    for (const purpose of [undefined, '', 'Registration', '1x', 'a'.repeat(41)]) {
      await expectNotifyError(
        () => notifier.enqueue(smsInput({ purpose: purpose as unknown as string })),
        'invalid_purpose',
      );
    }
    // The recipient and the channel are also checked before the queue.
    await expectNotifyError(
      () => notifier.enqueue(smsInput({ recipient: '12345' })),
      'invalid_recipient',
    );
    await expectNotifyError(
      () => notifier.enqueue(smsInput({ channel: 'fax' as unknown as 'sms' })),
      'invalid_channel',
    );
    expect(add).not.toHaveBeenCalled();
    await notifier.enqueue(smsInput({ purpose: `a${'_'.repeat(39)}` }));
    expect(add).toHaveBeenCalledTimes(1);
  });
});

describe('R1-17 the job ID of the caller', () => {
  it('TC-R1-17-49 (notifier) enqueue uses a job ID of the caller', async () => {
    const { J1, add, notifier } = setup();
    const jobId = '0b6f6a1e-0000-4000-8000-000000000001';
    const result = await notifier.enqueue(
      smsInput({
        templateCode: 'application_complete_sms_en',
        variables: { applicationNo: 'WC24000001' },
        purpose: 'application_confirmation',
        jobId,
      }),
    );
    expect(result).toEqual({ jobId });
    expect(add).toHaveBeenCalledTimes(1);
    const [, data, options] = add.mock.calls[0] ?? [];
    expect(options?.jobId).toBe(jobId);
    expect(options?.priority).toBe(10);
    if (data === undefined) throw new Error('no job data');
    expect(decryptJobPayload(J1, jobId, data)).toMatchObject({
      templateCode: 'application_complete_sms_en',
      variables: { applicationNo: 'WC24000001' },
      purpose: 'application_confirmation',
    });
  });

  it('TC-R1-17-49 (notifier) a job ID that is not a lower-case UUID is refused', async () => {
    const { add, notifier } = setup();
    for (const jobId of ['x', '', '0B6F6A1E-0000-4000-8000-000000000001']) {
      await expectNotifyError(() => notifier.enqueue(smsInput({ jobId })), 'invalid_job_id');
    }
    expect(add).not.toHaveBeenCalled();
  });
});
