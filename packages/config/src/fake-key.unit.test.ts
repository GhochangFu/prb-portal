// The shared rule for the example keys of .env.example (R1-35, design §16: no secret in the code).
// Each reader of the repository knows these values, so no service may start with one outside
// development and test. The values come from the file: this test has no copy of them.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as config from './index.js';

type Rule = (env: NodeJS.ProcessEnv, value: string | undefined) => boolean;

// The export is read by its name, so that the type check also passes before the function exists.
function isExampleSecret(env: NodeJS.ProcessEnv, value: string | undefined): boolean {
  const rule = Reflect.get(config, 'isExampleSecret') as Rule | undefined;
  if (rule === undefined) throw new Error('@prb/config has no export isExampleSecret');
  return rule(env, value);
}

const NAMES = [
  'OTP_HMAC_KEY',
  'NOTIFY_JOB_KEY',
  'SESSION_HMAC_KEY',
  'BOT_CHECK_HMAC_KEY',
  'STAFF_SESSION_HMAC_KEY',
  'STAFF_TOTP_KEY',
  'AUDIT_S3_ACCESS_KEY_ID',
  'AUDIT_S3_SECRET_ACCESS_KEY',
  'FILES_S3_ACCESS_KEY_ID',
  'FILES_S3_SECRET_ACCESS_KEY',
];

const EXAMPLE = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');

function exampleValue(name: string): string {
  const line = EXAMPLE.split('\n').find((text) => text.startsWith(`${name}=`));
  const value = line?.slice(name.length + 1).trimEnd() ?? '';
  if (value === '') throw new Error(`.env.example has no ${name}`);
  return value;
}

// NODE_ENV of a server: production, no value, an empty value and other names count as production.
const SERVER_ENVS: NodeJS.ProcessEnv[] = [
  { NODE_ENV: 'production' },
  {},
  { NODE_ENV: '' },
  { NODE_ENV: 'staging' },
  { NODE_ENV: 'Development' },
];

describe('isExampleSecret', () => {
  it.each(NAMES)(
    'TC-R1-35-16 (rule) the example value of %s is an example outside development and test',
    (name) => {
      const value = exampleValue(name);
      for (const env of SERVER_ENVS) {
        expect(isExampleSecret(env, value), JSON.stringify(env)).toBe(true);
      }
      expect(isExampleSecret({ NODE_ENV: 'development' }, value)).toBe(false);
      expect(isExampleSecret({ NODE_ENV: 'test' }, value)).toBe(false);
    },
  );

  it('TC-R1-35-16 (rule) a real key and no value are not an example', () => {
    const hex = randomBytes(32).toString('hex');
    for (const env of SERVER_ENVS) {
      // The text is an example only when it starts with the mark.
      for (const value of [undefined, '', hex, `${hex}fake-`, `${hex}ZmFrZS`]) {
        expect(isExampleSecret(env, value)).toBe(false);
      }
    }
  });
});
