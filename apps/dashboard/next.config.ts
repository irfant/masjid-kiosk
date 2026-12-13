import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@masjid/core', '@masjid/cloud'],
  // forbidden() renders src/app/forbidden.tsx with HTTP 403 (requireMember).
  experimental: { authInterrupts: true },
  poweredByHeader: false,
  // The phone preview's canonical URL is /preview/<id>/m/ (its relative assets/ and quran/ paths resolve
  // under it); Next must not strip that slash. The route itself redirects /m to /m/.
  skipTrailingSlashRedirect: true,
  devIndicators: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
      {
        // The TV preview is embedded in the dashboard's own pages (Tampilan, Ringkasan). Later
        // entries win for the same header key, so this relaxes DENY for /preview only. The
        // preview routes send their own strict CSP (src/lib/preview.ts, frame-ancestors 'self').
        source: '/preview/:path*',
        headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }],
      },
    ];
  },
};

export default config;
