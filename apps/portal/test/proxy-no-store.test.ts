// The proxy of the portal sends Cache-Control: no-store on each account page (TC-R1-44-77).
// apps/ui-gallery keeps a byte copy of proxy.ts (TC-R1-38-83), so proxy.ts loads no file of lib/:
// it has its own list, and this test keeps that list equal to ACCOUNT_ROUTES.
import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { ACCOUNT_ROUTES } from '../lib/account-paths.js';
import { proxy } from '../proxy.js';

function cacheOf(path: string): string | null {
  return proxy(new NextRequest(`http://localhost${path}`)).headers.get('Cache-Control');
}

describe('the proxy and the account pages', () => {
  it('TC-R1-44-77 (proxy) proxy.ts imports nothing from lib/, so the gallery copy stays whole', () => {
    const source = readFileSync(new URL('../proxy.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/from '\.\/lib\//);
  });

  it('TC-R1-44-77 (proxy) each page of ACCOUNT_ROUTES, in each language, has no-store', () => {
    for (const route of Object.values(ACCOUNT_ROUTES)) {
      expect(cacheOf(route), route).toBe('no-store');
      expect(cacheOf(`/bn${route}`), `/bn${route}`).toBe('no-store');
    }
    expect(cacheOf('/drives')).toBeNull();
    expect(cacheOf('/account')).toBeNull();
  });
});
