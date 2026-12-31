import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { readShellContext } from '../lib/shell-context.js';
import { proxy } from '../proxy.js';

/** The header and cookie readers of readShellContext, from plain values. */
function context(path: string | undefined, cookies: Record<string, string> = {}) {
  return readShellContext(
    (name) => (name === 'x-prb-path' ? (path ?? null) : null),
    (name) => cookies[name],
  );
}

describe('shell context of the console', () => {
  it('TC-R1-38-29 (console proxy) puts the path and query of the request on x-prb-path', async () => {
    // A page with no session (R1-24): a session page with no cookie gives 303.
    const res = await proxy(
      new NextRequest('http://localhost/sign-in?tab=2', { headers: { 'x-prb-path': '/evil' } }),
    );
    expect(res.headers.get('x-middleware-request-x-prb-path')).toBe('/sign-in?tab=2');
  });

  it('TC-R1-38-29 (console context) reads the path and the display settings', () => {
    expect(context('/drives?tab=2', { prb_theme: 'contrast', prb_text_size: '120' })).toEqual({
      path: '/drives?tab=2',
      display: { theme: 'contrast', textSize: 120 },
      menuSize: undefined,
    });
    expect(context(undefined)).toEqual({
      path: '/',
      display: { theme: 'light', textSize: 100 },
      menuSize: undefined,
    });
    expect(context('//evil.example/x').path).toBe('/');
    expect(context('https://evil.example/').path).toBe('/');
    expect(context('/', { prb_theme: 'hindi', prb_text_size: '150' }).display).toEqual({
      theme: 'light',
      textSize: 100,
    });
    // The console is English only (owner answer 9): the context has no language.
    expect(Object.keys(context('/bn'))).toEqual(['path', 'display', 'menuSize']);
  });

  it('TC-R1-161-14 (context) reads the menu size from its cookie, and only the 2 words', () => {
    expect(context('/', { prb_console_menu: 'small' }).menuSize).toBe('small');
    expect(context('/', { prb_console_menu: 'full' }).menuSize).toBe('full');
    for (const bad of ['', 'SMALL', 'small;full', 'small full', '%22%3E', 'x'.repeat(4000)]) {
      expect(context('/', { prb_console_menu: bad }).menuSize, bad.slice(0, 20)).toBeUndefined();
    }
  });
});
