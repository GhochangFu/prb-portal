// The logs of the servers of the profile tests: the portal, the API and the OTP service.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PORTAL_LOG } from '../portal-server';
import { readState } from './state';

/** The text of each log: the portal, the API, the OTP service. */
export async function readLogs(): Promise<string[]> {
  const dir = readState()?.dir;
  if (dir === undefined) throw new Error('the setup project of the profile tests did not run');
  const files = [PORTAL_LOG, join(dir, 'api.log'), join(dir, 'otp.log')];
  return Promise.all(files.map((file) => readFile(file, 'utf8')));
}
