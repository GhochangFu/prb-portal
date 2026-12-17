import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

// Security headers for all paths (design §16). The Content-Security-Policy comes from
// proxy.ts, because it has a new nonce for each request.
const nextConfig: NextConfig = {
  output: 'standalone',
  // The monorepo root, so that the standalone output has the workspace packages.
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  poweredByHeader: false,
  reactStrictMode: true,
  // forbidden() of app/view/no-access (R1-24): Next.js 16.4 does not keep the status of a rewrite
  // of proxy.ts, so the 403 page comes from forbidden() and app/forbidden.tsx.
  experimental: { authInterrupts: true },
  headers() {
    return Promise.resolve([
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
      // R1-25 (planner decision P14): the helpdesk pages send no Referer, also not to the console
      // origin. For the same header, the last matching entry wins (test TC-R1-25-60).
      {
        source: '/helpdesk/:path*',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      },
    ]);
  },
};

export default nextConfig;
