import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { allows } from '@prb/staff/catalogue';
import { CONSOLE_FUNCTIONS, type ConsoleFunctionKey } from '@prb/ui';
import { describe, expect, it, vi } from 'vitest';
import {
  allowsInDrive,
  BUILT_FUNCTIONS,
  consoleNavigation,
  firstPath,
  langOf,
  type MeLike,
} from '../lib/navigation.js';
import { permissionText } from '../lib/staff-view.js';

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
  it('TC-R1-24-32 with all 13 keys built, shows only the functions of the role and the grants', () => {
    expect(consoleNavigation(SA1, ALL_KEYS)).toEqual(ALL_KEYS);
    // R1-26: PA1 reads the duplicate queue (duplicate.read). R1-68: PA1 decides the holds
    // (hold.decide). R1-107: PA1 reads the master data (master.read).
    expect(consoleNavigation(PA1, ALL_KEYS)).toEqual([
      'dashboard',
      'drives',
      'masters',
      'duplicates',
      'holds',
      'contact-changes',
      'messages',
      'audit',
    ]);
    expect(consoleNavigation(PU1, ALL_KEYS)).toEqual(['helpdesk']);
    expect(consoleNavigation(PU4, ALL_KEYS)).toEqual(['helpdesk', 'duplicates']);
    expect(consoleNavigation(PU2, ALL_KEYS)).toEqual([]);
    expect(consoleNavigation(REVOKED, ALL_KEYS)).toEqual([]);
    expect(consoleNavigation(BOSS, ALL_KEYS)).toEqual([]);
    // The order is the order of CONSOLE_FUNCTIONS, not the order of the built list.
    expect(consoleNavigation(SA1, ['audit', 'dashboard'])).toEqual(['dashboard', 'audit']);
    expect(vi.mocked(allows)).toHaveBeenCalled();
  });

  it('TC-R1-24-33 with the built set, shows only the dashboard, the drive configuration, the duplicate check and the audit log', () => {
    // R1-28 adds the audit log, R1-26 the duplicate check, R1-25 the helpdesk search, R1-68 the
    // held applications, R1-107 the master data, R1-106 the staff accounts (staff.manage: only the
    // super admin).
    expect(BUILT_FUNCTIONS).toEqual([
      'dashboard',
      'drives',
      'seats',
      'helpdesk',
      'duplicates',
      'holds',
      'contact-changes',
      'contact-requests',
      'messages',
      'masters',
      'staff',
      'audit',
    ]);
    expect(consoleNavigation(SA1, BUILT_FUNCTIONS)).toEqual([
      'dashboard',
      'drives',
      'seats',
      'masters',
      'helpdesk',
      'duplicates',
      'holds',
      'contact-changes',
      'contact-requests',
      'messages',
      'staff',
      'audit',
    ]);
    expect(consoleNavigation(PA1, BUILT_FUNCTIONS)).toEqual([
      'dashboard',
      'drives',
      'masters',
      'duplicates',
      'holds',
      'contact-changes',
      'messages',
      'audit',
    ]);
    expect(consoleNavigation(PU1, BUILT_FUNCTIONS)).toEqual(['helpdesk']);
    expect(consoleNavigation(PU4, BUILT_FUNCTIONS)).toEqual(['helpdesk', 'duplicates']);
  });

  it('TC-R1-29-69 the navigation entry of the drive configuration follows config.read', () => {
    const forged: MeLike = {
      role: 'prb_user',
      permissions: [grant('config.read', 'kp_cons_2024')],
    };
    expect(BUILT_FUNCTIONS).toContain('dashboard');
    expect(BUILT_FUNCTIONS).toContain('drives');
    expect(consoleNavigation(SA1, BUILT_FUNCTIONS)).toEqual([
      'dashboard',
      'drives',
      'seats',
      'masters',
      'helpdesk',
      'duplicates',
      'holds',
      'contact-changes',
      'contact-requests',
      'messages',
      'staff',
      'audit',
    ]);
    expect(consoleNavigation(PA1, BUILT_FUNCTIONS)).toEqual([
      'dashboard',
      'drives',
      'masters',
      'duplicates',
      'holds',
      'contact-changes',
      'messages',
      'audit',
    ]);
    expect(consoleNavigation(PU1, BUILT_FUNCTIONS)).toEqual(['helpdesk']);
    expect(consoleNavigation(PU4, BUILT_FUNCTIONS)).toEqual(['helpdesk', 'duplicates']);
    expect(consoleNavigation({ role: 'vle_operator', permissions: [] }, BUILT_FUNCTIONS)).toEqual(
      [],
    );
    expect(consoleNavigation(forged, BUILT_FUNCTIONS)).toEqual([]);
  });

  it('TC-R1-26-03 the navigation shows Duplicate check only with duplicate.read', () => {
    vi.mocked(allows).mockClear();
    const PU5: MeLike = {
      role: 'prb_user',
      permissions: [grant('duplicate.review', 'kpsi26')],
    };
    const PU7: MeLike = {
      role: 'prb_user',
      permissions: [grant('duplicate.check', null, { revokedAt: '2026-12-15T09:00:00.000Z' })],
    };
    const all = [
      'dashboard',
      'drives',
      'masters',
      'duplicates',
      'holds',
      'contact-changes',
      'messages',
      'audit',
    ];
    // R1-25: SA1 also has the helpdesk search; PU1 and PU4 of R1-24 have helpdesk.search.
    expect(consoleNavigation(SA1, BUILT_FUNCTIONS)).toEqual([
      'dashboard',
      'drives',
      'seats',
      'masters',
      'helpdesk',
      'duplicates',
      'holds',
      'contact-changes',
      'contact-requests',
      'messages',
      'staff',
      'audit',
    ]);
    expect(consoleNavigation(PA1, BUILT_FUNCTIONS)).toEqual(all);
    expect(consoleNavigation(PU4, BUILT_FUNCTIONS)).toEqual(['helpdesk', 'duplicates']);
    expect(consoleNavigation(PU1, BUILT_FUNCTIONS)).toEqual(['helpdesk']);
    expect(consoleNavigation(PU5, BUILT_FUNCTIONS)).toEqual([]);
    expect(consoleNavigation(PU7, BUILT_FUNCTIONS)).toEqual([]);
    expect(consoleNavigation(BOSS, BUILT_FUNCTIONS)).toEqual([]);
    expect(firstPath({ ...PU4, passwordMustChange: false }, '/')).toBe('/helpdesk');
    expect(
      firstPath(
        {
          role: 'prb_user',
          permissions: [grant('duplicate.check', null)],
          passwordMustChange: false,
        },
        '/',
      ),
    ).toBe('/duplicates');
    // The rule of the key is allows() of @prb/staff with duplicate.read (no second copy).
    expect(
      vi
        .mocked(allows)
        .mock.calls.some(([role, , code]) => role === 'prb_user' && code === 'duplicate.read'),
    ).toBe(true);
  });

  it('TC-R1-25-11 the navigation shows Helpdesk search only with helpdesk.search', () => {
    vi.mocked(allows).mockClear();
    // The staff accounts of the R1-25 test-case file (PU4 there has only duplicate.check).
    const PU4_25: MeLike = { role: 'prb_user', permissions: [grant('duplicate.check', null)] };
    const PU6: MeLike = { role: 'prb_user', permissions: [grant('helpdesk.search', 'wbpc26')] };
    const PU7: MeLike = {
      role: 'prb_user',
      permissions: [grant('helpdesk.search', 'kpsi26', { revokedAt: '2026-12-16T09:00:00.000Z' })],
    };
    const VO1: MeLike = { role: 'vle_operator', permissions: [grant('esahaj.kiosk', 'kpsi26')] };
    expect(BUILT_FUNCTIONS).toEqual([
      'dashboard',
      'drives',
      'seats',
      'helpdesk',
      'duplicates',
      'holds',
      'contact-changes',
      'contact-requests',
      'messages',
      'masters',
      'staff',
      'audit',
    ]);
    expect(consoleNavigation(SA1, BUILT_FUNCTIONS)).toEqual([
      'dashboard',
      'drives',
      'seats',
      'masters',
      'helpdesk',
      'duplicates',
      'holds',
      'contact-changes',
      'contact-requests',
      'messages',
      'staff',
      'audit',
    ]);
    // L1: helpdesk.search is not a permission of the role prb_admin (owner Q1).
    expect(consoleNavigation(PA1, BUILT_FUNCTIONS)).toEqual([
      'dashboard',
      'drives',
      'masters',
      'duplicates',
      'holds',
      'contact-changes',
      'messages',
      'audit',
    ]);
    expect(consoleNavigation(PU1, BUILT_FUNCTIONS)).toEqual(['helpdesk']);
    expect(consoleNavigation(PU6, BUILT_FUNCTIONS)).toEqual(['helpdesk']);
    expect(consoleNavigation(PU4_25, BUILT_FUNCTIONS)).toEqual(['duplicates']);
    expect(consoleNavigation(PU7, BUILT_FUNCTIONS)).toEqual([]);
    expect(consoleNavigation(VO1, BUILT_FUNCTIONS)).toEqual([]);
    // The rule of the key is allows() of @prb/staff with helpdesk.search (no second copy).
    expect(
      vi
        .mocked(allows)
        .mock.calls.some(([role, , code]) => role === 'prb_user' && code === 'helpdesk.search'),
    ).toBe(true);
  });

  it('TC-R1-68-79 (navigation) the function holds follows hold.decide', () => {
    vi.mocked(allows).mockClear();
    const PU5: MeLike = {
      role: 'prb_user',
      permissions: [grant('duplicate.review', 't_nofee_2024')],
    };
    // A grant of hold.decide to a PRB user: the role cannot have it, so it gives nothing.
    const forged: MeLike = { role: 'prb_user', permissions: [grant('hold.decide', null)] };
    expect(BUILT_FUNCTIONS).toContain('holds');
    expect(consoleNavigation(PA1, BUILT_FUNCTIONS)).toContain('holds');
    expect(consoleNavigation(SA1, BUILT_FUNCTIONS)).toContain('holds');
    expect(consoleNavigation(PU4, BUILT_FUNCTIONS)).not.toContain('holds');
    expect(consoleNavigation(PU5, BUILT_FUNCTIONS)).not.toContain('holds');
    expect(consoleNavigation(forged, BUILT_FUNCTIONS)).not.toContain('holds');
    expect(consoleNavigation(PU1, BUILT_FUNCTIONS)).not.toContain('holds');
    // The order: after the duplicate check, before the audit log.
    const keys = consoleNavigation(PA1, BUILT_FUNCTIONS);
    expect(keys.indexOf('holds')).toBe(keys.indexOf('duplicates') + 1);
    // The rule of the key is allows() of @prb/staff with hold.decide (no second copy).
    expect(
      vi
        .mocked(allows)
        .mock.calls.some(([role, , code]) => role === 'prb_admin' && code === 'hold.decide'),
    ).toBe(true);
  });

  it('TC-R1-105-80 (navigation) the contact changes follow their own 2 permissions', () => {
    vi.mocked(allows).mockClear();
    // A grant of the 2 permissions to a PRB user: the role cannot have them, so it gives nothing.
    const forged: MeLike = {
      role: 'prb_user',
      permissions: [
        grant('candidate.contact_change', null),
        grant('candidate.contact_change_review', null),
      ],
    };
    const keys = (me: MeLike) =>
      consoleNavigation(me, BUILT_FUNCTIONS).filter((key) => key.startsWith('contact-'));
    expect(keys(SA1)).toEqual(['contact-changes', 'contact-requests']);
    expect(keys(PA1)).toEqual(['contact-changes']);
    for (const me of [PU1, PU2, PU4, forged, BOSS]) expect(keys(me)).toEqual([]);
    const codes = vi.mocked(allows).mock.calls.map(([, , code]) => code);
    expect(codes).toContain('candidate.contact_change');
    expect(codes).toContain('candidate.contact_change_review');
  });

  it('TC-R1-114-31 the function messages follows message.search', () => {
    vi.mocked(allows).mockClear();
    const PU8: MeLike = { role: 'prb_user', permissions: [grant('message.search', null)] };
    const revoked: MeLike = {
      role: 'prb_user',
      permissions: [grant('message.search', null, { revokedAt: '2026-12-28T09:00:00.000Z' })],
    };
    const VO1: MeLike = { role: 'vle_operator', permissions: [grant('message.search', null)] };
    expect(consoleNavigation(SA1, BUILT_FUNCTIONS)).toContain('messages');
    expect(consoleNavigation(PA1, BUILT_FUNCTIONS)).toContain('messages');
    expect(consoleNavigation(PU8, BUILT_FUNCTIONS)).toEqual(['messages']);
    expect(firstPath({ ...PU8, passwordMustChange: false }, '/')).toBe('/messages');
    for (const me of [PU1, PU2, PU4, revoked, VO1, BOSS]) {
      expect(consoleNavigation(me, BUILT_FUNCTIONS)).not.toContain('messages');
    }
    const keys = consoleNavigation(SA1, BUILT_FUNCTIONS);
    expect(keys.indexOf('messages')).toBe(keys.indexOf('contact-requests') + 1);
    expect(permissionText('message.search')).toBe('Search the sent messages');
    expect(vi.mocked(allows).mock.calls.some(([, , code]) => code === 'message.search')).toBe(true);
  });

  it('TC-R1-107-63 (navigation) the function masters follows master.read', () => {
    vi.mocked(allows).mockClear();
    // A grant of master.read to a PRB user: the role cannot have it, so it gives nothing.
    const forged: MeLike = { role: 'prb_user', permissions: [grant('master.read', null)] };
    expect(BUILT_FUNCTIONS).toContain('masters');
    expect(consoleNavigation(SA1, BUILT_FUNCTIONS)).toContain('masters');
    expect(consoleNavigation(PA1, BUILT_FUNCTIONS)).toContain('masters');
    for (const me of [PU1, PU2, PU4, forged, BOSS]) {
      expect(consoleNavigation(me, BUILT_FUNCTIONS)).not.toContain('masters');
    }
    expect(CONSOLE_FUNCTIONS.find((f) => f.key === 'masters')).toEqual({
      key: 'masters',
      label: 'Master data',
      href: '/master-data',
      group: 'recruitment',
      icon: 'database',
    });
    // The rule of the key is allows() of @prb/staff with master.read (no second copy).
    expect(
      vi
        .mocked(allows)
        .mock.calls.some(([role, , code]) => role === 'prb_admin' && code === 'master.read'),
    ).toBe(true);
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
    // R1-25: PU1 (helpdesk.search) now has a built function; PU2 has none.
    expect(firstPath({ ...PU2, passwordMustChange: false }, '/')).toBe('/');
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
  it('TC-R1-29-74 (controls) a drive permission follows the role and the grants of the drive', () => {
    vi.mocked(allows).mockClear();
    // config.publish: super admins only, in each drive. corrigendum.approve: PRB admins only.
    expect(allowsInDrive(SA1, 'config.publish', 'kp_cons_2024')).toBe(true);
    expect(allowsInDrive(SA1, 'config.publish', 'wbp_si_2024')).toBe(true);
    expect(allowsInDrive(SA1, 'corrigendum.approve', 'kp_cons_2024')).toBe(false);
    expect(allowsInDrive(PA1, 'config.publish', 'kp_cons_2024')).toBe(false);
    expect(allowsInDrive(PA1, 'corrigendum.approve', 'kp_cons_2024')).toBe(true);
    expect(allowsInDrive(PA1, 'config.read', 'kp_cons_2024')).toBe(true);
    // A PRB user: a grant counts only in its drive, and never when it is revoked.
    expect(allowsInDrive(PU1, 'helpdesk.search', 'kpsi26')).toBe(true);
    expect(allowsInDrive(PU1, 'helpdesk.search', 'wbpc26')).toBe(false);
    expect(allowsInDrive(REVOKED, 'helpdesk.search', 'kpsi26')).toBe(false);
    // A permission that the role cannot have: a grant does not give it.
    const forged: MeLike = {
      role: 'prb_user',
      permissions: [grant('config.publish', 'kp_cons_2024'), grant('config.read', 'kp_cons_2024')],
    };
    expect(allowsInDrive(forged, 'config.publish', 'kp_cons_2024')).toBe(false);
    expect(allowsInDrive(forged, 'config.read', 'kp_cons_2024')).toBe(false);
    // A role or a code that is not known.
    expect(allowsInDrive(BOSS, 'helpdesk.search', 'kpsi26')).toBe(false);
    expect(allowsInDrive(SA1, 'config.delete', 'kp_cons_2024')).toBe(false);
    expect(vi.mocked(allows)).toHaveBeenCalledWith('super_admin', [], 'config.publish', {
      kind: 'drive',
      driveCode: 'kp_cons_2024',
    });
  });
});
