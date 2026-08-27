/** @type {import('next').NextConfig} */

// A static export is used for the Capacitor/Android target (`NEXT_OUTPUT=export`).
// The Vercel target uses the default server output so we can attach security headers.
const isStaticExport = process.env.NEXT_OUTPUT === 'export';

/**
 * Content-Security-Policy.
 *
 * `'wasm-unsafe-eval'` is required by pdf.js (it compiles a small WASM module for
 * JPEG2000/JBIG2 image decoding). `blob:` in worker-src is required because pdf.js
 * may fall back to a blob worker. `'unsafe-inline'` on style-src is required by
 * Next.js' injected critical CSS. Notably absent: any remote origin - the app
 * makes no network requests at runtime beyond its own origin.
 */
const csp = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  // Next.js dev needs 'unsafe-eval' for React Refresh; production does not.
  process.env.NODE_ENV === 'development'
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:"
    : "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // `connect-src` is limited to same-origin + blob/data so an embedded PDF can
  // never exfiltrate anything. No analytics, no telemetry, no CDN.
  "connect-src 'self' blob: data:",
  "media-src 'self' blob: data:",
  "manifest-src 'self'",
  'upgrade-insecure-requests',
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  {
    key: 'Permissions-Policy',
    value: [
      'camera=()',
      'microphone=()',
      'geolocation=()',
      'interest-cohort=()',
      'browsing-topics=()',
      'payment=()',
      'usb=()',
    ].join(', '),
  },
  // Enables `performance.measureUserAgentSpecificMemory()` and SharedArrayBuffer,
  // used by the (optional) memory diagnostics in the Document Inspector.
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,

  ...(isStaticExport
    ? { output: 'export', images: { unoptimized: true }, trailingSlash: true }
    : {}),

  eslint: {
    dirs: ['src', 'scripts'],
  },

  webpack: (config, { isServer }) => {
    // pdf.js probes for the Node `canvas` package. In a browser bundle that
    // resolution must be stubbed out or webpack errors on the missing module.
    config.resolve = config.resolve ?? {};
    config.resolve.alias = { ...(config.resolve.alias ?? {}), canvas: false };
    if (!isServer) {
      config.resolve.fallback = {
        ...(config.resolve.fallback ?? {}),
        canvas: false,
        fs: false,
        path: false,
        zlib: false,
      };
    }
    return config;
  },

  async headers() {
    if (isStaticExport) return [];
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
      {
        // The service worker must not be cached, or users get stranded on an
        // old shell forever.
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        // Worker + cmaps + fonts are content-addressed by pdfjs version, safe to
        // cache hard.
        source: '/pdfjs/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
    ];
  },
};

export default nextConfig;
