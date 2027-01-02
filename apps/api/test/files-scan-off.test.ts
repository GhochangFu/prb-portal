// The warn line of an admin group in production with no virus scan (R1-173).
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { LogCapture, testConfig } from './helpers.js';

const URLS = {
  postgresUrl: 'postgres://prb_admin@127.0.0.1:1/prb_central',
  redisUrl: 'redis://127.0.0.1:1',
};

async function startLog(
  nodeEnv: 'test' | 'production',
  filesScan: 'off' | 'required',
): Promise<string[]> {
  const logStream = new LogCapture();
  const config = testConfig('admin', URLS);
  if (config.helpdesk === undefined) throw new Error('no helpdesk settings');
  const helpdesk = { ...config.helpdesk, filesScan };
  const app = await createApp({ ...config, nodeEnv, helpdesk }, { logStream, signals: false });
  await app.close();
  return logStream.lines.filter((line) => line.includes('files_scan_off'));
}

describe('the start of the admin group', () => {
  it('TC-R1-173-18 off in production gives 1 warn line; required and the other environments give none', async () => {
    const lines = await startLog('production', 'off');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({ event: 'files_scan_off', level: 40 });
    expect(await startLog('production', 'required')).toEqual([]);
    expect(await startLog('test', 'off')).toEqual([]);
  });
});
