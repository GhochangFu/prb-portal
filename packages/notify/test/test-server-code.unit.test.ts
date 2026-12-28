// The fixed code of the test server (R1-139, owner decision of 2026-12-28): only on a host with the
// word `test` or `demo` in its name, never for the staff password reset, never without the setting.
import { ConfigError } from '@prb/config';
import { notifyTestEnv } from '@prb/testing';
import { describe, expect, it } from 'vitest';
import { PURPOSES, loadOtpConfig, otpCodeFor } from '../src/index.js';

const CODE = '246813';

function env(origin: string | undefined, code = CODE, nodeEnv = 'production'): NodeJS.ProcessEnv {
  return {
    NODE_ENV: nodeEnv,
    ...notifyTestEnv(),
    TEST_SERVER_OTP_CODE: code,
    ...(origin === undefined ? {} : { PORTAL_ORIGIN: origin }),
  };
}

function refused(values: NodeJS.ProcessEnv): ConfigError {
  try {
    loadOtpConfig(values);
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError);
    return e as ConfigError;
  }
  throw new Error('the settings were accepted');
}

describe('TEST_SERVER_OTP_CODE', () => {
  it.each([
    'https://test.prb.example',
    'https://prb-test.example.in',
    'https://demo-prb.example.in',
    'https://portal.test.example.in',
  ])('TC-R1-139-01 a test host accepts the code: %s', (origin) => {
    expect(loadOtpConfig(env(origin)).testServerCode).toBe(CODE);
  });

  it.each([
    'https://prb.example.in',
    'https://www.example.in',
    'https://latest.example.in',
    'https://contest-prb.example.in',
    'https://prb.example.in:8443',
    'https://prb.example.test',
    'not a url',
    undefined,
  ])('TC-R1-139-02 another host stops the start and shows no code: %s', (origin) => {
    const error = refused(env(origin));
    expect(error.variables).toEqual(['TEST_SERVER_OTP_CODE']);
    expect(`${error.message} ${JSON.stringify(error)}`).not.toContain(CODE);
  });

  it('TC-R1-139-03 no NODE_ENV is as strict as production; development and test also accept a local portal, but no other host', () => {
    const values = env('https://prb.example.in');
    delete values.NODE_ENV;
    expect(refused(values).variables).toEqual(['TEST_SERVER_OTP_CODE']);
    for (const nodeEnv of ['development', 'test']) {
      for (const origin of [undefined, 'http://localhost:3101', 'http://127.0.0.1:3101']) {
        expect(loadOtpConfig(env(origin, CODE, nodeEnv)).testServerCode).toBe(CODE);
      }
      expect(refused(env('https://prb.example.in', CODE, nodeEnv)).variables).toEqual([
        'TEST_SERVER_OTP_CODE',
      ]);
    }
    expect(refused(env('http://localhost:3101')).variables).toEqual(['TEST_SERVER_OTP_CODE']);
  });

  it.each(['', '12345', '1234567', '12345a', ' 246813', '२४६८१३'])(
    'TC-R1-139-04 a value that is not 6 ASCII digits is refused: "%s"',
    (bad) => {
      expect(refused(env('https://test.prb.example', bad)).variables).toEqual([
        'TEST_SERVER_OTP_CODE',
      ]);
    },
  );

  it('TC-R1-139-05 without the setting there is no fixed code and each code is random', () => {
    const config = loadOtpConfig({
      NODE_ENV: 'production',
      ...notifyTestEnv(),
      PORTAL_ORIGIN: 'https://test.prb.example',
    });
    expect(Object.keys(config)).not.toContain('testServerCode');
    const codes = new Set(Array.from({ length: 50 }, () => otpCodeFor(config, 'registration')));
    expect(codes.size).toBeGreaterThan(40);
  });

  it('TC-R1-139-06 the candidate purposes get the code; the staff password reset stays random', () => {
    const config = { testServerCode: CODE };
    for (const purpose of PURPOSES.filter((p) => p !== 'staff_password_reset')) {
      expect(otpCodeFor(config, purpose)).toBe(CODE);
    }
    const codes = new Set(
      Array.from({ length: 50 }, () => otpCodeFor(config, 'staff_password_reset')),
    );
    expect(codes.size).toBeGreaterThan(40);
  });
});
