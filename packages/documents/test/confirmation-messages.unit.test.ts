// The confirmation messages of an application (R1-17 Task 8): the 2 enqueue inputs and the job ID
// of a message. No database, no queue.
import { TEMPLATES, checkTemplateUse } from '@prb/notify';
import { describe, expect, it } from 'vitest';
import {
  CONFIRMATION_PURPOSE,
  confirmationJobId,
  confirmationMessagesOf,
  type ConfirmationMessage,
} from '../src/jobs/confirmation-job.js';
import { A1, A10, A11, type SeedPerson } from '../src/test-support/seed.js';

// The pattern JOB_ID of packages/notify/src/processor.ts.
const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DRIVE_NAME = 'Recruitment of Constables in West Bengal Police, 2024';

function messagesOf(person: SeedPerson, driveName = DRIVE_NAME): ConfirmationMessage[] {
  return confirmationMessagesOf({
    driveCode: 'drive_a',
    applicationId: '7',
    applicationNo: person.applicationNo,
    driveName,
    language: person.language,
    mobile: person.mobile,
    email: person.email,
  });
}

function checkInputs(messages: readonly ConfirmationMessage[]): void {
  for (const message of messages) {
    const input = message.input;
    if (input === undefined) continue;
    expect(input.purpose).toBe(CONFIRMATION_PURPOSE);
    expect(input.jobId).toMatch(JOB_ID);
    for (const value of Object.values(input.variables)) {
      expect(value).not.toContain('http');
      expect(value).not.toContain('/');
    }
    expect(() => {
      checkTemplateUse(TEMPLATES, input.templateCode, input.channel, input.variables);
    }).not.toThrow();
  }
}

describe('confirmationMessagesOf', () => {
  it('TC-R1-17-51 the 2 enqueue inputs of an application', () => {
    const a1 = messagesOf(A1);
    expect(a1).toEqual([
      {
        channel: 'sms',
        state: 'queued',
        templateCode: 'application_complete_sms_en',
        input: {
          templateCode: 'application_complete_sms_en',
          channel: 'sms',
          recipient: '9876610001',
          variables: { applicationNo: 'WC24000001' },
          purpose: 'application_confirmation',
          jobId: confirmationJobId('drive_a', '7', 'sms'),
        },
      },
      {
        channel: 'email',
        state: 'queued',
        templateCode: 'application_complete_email_en',
        input: {
          templateCode: 'application_complete_email_en',
          channel: 'email',
          recipient: 'ananya@example.test',
          variables: { applicationNo: 'WC24000001', driveName: DRIVE_NAME },
          purpose: 'application_confirmation',
          jobId: confirmationJobId('drive_a', '7', 'email'),
        },
      },
    ]);
    checkInputs(a1);

    const a10 = messagesOf(A10, 'পশ্চিমবঙ্গ পুলিশে কনস্টেবল নিয়োগ, ২০২৪');
    expect(a10.map((message) => message.templateCode)).toEqual([
      'application_complete_sms_bn',
      'application_complete_email_bn',
    ]);
    expect(a10.map((message) => message.input?.templateCode)).toEqual([
      'application_complete_sms_bn',
      'application_complete_email_bn',
    ]);
    checkInputs(a10);

    const a11 = messagesOf(A11);
    expect(a11).toHaveLength(2);
    expect(a11[0]).toMatchObject({ channel: 'sms', state: 'queued' });
    expect(a11[0]?.input?.recipient).toBe('9876610011');
    expect(a11[1]).toEqual({
      channel: 'email',
      state: 'skipped',
      templateCode: 'application_complete_email_en',
    });
    checkInputs(a11);

    const long = messagesOf(A1, 'ক'.repeat(250));
    const driveName = long[1]?.input?.variables.driveName ?? '';
    expect(Array.from(driveName)).toHaveLength(200);
    expect(driveName).toBe('ক'.repeat(200));
    checkInputs(long);
  });

  it('TC-R1-17-44 the job ID of a message comes from the drive, the application and the channel', () => {
    const id = confirmationJobId('drive_a', '7', 'sms');
    expect(confirmationJobId('drive_a', '7', 'sms')).toBe(id);
    expect(id).toMatch(JOB_ID);
    const others = [
      confirmationJobId('drive_a', '7', 'email'),
      confirmationJobId('drive_a', '8', 'sms'),
      confirmationJobId('drive_b', '7', 'sms'),
    ];
    for (const other of others) {
      expect(other).toMatch(JOB_ID);
      expect(other).not.toBe(id);
    }
    expect(new Set(others).size).toBe(3);
  });
});
