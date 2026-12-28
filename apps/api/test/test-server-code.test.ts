// The warn line of the fixed code of the test server in the candidate group (R1-139). It never
// shows the code.
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { LogCapture, testConfig } from './helpers.js';

const CODE = '246813';
const URLS = {
  postgresUrl: 'postgres://prb_app@127.0.0.1:1/prb_central',
  redisUrl: 'redis://127.0.0.1:1',
};

async function startLog(testServerCode?: string): Promise<LogCapture> {
  const logStream = new LogCapture();
  const config = testConfig('candidate', URLS);
  if (config.candidate === null) throw new Error('no candidate settings');
  const otp = {
    ...config.candidate.otp,
    ...(testServerCode === undefined ? {} : { testServerCode }),
  };
  const candidate = { ...config.candidate, otp };
  const app = await createApp({ ...config, candidate }, { logStream, signals: false });
  await app.close();
  return logStream;
}

describe('the start of the candidate group', () => {
  it('TC-R1-139-12 the fixed code gives 1 warn line without the code; no setting gives no line', async () => {
    const on = await startLog(CODE);
    const lines = on.lines.filter((line) => line.includes('test_server_code_enabled'));
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({ event: 'test_server_code_enabled' });
    expect(on.text).not.toContain(CODE);
    expect((await startLog()).text).not.toContain('test_server_code_enabled');
  });
});
