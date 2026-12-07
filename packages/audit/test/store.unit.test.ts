// The requests of the S3 store, without a store: S3Client.send is replaced by a spy that keeps
// each command that the store sends.
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createS3AuditStore } from '../src/index.js';

afterEach(() => {
  vi.restoreAllMocks();
});

// The commands that the store sends; each send gives an empty output.
function capture(): () => unknown[] {
  const send = vi.spyOn(S3Client.prototype, 'send').mockResolvedValue({} as never);
  return () => send.mock.calls.map((call) => call[0]);
}

describe('createS3AuditStore put', () => {
  it('TC-R1-03-67 (SSE) each PutObjectCommand asks for SSE-S3 (AES256), with the Object Lock', async () => {
    const sent = capture();
    const store = createS3AuditStore({
      bucket: 'prb-audit-test',
      endpoint: 'http://127.0.0.1:9',
      region: 'ap-south-1',
      accessKeyId: undefined,
      secretAccessKey: undefined,
    });
    const retainUntil = new Date('2036-12-03T18:30:00.000Z');

    await store.put('audit/d/audit_event/2026/12/06.ndjson', Buffer.from('x\n'), retainUntil);
    await store.put('audit/d/audit_event/2026/12/06.manifest.json', Buffer.from('{}'), retainUntil);

    const commands = sent();
    expect(commands).toHaveLength(2);
    for (const command of commands) {
      expect(command).toBeInstanceOf(PutObjectCommand);
      expect((command as PutObjectCommand).input).toMatchObject({
        Bucket: 'prb-audit-test',
        ServerSideEncryption: 'AES256',
        ObjectLockMode: 'COMPLIANCE',
        ObjectLockRetainUntilDate: retainUntil,
      });
    }
  });
});
