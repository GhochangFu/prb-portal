import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import nextConfig from '../next.config.js';
import { proxy } from '../proxy.js';

function scriptSrc(csp: string): string {
  return csp.split(';').find((d) => d.trim().startsWith('script-src')) ?? '';
}

describe('security headers', () => {
  it('TC-R1-01-34 sets the security headers and a CSP with a new nonce for each request', async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    const entries = (await nextConfig.headers?.()) ?? [];
    const all = entries.filter((e) => e.source === '/:path*');
    expect(all).toHaveLength(1);
    const headers = Object.fromEntries((all[0]?.headers ?? []).map((h) => [h.key, h.value]));
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Referrer-Policy']).toBe('same-origin');
    expect(headers['Strict-Transport-Security']).toMatch(/max-age=\d{8,}/);

    const policies = [1, 2].map(() => {
      const res = proxy(new NextRequest('http://localhost/'));
      return res.headers.get('Content-Security-Policy') ?? '';
    });
    const nonces = policies.map((csp) => /'nonce-([^']+)'/.exec(csp)?.[1]);
    for (const csp of policies) {
      expect(csp).toContain("default-src 'self'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(scriptSrc(csp)).toMatch(/'nonce-[^']+'/);
      expect(csp).not.toContain("'unsafe-eval'");
      expect(scriptSrc(csp)).not.toContain("'unsafe-inline'");
      expect(csp).not.toMatch(/(^|\s)\*(\s|;|$)/);
    }
    expect(nonces[0]).toBeTruthy();
    expect(nonces[0]).not.toBe(nonces[1]);
  });

  it('TC-R1-44-77 (proxy) the account pages are never kept', () => {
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
      const res = proxy(new NextRequest(`http://localhost${path}`));
      expect(res.headers.get('Cache-Control'), path).toBe('no-store');
      expect(scriptSrc(res.headers.get('Content-Security-Policy') ?? ''), path).toMatch(
        /'nonce-[^']+'/,
      );
    }
    const home = proxy(new NextRequest('http://localhost/'));
    // R1-97 D-9: the header of the home page has the name of the session. /drives stays as before.
    expect(home.headers.get('Cache-Control')).toBe('no-store');
    const drives = proxy(new NextRequest('http://localhost/drives'));
    expect(drives.headers.get('Cache-Control')).toBeNull();
    // TC-R1-153-43: the preview of a PDF runs in a worker of our own origin (pdf.js). No other
    // source changes: no eval, no wasm, no blob worker, and no object.
    const csp = home.headers.get('Content-Security-Policy') ?? '';
    expect(csp.split('; ')).toContain("worker-src 'self'");
    expect(csp.split('; ')).toContain("object-src 'none'");
    expect(csp).not.toMatch(/unsafe-eval|frame-src|child-src/);
    expect(csp).toContain("connect-src 'self'");
  });
});
