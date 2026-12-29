import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { proxy } from '../proxy.js';

function read(path: string): Buffer {
  return readFileSync(new URL(path, import.meta.url));
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the proxy of the gallery', () => {
  it('TC-R1-38-83 (csp copy) the gallery proxy is a copy of the portal proxy', () => {
    const gallery = read('../proxy.ts');
    const portal = read('../../portal/proxy.ts');
    expect(gallery.equals(portal)).toBe(true);

    const res = proxy(new NextRequest('http://localhost/x'));
    const csp = res.headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("style-src 'self' 'nonce-");
    expect(csp).toContain("font-src 'self'");
    expect(csp).toContain("default-src 'self'");
    expect(csp).not.toContain("'unsafe-inline'");
  });

  it('TC-R1-151-29 the copy has the redirect of /bn, and the Bengali fixtures get no redirect', () => {
    const text = read('../proxy.ts');
    expect(text.equals(read('../../portal/proxy.ts'))).toBe(true);
    expect(text.toString()).not.toMatch(/from '[./]*lib\//);

    // The gallery selects Bengali with the query, not with /bn, and does not set PORTAL_BENGALI.
    vi.stubEnv('PORTAL_BENGALI', undefined);
    for (const path of ['/otp-input?lang=bn', '/portal-header?lang=bn&theme=dark']) {
      const res = proxy(new NextRequest(`http://localhost${path}`));
      expect(res.status, path).toBe(200);
      expect(res.headers.get('Location'), path).toBeNull();
    }
    const moved = proxy(new NextRequest('http://localhost/bn/otp-input'));
    expect(moved.headers.get('Location')).toBe('http://localhost/otp-input');
  });
});
