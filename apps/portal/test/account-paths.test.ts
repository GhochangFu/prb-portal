// The paths of the account screens (lib/account-paths.ts) and the portal
// setting OTP_MAX_TRIES (lib/portal-env.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ACCOUNT_ROUTES,
  isAccountPath,
  isFlowPath,
  logInHrefFor,
  parseNotice,
} from '../lib/account-paths.js';
import { safeReturnTo } from '../lib/return-to.js';
import { otpMaxTries } from '../lib/portal-env.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the paths of the account screens', () => {
  it('TC-R1-44-81 (shell) isFlowPath is true only for the sign-up, log-in, reset and contact request pages', () => {
    for (const path of [
      '/sign-up',
      '/bn/sign-up',
      '/log-in?returnTo=%2Fprofile',
      '/bn/log-in',
      '/reset-password',
      '/bn/reset-password',
      '/contact-request',
      '/bn/contact-request',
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

  it('TC-R1-44-77 (paths) isAccountPath names the 8 account pages in each language', () => {
    const pages = [
      '/sign-up',
      '/sign-up/done',
      '/log-in',
      '/log-out',
      '/reset-password',
      '/account/change-mobile',
      '/account/change-email',
      '/contact-request',
    ];
    for (const path of [...pages, ...pages.map((p) => `/bn${p}`)]) {
      expect(isAccountPath(path), path).toBe(true);
    }
    for (const path of ['/', '/bn', '/profile', '/account', '/log-in/x', '/bn/bn/log-in']) {
      expect(isAccountPath(path), path).toBe(false);
    }
  });

  it('TC-R1-44-77 (paths) the no-store list, the flow pages and the return path agree with ACCOUNT_ROUTES', () => {
    const routes = Object.values(ACCOUNT_ROUTES);
    expect(routes).toHaveLength(8);
    for (const route of routes) {
      for (const lang of ['en', 'bn'] as const) {
        const path = lang === 'bn' ? `/bn${route}` : route;
        expect(isAccountPath(path), path).toBe(true);
        // A brand-only page is never a return path (no loop).
        if (isFlowPath(path)) expect(safeReturnTo(path, lang), path).not.toBe(path);
      }
    }
    // The log-in never returns to a page of the account flows, only to a contact change page.
    const flows: readonly string[] = [
      ACCOUNT_ROUTES.signUp,
      ACCOUNT_ROUTES.signUpDone,
      ACCOUNT_ROUTES.logIn,
      ACCOUNT_ROUTES.logOut,
      ACCOUNT_ROUTES.resetPassword,
      ACCOUNT_ROUTES.contactRequest,
    ];
    for (const route of routes) {
      const refused = flows.includes(route);
      expect(safeReturnTo(route, 'en') !== route, route).toBe(refused);
      expect(safeReturnTo(`/bn${route}`, 'bn') !== `/bn${route}`, `/bn${route}`).toBe(refused);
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
