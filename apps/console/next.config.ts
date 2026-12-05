import type { NextConfig } from 'next';

// Security headers for all paths (design §16). The Content-Security-Policy comes from
// proxy.ts, because it has a new nonce for each request.
const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  headers() {
    return Promise.resolve([
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
      },
    ]);
  },
};

export default nextConfig;
