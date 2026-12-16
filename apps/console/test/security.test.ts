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

    const policies = await Promise.all(
      [1, 2].map(async () => {
        const res = await proxy(new NextRequest('http://localhost/'));
        return res.headers.get('Content-Security-Policy') ?? '';
      }),
    );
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
});

describe('the Permissions-Policy header', () => {
  it('TC-R1-24-68 (headers) each path turns off the camera, the microphone and the location', async () => {
    const entries = (await nextConfig.headers?.()) ?? [];
    const all = entries.find((e) => e.source === '/:path*');
    const policy = all?.headers.find((h) => h.key === 'Permissions-Policy')?.value;
    expect(policy).toBe('camera=(), microphone=(), geolocation=()');
  });
});

describe('the headers of the helpdesk pages', () => {
  it('TC-R1-25-61 (config) the helpdesk paths get Referrer-Policy no-referrer after the entry of each path', async () => {
    const entries = (await nextConfig.headers?.()) ?? [];
    const sources = entries.map((entry) => entry.source);
    // The last entry wins for the same header (the e2e test TC-R1-25-60 checks the answer).
    expect(sources).toEqual(['/:path*', '/helpdesk/:path*']);
    const helpdesk = entries.find((entry) => entry.source === '/helpdesk/:path*');
    expect(helpdesk?.headers).toEqual([{ key: 'Referrer-Policy', value: 'no-referrer' }]);
  });
});
