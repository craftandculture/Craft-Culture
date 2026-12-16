// Build trigger: 2026-01-17
import createMDX from '@next/mdx';
import { withSentryConfig } from '@sentry/nextjs';
import { NextConfig } from 'next';

/*
  Report-only content policy: browsers log what would be blocked without
  blocking anything, so violations can be reviewed before it is enforced.
  Inline script and style stay allowed because Next.js, the quote pages and
  the MDX docs rely on them. Hosts: Vercel (toolbar, Blob uploads and
  files), Sentry (when a DSN is set), Google Fonts (PDF templates and
  public pages). No report-uri: violations show in the browser console.
*/
const contentSecurityPolicyReportOnly = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''} https://vercel.live https://va.vercel-scripts.com`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://vercel.com https://*.blob.vercel-storage.com https://vercel.live wss://ws-us3.pusher.com https://*.sentry.io https://fonts.gstatic.com",
  "frame-src 'self' blob: https://vercel.live",
  "worker-src 'self' blob:",
  "media-src 'self' blob: https://*.blob.vercel-storage.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const nextConfig: NextConfig = {
  // Skip type checking on Vercel - done in CI
  typescript: {
    ignoreBuildErrors: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  experimental: {
    reactCompiler: true,
    authInterrupts: true,
    /*
      The 8 GB build machine ran out of memory collecting page data on an
      uncached build (8 Nov 2026, twice). Fewer page workers and webpack's
      memory savings keep a full rebuild inside it.
    */
    cpus: 2,
    webpackMemoryOptimizations: true,
  },
  poweredByHeader: false,
  // The staff-only brief route reads these from disk at request time
  outputFileTracingIncludes: {
    '/api/internal-docs/[name]': ['./internal-docs/**'],
  },
  /*
    Baseline security headers. Framing is limited to our own origin (the WMS
    label page prints through a same-origin iframe); no full CSP yet, as the
    quote pages and MDX docs rely on inline script and style. Camera stays
    allowed for our own pages because the WMS photo capture uses it.
  */
  headers: async () => {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
          { key: 'Content-Security-Policy-Report-Only', value: contentSecurityPolicyReportOnly },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
        ],
      },
      // Magic-link and device tokens travel in these URLs: never leak them in a Referer
      {
        source: '/auth/:path*',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      },
      {
        source: '/wms/:path*',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      },
    ];
  },
  pageExtensions: ['ts', 'tsx', 'mdx'],
  webpack: (config) => {
    config.resolve.alias.canvas = false;
    return config;
  },
  redirects: async () => {
    return [
      {
        // `/platform` sends each account to its own home (admins to Home).
        // Temporary, so browsers do not cache where a role lands.
        source: '/',
        destination: '/platform',
        permanent: false,
      },
    ];
  },
  // Static-asset clean URLs. Update this list to add new shareable docs.
  rewrites: async () => {
    return [
      // Internal briefs: served to staff only, from outside public/
      ...['platform-mvp', 'logistics-plan', 'source-flows', 'inbound-cellar'].flatMap((name) => [
        { source: `/${name}`, destination: `/api/internal-docs/${name}` },
        { source: `/${name}.html`, destination: `/api/internal-docs/${name}` },
      ]),
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'ui-avatars.com',
      } as const,
      {
        protocol: 'https',
        hostname: 'cwcdst2prdctimgimprtfnct.blob.core.windows.net',
      } as const,
      {
        protocol: 'https',
        hostname: 'craft-and-culture.gitbook.io',
      } as const,
      {
        protocol: 'https',
        hostname: 'media.licdn.com',
      } as const,
      {
        protocol: 'https',
        hostname: 'encrypted-tbn0.gstatic.com',
      } as const,
      {
        protocol: 'https',
        hostname: 'craftculture.xyz',
      } as const,
      {
        protocol: 'https',
        hostname: 'www.craftculture.xyz',
      } as const,
      ...(process.env.NODE_ENV === 'development'
        ? [
            {
              protocol: 'http',
              hostname: 'localhost',
            } as const,
            {
              protocol: 'http',
              hostname: '127.0.0.1',
            } as const,
          ]
        : []),
    ].filter(Boolean),
  },
};

const withMDX = createMDX({
  extension: /\.mdx?$/,
});

const configWithMDX = withMDX(nextConfig);

/*
  The Sentry build wrapper instruments every route and roughly doubles the
  build's memory. With no Craft & Culture Sentry org it uploads nothing, and
  an uncached build ran out of memory on Vercel (8 Nov 2026), so it is only
  applied once SENTRY_ORG is set. Runtime set-up (instrumentation*.ts) is
  unaffected.
*/
export default process.env.NODE_ENV === 'development' || !process.env.SENTRY_ORG
  ? configWithMDX
  : withSentryConfig(configWithMDX, {
      // For all available options, see:
      // https://www.npmjs.com/package/@sentry/webpack-plugin#options

      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,

      // Source maps upload only once a Craft & Culture Sentry org is configured
      sourcemaps: { disable: !process.env.SENTRY_ORG },

      // Only print logs for uploading source maps in CI
      silent: !process.env.CI,

      // For all available options, see:
      // https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/

      // Upload a larger set of source maps for prettier stack traces (increases build time)
      widenClientFileUpload: true,

      // Route browser requests to Sentry through a Next.js rewrite to circumvent ad-blockers.
      // This can increase your server load as well as your hosting bill.
      // Note: Check that the configured route will not match with your Next.js middleware, otherwise reporting of client-
      // side errors will fail.
      tunnelRoute: '/monitoring',

      // Automatically tree-shake Sentry logger statements to reduce bundle size
      disableLogger: true,

      // Enables automatic instrumentation of Vercel Cron Monitors. (Does not yet work with App Router route handlers.)
      // See the following for more information:
      // https://docs.sentry.io/product/crons/
      // https://vercel.com/docs/cron-jobs
      automaticVercelMonitors: true,
    });

