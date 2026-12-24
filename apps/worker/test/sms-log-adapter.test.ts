// The SMS log adapter of the script dev:sms-log (local development only): it appends 1 line for
// each SMS to a file, so a developer can read the OTP of a mobile number. It sends nothing.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SmsMessage } from '@prb/notify';
import { afterEach, describe, expect, it } from 'vitest';
import { createSmsLogAdapter } from '../src/sms-log-adapter.js';

const dirs: string[] = [];

async function newDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'prb-sms-log-'));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function message(to: string, text: string): SmsMessage {
  return {
    to,
    text,
    dltTemplateId: '1007000000000000001',
    header: 'WBPRBD',
    entityId: '1001000000000000001',
    unicode: false,
    registered: false,
  };
}

const T1 = new Date('2026-12-11T08:31:27.606Z');

describe('createSmsLogAdapter', () => {
  it('has the provider fake', async () => {
    const adapter = createSmsLogAdapter(join(await newDir(), 'sms.log'));
    expect(adapter.provider).toBe('fake');
  });

  it('appends 1 line for each SMS: the time, the number and the text', async () => {
    const file = join(await newDir(), 'sms.log');
    const adapter = createSmsLogAdapter(file, () => T1);
    await adapter.send(message('+919876543210', '123456 is your OTP.'));
    await adapter.send(message('+919876543211', '654321 is your OTP.'));
    expect(await readFile(file, 'utf8')).toBe(
      '2026-12-11T08:31:27.606Z  to +919876543210  123456 is your OTP.\n' +
        '2026-12-11T08:31:27.606Z  to +919876543211  654321 is your OTP.\n',
    );
  });

  it('makes the folder of the file when it does not exist', async () => {
    const file = join(await newDir(), 'a', 'b', 'sms.log');
    await createSmsLogAdapter(file, () => T1).send(message('+919876543210', 'x'));
    expect(await readFile(file, 'utf8')).toContain('to +919876543210  x');
  });

  it('gives the message IDs sms-log-1, sms-log-2, ...', async () => {
    const adapter = createSmsLogAdapter(join(await newDir(), 'sms.log'));
    expect((await adapter.send(message('+919876543210', 'a'))).providerMessageId).toBe('sms-log-1');
    expect((await adapter.send(message('+919876543210', 'b'))).providerMessageId).toBe('sms-log-2');
  });

  it('writes a text with a new line on 1 line', async () => {
    const file = join(await newDir(), 'sms.log');
    await createSmsLogAdapter(file, () => T1).send(message('+919876543210', 'line 1\nline 2'));
    expect(await readFile(file, 'utf8')).toBe(
      '2026-12-11T08:31:27.606Z  to +919876543210  line 1 line 2\n',
    );
  });
});
