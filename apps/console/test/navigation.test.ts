import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { allows } from '@prb/staff/catalogue';
import { CONSOLE_FUNCTIONS, type ConsoleFunctionKey } from '@prb/ui';
import { describe, expect, it, vi } from 'vitest';
import {
  BUILT_FUNCTIONS,
  consoleNavigation,
  firstPath,
  langOf,
  type MeLike,
} from '../lib/navigation.js';

// A spy that calls the real function: the navigation must use allows() of @prb/staff, not a
// second copy of the rules.
vi.mock('@prb/staff/catalogue', async (importOriginal) => {
  const real = await importOriginal<typeof import('@prb/staff/catalogue')>();
  return { ...real, allows: vi.fn(real.allows) };
});

const ALL_KEYS: readonly ConsoleFunctionKey[] = CONSOLE_FUNCTIONS.map((f) => f.key);

function grant(
  code: string,
  driveCode: string | null,
  extra: { boardCode?: string; revokedAt?: string | null } = {},
): MeLike['permissions'][number] {
  return {
    code,
    driveCode,
    boardCode: extra.boardCode ?? null,
    venueCode: null,
    revokedAt: extra.revokedAt ?? null,
  };
}

const SA1: MeLike = { role: 'super_admin', permissions: [] };
const PA1: MeLike = { role: 'prb_admin', permissions: [] };
const PU1: MeLike = { role: 'prb_user', permissions: [grant('helpdesk.search', 'kpsi26')] };
const PU2: MeLike = {
  role: 'prb_user',
  permissions: [grant('verification.work', 'kpsi26', { boardCode: 'B1' })],
};
const PU4: MeLike = {
  role: 'prb_user',
  permissions: [grant('duplicate.check', null), grant('helpdesk.search', 'wbpc26')],
};
const REVOKED: MeLike = {
  role: 'prb_user',
  permissions: [grant('helpdesk.search', 'kpsi26', { revokedAt: '2026-12-08T09:00:00.000Z' })],
};
const BOSS: MeLike = { role: 'boss', permissions: [grant('helpdesk.search', 'kpsi26')] };

describe('console navigation', () => {
  it('TC-R1-24-32 with all 9 keys built, shows only the functions of the role and the grants', () => {
    expect(consoleNavigation(SA1, ALL_KEYS)).toEqual(ALL_KEYS);
    expect(consoleNavigation(PA1, ALL_KEYS)).toEqual(['dashboard', 'drives', 'audit']);
    expect(consoleNavigation(PU1, ALL_KEYS)).toEqual(['helpdesk']);
    expect(consoleNavigation(PU4, ALL_KEYS)).toEqual(['helpdesk', 'duplicates']);
    expect(consoleNavigation(PU2, ALL_KEYS)).toEqual([]);
    expect(consoleNavigation(REVOKED, ALL_KEYS)).toEqual([]);
    expect(consoleNavigation(BOSS, ALL_KEYS)).toEqual([]);
    // The order is the order of CONSOLE_FUNCTIONS, not the order of the built list.
    expect(consoleNavigation(SA1, ['audit', 'dashboard'])).toEqual(['dashboard', 'audit']);
    expect(vi.mocked(allows)).toHaveBeenCalled();
  });

  it('TC-R1-24-33 with the built set, shows only the dashboard and the drive configuration', () => {
    expect(BUILT_FUNCTIONS).toEqual(['dashboard', 'drives']);
    expect(consoleNavigation(SA1, BUILT_FUNCTIONS)).toEqual(['dashboard', 'drives']);
    expect(consoleNavigation(PA1, BUILT_FUNCTIONS)).toEqual(['dashboard', 'drives']);
    expect(consoleNavigation(PU1, BUILT_FUNCTIONS)).toEqual([]);
    expect(consoleNavigation(PU4, BUILT_FUNCTIONS)).toEqual([]);
  });

  it('TC-R1-29-69 the navigation entry of the drive configuration follows config.read', () => {
    const forged: MeLike = {
      role: 'prb_user',
      permissions: [grant('config.read', 'kp_cons_2024')],
    };
    expect(BUILT_FUNCTIONS).toContain('dashboard');
    expect(BUILT_FUNCTIONS).toContain('drives');
    expect(consoleNavigation(SA1, BUILT_FUNCTIONS)).toEqual(['dashboard', 'drives']);
    expect(consoleNavigation(PA1, BUILT_FUNCTIONS)).toEqual(['dashboard', 'drives']);
    expect(consoleNavigation(PU1, BUILT_FUNCTIONS)).toEqual([]);
    expect(consoleNavigation({ role: 'vle_operator', permissions: [] }, BUILT_FUNCTIONS)).toEqual(
      [],
    );
    expect(consoleNavigation(forged, BUILT_FUNCTIONS)).toEqual([]);
  });

  it('TC-R1-24-03 (first path) after the sign-in goes to the first function or the returnTo', () => {
    const me = { ...PA1, passwordMustChange: false };
    expect(firstPath(me, '/')).toBe('/dashboard');
    expect(firstPath(me, '/dashboard?drive=wbpc26')).toBe('/dashboard?drive=wbpc26');
  });

  it('TC-R1-24-16 (first path) a password that must change goes to /account/password', () => {
    expect(firstPath({ ...PA1, passwordMustChange: true }, '/dashboard?drive=wbpc26')).toBe(
      '/account/password',
    );
  });

  it('TC-R1-24-34 (first path) an account with no built function goes to /', () => {
    expect(firstPath({ ...PU1, passwordMustChange: false }, '/')).toBe('/');
  });

  it('TC-R1-24-80 (lang) a Bengali text gets bn, an English text no lang', () => {
    expect(langOf('সৌরভ পাল')).toBe('bn');
    expect(langOf('ANITA ROY')).toBeUndefined();
    expect(langOf('')).toBeUndefined();
    expect(langOf('ঀ')).toBe('bn');
    expect(langOf('৿')).toBe('bn');
    expect(langOf('਀')).toBeUndefined();
  });

  it('TC-R1-24-33 (page) each built function has a page', () => {
    for (const key of BUILT_FUNCTIONS) {
      const href = CONSOLE_FUNCTIONS.find((f) => f.key === key)?.href;
      expect(href, key).toBeDefined();
      const page = fileURLToPath(new URL(`../app${String(href)}/page.tsx`, import.meta.url));
      expect(existsSync(page), page).toBe(true);
    }
  });
});
