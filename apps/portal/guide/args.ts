// The arguments of the guide script (R1-144). The script signs up an invented candidate, so it
// works only on this computer or on a test server: https, with the word `test` or `demo` between
// dots or hyphens in the host (the rule of the fixed code, R1-139). The one-time code comes only
// from the environment, and no message repeats a value.
import { parseArgs } from 'node:util';
import { isGuideDriveCode } from '../lib/guide-format.ts';

export interface MakeOptions {
  mode: 'make';
  baseUrl: string;
  driveFile: string;
  /** The folder of all guides: the script writes `<out>/<drive code>`. */
  out: string;
  code: string;
  mobile: string | undefined;
}

export interface CheckOptions {
  mode: 'check';
  baseUrl: string;
  out: string;
  drive: string;
}

export type ReadArgs =
  { ok: true; options: MakeOptions | CheckOptions } | { ok: false; message: string };

export const USAGE = `Make a guide:
  GUIDE_OTP_CODE=<6 digits> node guide/cli.ts --base-url <address> --drive-file <file> --out <folder> [--mobile <10 digits>]
Look if a guide is old:
  node guide/cli.ts --check --base-url <address> --drive <drive code> --out <folder>`;

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const TEST_WORD = /(?:^|[.-])(?:test|demo)(?:$|[.-])/;

/** The origin of an address that the script may use, or `undefined`. */
export function testOriginOf(value: string): string | undefined {
  if (!URL.canParse(value)) return undefined;
  const url = new URL(value);
  const bare =
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === '' &&
    url.username === '' &&
    url.password === '';
  if (!bare) return undefined;
  if (LOCAL_HOSTS.includes(url.hostname)) {
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined;
  }
  return url.protocol === 'https:' && TEST_WORD.test(url.hostname) ? url.origin : undefined;
}

function refuse(message: string): ReadArgs {
  return { ok: false, message };
}

const OPTIONS = {
  'base-url': { type: 'string' },
  'drive-file': { type: 'string' },
  drive: { type: 'string' },
  out: { type: 'string' },
  mobile: { type: 'string' },
  check: { type: 'boolean', default: false },
} as const;

export function readArgs(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): ReadArgs {
  let values;
  try {
    ({ values } = parseArgs({ args: [...argv], options: OPTIONS, strict: true }));
  } catch {
    // The message of parseArgs has the argument: it can be a code that was typed there.
    return refuse('There is an unknown argument.');
  }
  const { out, mobile, drive } = values;
  const baseUrl = testOriginOf(values['base-url'] ?? '');
  if (baseUrl === undefined) {
    return refuse(
      '--base-url must be an address of this computer, or https with the word test or demo in the host name.',
    );
  }
  if (out === undefined || out === '') return refuse('--out is missing.');
  if (values.check) {
    return drive !== undefined && isGuideDriveCode(drive)
      ? { ok: true, options: { mode: 'check', baseUrl, out, drive } }
      : refuse('--drive must be a drive code.');
  }
  const driveFile = values['drive-file'];
  if (driveFile === undefined || driveFile === '') return refuse('--drive-file is missing.');
  if (mobile !== undefined && !/^[6-9][0-9]{9}$/.test(mobile)) {
    return refuse('--mobile must be a mobile number with 10 digits.');
  }
  const code = env.GUIDE_OTP_CODE;
  if (code === undefined || !/^[0-9]{6}$/.test(code)) {
    return refuse('GUIDE_OTP_CODE must be in the environment, with 6 digits.');
  }
  return { ok: true, options: { mode: 'make', baseUrl, driveFile, out, code, mobile } };
}
