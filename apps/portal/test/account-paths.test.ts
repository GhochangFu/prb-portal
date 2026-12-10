// The paths of the account screens (lib/account-paths.ts, lib/no-store-paths.ts) and the portal
// setting OTP_MAX_TRIES (lib/portal-env.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isFlowPath, logInHrefFor, parseNotice } from '../lib/account-paths.js';
import { isAccountPath } from '../lib/no-store-paths.js';
import { otpMaxTries } from '../lib/portal-env.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the paths of the account screens', () => {
  it('TC-R1-44-81 (shell) isFlowPath is true only for the sign-up, log-in and reset pages', () => {
    for (const path of [
      '/sign-up',
      '/bn/sign-up',
      '/log-in?returnTo=%2Fprofile',
      '/bn/log-in',
      '/reset-password',
      '/bn/reset-password',
    ]) {
      expect(isFlowPath(path), path).toBe(true);
    }
    for (const path of [
      '/',
      '/bn',
      '/sign-up/done',
      '/log-out',
      '/account/change-mobile',
      '/profile',
      '/log-in-x',
    ]) {
      expect(isFlowPath(path), path).toBe(false);
    }
  });

  it('TC-R1-44-47 (paths) logInHrefFor makes the log-in URL', () => {
    expect(
      logInHrefFor('en', { returnTo: '/account/change-mobile', notice: 'session-ended' }),
    ).toBe('/log-in?returnTo=%2Faccount%2Fchange-mobile&notice=session-ended');
    expect(logInHrefFor('bn', { notice: 'logged-out' })).toBe('/bn/log-in?notice=logged-out');
    expect(logInHrefFor('en')).toBe('/log-in');
    expect(parseNotice('logged-out')).toBe('logged-out');
    expect(parseNotice('session-ended')).toBe('session-ended');
    expect(parseNotice('x')).toBeUndefined();
    expect(parseNotice(['logged-out'])).toBeUndefined();
    expect(parseNotice(undefined)).toBeUndefined();
  });

  it('TC-R1-44-77 (paths) isAccountPath names the 7 account pages in each language', () => {
    const pages = [
      '/sign-up',
      '/sign-up/done',
      '/log-in',
      '/log-out',
      '/reset-password',
      '/account/change-mobile',
      '/account/change-email',
    ];
    for (const path of [...pages, ...pages.map((p) => `/bn${p}`)]) {
      expect(isAccountPath(path), path).toBe(true);
    }
    for (const path of ['/', '/bn', '/profile', '/account', '/log-in/x', '/bn/bn/log-in']) {
      expect(isAccountPath(path), path).toBe(false);
    }
  });

  it('R1-44 setting: otpMaxTries reads OTP_MAX_TRIES', () => {
    vi.stubEnv('OTP_MAX_TRIES', undefined);
    expect(otpMaxTries()).toBe(5);
    vi.stubEnv('OTP_MAX_TRIES', '3');
    expect(otpMaxTries()).toBe(3);
    for (const value of ['0', 'abc', '5.5', '11', '']) {
      vi.stubEnv('OTP_MAX_TRIES', value);
      expect(() => otpMaxTries(), value).toThrow('OTP_MAX_TRIES must be a whole number');
    }
  });
});
