import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Capacitor wraps the *static export* of the Next.js app (`npm run export:static`,
 * which emits `out/`). No dev server, no remote URL - the whole app, including the
 * pdf.js worker, ships inside the APK and runs offline. That is what keeps the
 * privacy guarantee identical on Android and on the web.
 */
const config: CapacitorConfig = {
  appId: 'dev.privatepdfstudio.app',
  appName: 'Private PDF Studio',
  webDir: 'out',
  android: {
    // Allow the WebView to read `content://` URIs handed over by the Android
    // document picker.
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  server: {
    androidScheme: 'https',
  },
  plugins: {
    CapacitorHttp: { enabled: false },
  },
};

export default config;
