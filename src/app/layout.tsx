import type { Metadata, Viewport } from 'next';
import { THEME_INIT_SCRIPT } from '@/hooks/useTheme';
import { Toaster } from '@/components/ui/Toaster';
import ServiceWorkerManager from '@/components/pwa/ServiceWorkerManager';
import '@/styles/globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Private PDF Studio',
    template: '%s | Private PDF Studio',
  },
  description:
    'A privacy-first PDF editor that runs entirely in your browser. Merge, split, sign, annotate, fill forms and permanently redact - your files never leave your device.',
  applicationName: 'Private PDF Studio',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'PDF Studio',
    statusBarStyle: 'black-translucent',
  },
  icons: {
    icon: [
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: '/icons/apple-touch-icon.png',
  },
  formatDetection: { telephone: false },
  // There is no server, no analytics and nothing to index beyond the shell, but
  // the landing page is a legitimate public page.
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Pinch-zoom must stay available: disabling it is a well-known accessibility
  // failure, and the editor has its own zoom on top of it.
  maximumScale: 5,
  userScalable: true,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f8fafc' },
    { media: '(prefers-color-scheme: dark)', color: '#0f121a' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/*
          Applies the stored theme before first paint. It must run synchronously
          during parsing, which no React component can do - rendering it after
          hydration would show a flash of the wrong theme on every load.
          `suppressHydrationWarning` above is required because this script
          mutates <html> before React sees it.
        */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-canvas text-content antialiased">
        <a
          href="#main"
          className="sr-only-focusable absolute left-4 top-4 z-toast rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-contrast"
        >
          Skip to content
        </a>
        {children}
        <Toaster />
        <ServiceWorkerManager />
      </body>
    </html>
  );
}
