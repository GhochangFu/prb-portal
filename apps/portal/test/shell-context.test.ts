import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import {
  currentNavMatchOf,
  currentNavOf,
  isAdvertPath,
  isGuidePath,
  readShellContext,
} from '../lib/shell-context.js';
import { proxy } from '../proxy.js';

function headerOf(values: Readonly<Record<string, string>>): (name: string) => string | null {
  return (name) => values[name] ?? null;
}

function cookieOf(values: Readonly<Record<string, string>>): (name: string) => string | undefined {
  return (name) => values[name];
}

describe('the path, the language and the display settings of a request', () => {
  it('TC-R1-38-29 (proxy) puts the path and query of the request in x-prb-path, never the browser value', () => {
    const res = proxy(
      new NextRequest('http://localhost/bn/profile?tab=2', { headers: { 'x-prb-path': '/evil' } }),
    );
    expect(res.headers.get('x-middleware-request-x-prb-path')).toBe('/bn/profile?tab=2');
    // The Content-Security-Policy does not change.
    expect(res.headers.get('Content-Security-Policy')).toContain("style-src 'self' 'nonce-");
  });

  it('TC-R1-38-29 (context) reads the language from the path and the display settings from the cookies', () => {
    expect(
      readShellContext(
        headerOf({ 'x-prb-path': '/bn/profile?tab=2' }),
        cookieOf({ prb_theme: 'contrast', prb_text_size: '120' }),
      ),
    ).toEqual({
      lang: 'bn',
      path: '/bn/profile?tab=2',
      display: { theme: 'contrast', textSize: 120 },
    });

    expect(readShellContext(headerOf({}), cookieOf({}))).toEqual({
      lang: 'en',
      path: '/',
      display: { theme: 'light', textSize: 100 },
    });

    expect(
      readShellContext(headerOf({ 'x-prb-path': '//evil.example/x' }), cookieOf({})).path,
    ).toBe('/');

    expect(
      readShellContext(
        headerOf({ 'x-prb-path': '/' }),
        cookieOf({ prb_theme: 'hindi', prb_text_size: '150' }),
      ).display,
    ).toEqual({ theme: 'light', textSize: 100 });

    expect(readShellContext(headerOf({ 'x-prb-path': '/hi' }), cookieOf({})).lang).toBe('en');
  });

  it('TC-R1-38-20 (current) marks Home as the current page only on the home page', () => {
    // A screen reader must not hear "current page" on Home on the 404 page.
    expect(currentNavOf('/')).toBe('home');
    expect(currentNavOf('/?x=1')).toBe('home');
    expect(currentNavOf('/bn')).toBe('home');
    expect(currentNavOf('/bn?x=1')).toBe('home');
    expect(currentNavOf('/no-such-page')).toBeUndefined();
    expect(currentNavOf('/bn/no-such-page')).toBeUndefined();
  });

  it('R1-23 P9 (current) marks My applications as the current page on its page', () => {
    expect(currentNavOf('/applications')).toBe('applications');
    expect(currentNavOf('/applications?x=1')).toBe('applications');
    expect(currentNavOf('/bn/applications')).toBe('applications');
    expect(currentNavOf('/applications/x')).toBeUndefined();
    expect(currentNavOf('/bn/applicationsx')).toBeUndefined();
  });

  it('TC-R1-62-17 (current), TC-R1-62-11 (current) marks Dashboard and Advertisements on their pages', () => {
    for (const path of ['/dashboard', '/dashboard?x=1', '/bn/dashboard']) {
      expect(currentNavOf(path), path).toBe('dashboard');
    }
    for (const path of ['/drives', '/drives?x=1', '/bn/drives']) {
      expect(currentNavOf(path), path).toBe('adverts');
    }
    for (const path of ['/dashboardx', '/admit-cardsx', '/drivesx', '/bn/drives/x/y']) {
      expect(currentNavOf(path), path).toBeUndefined();
    }
  });

  it('TC-R1-103-27 (menu) marks Advertisements on the page of 1 advertisement', () => {
    for (const path of ['/drives/wbp_cons_2024', '/drives/x?x=1', '/bn/drives/x']) {
      expect(currentNavOf(path), path).toBe('adverts');
      expect(currentNavMatchOf(path), path).toBe('true');
      expect(isAdvertPath(path), path).toBe(true);
    }
    for (const path of ['/drives', '/drives/', '/drives/x/y', '/drives/x/apply', '/x/drives/x']) {
      expect(isAdvertPath(path), path).toBe(false);
    }
  });

  it('TC-R1-144-10 (menu) marks Advertisements on the guide of a drive', () => {
    for (const path of ['/drives/x/how-to-apply', '/bn/drives/x/how-to-apply?x=1']) {
      expect(currentNavOf(path), path).toBe('adverts');
      expect(currentNavMatchOf(path), path).toBe('true');
      expect(isGuidePath(path), path).toBe(true);
      expect(isAdvertPath(path), path).toBe(false);
    }
    for (const path of ['/drives/how-to-apply', '/drives/x/how-to-apply/y', '/how-to-apply']) {
      expect(isGuidePath(path), path).toBe(false);
    }
  });

  it('TC-R1-96-52 marks Profile on the profile page in each language', () => {
    for (const path of ['/profile', '/profile?edit=personal', '/bn/profile', '/bn/profile?x=1']) {
      expect(currentNavOf(path), path).toBe('profile');
      expect(currentNavMatchOf(path), path).toBe('page');
    }
    for (const path of ['/profilex', '/profile/x', '/bn/profile/x', '/en/profile']) {
      expect(currentNavOf(path), path).toBeUndefined();
    }
  });

  it('TC-R1-96-52 marks Advertisements on each step of an application', () => {
    for (const path of [
      '/drives/wbp_cons_2024/apply',
      '/bn/drives/x/apply',
      '/drives/x/apply?section=personal',
      '/drives/x/apply?section=uploads',
      '/bn/drives/x/apply?section=preview',
      '/drives/x/apply?section=submittedx',
      '/drives/x/apply?other=submitted',
    ]) {
      expect(currentNavOf(path), path).toBe('adverts');
      // The link goes to the list, not to this page.
      expect(currentNavMatchOf(path), path).toBe('true');
    }
    for (const path of [
      '/drives//apply',
      '/drives/x/applyx',
      '/drives/x/apply/y',
      '/x/drives/x/apply',
    ]) {
      expect(currentNavOf(path), path).toBeUndefined();
    }
  });

  it('TC-R1-96-52 marks My applications on the submitted page and on its edit page', () => {
    for (const path of [
      '/drives/x/apply?section=submitted',
      '/bn/drives/x/apply?section=submitted',
      '/drives/x/apply?a=1&section=submitted#top',
      '/drives/x/apply?section=edit',
      '/bn/drives/x/apply?section=edit',
    ]) {
      expect(currentNavOf(path), path).toBe('applications');
      expect(currentNavMatchOf(path), path).toBe('true');
    }
    for (const path of ['/', '/bn', '/drives', '/bn/applications', '/dashboard', '/admit-cards']) {
      expect(currentNavMatchOf(path), path).toBe('page');
    }
  });

  it('TC-R1-62-43 (current) marks Admit cards on its page in each language', () => {
    for (const path of ['/admit-cards', '/admit-cards?x=1', '/bn/admit-cards']) {
      expect(currentNavOf(path), path).toBe('admit');
    }
    for (const path of ['/admit-cardsx', '/admit-cards/x', '/bn/admit-cards/x']) {
      expect(currentNavOf(path), path).toBeUndefined();
    }
  });
});
