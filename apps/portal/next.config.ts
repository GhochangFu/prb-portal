import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

// Security headers for all paths (design §16). The Content-Security-Policy comes from
// proxy.ts, because it has a new nonce for each request.
const nextConfig: NextConfig = {
  output: 'standalone',
  // The monorepo root, so that the standalone output has the workspace packages.
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  poweredByHeader: false,
  // `next dev` writes no AGENTS.md file into the repository (the draft test starts `next dev`).
  agentRules: false,
  reactStrictMode: true,
  headers() {
    return Promise.resolve([
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ]);
  },
};

export default nextConfig;
