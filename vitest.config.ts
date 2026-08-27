import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    // pdf-lib + pdf.js work on multi-megabyte buffers; the defaults are too tight
    // for the 100-page fixture tests.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    pool: 'threads',
    poolOptions: {
      threads: { singleThread: false },
    },
    include: ['src/**/*.test.{ts,tsx}'],
    benchmark: {
      include: ['src/**/*.bench.ts'],
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      reportsDirectory: './coverage',
      include: ['src/lib/**/*.ts', 'src/store/**/*.ts', 'src/hooks/**/*.ts'],
      exclude: ['**/*.test.ts', '**/*.bench.ts', 'src/lib/**/index.ts'],
      /*
       * Thresholds are regression guards set just under the current measured
       * figures, not aspirations.
       *
       * The headline number is held down by modules that genuinely cannot be
       * unit-tested in jsdom, and they are deliberately left IN the denominator
       * rather than excluded to flatter the percentage:
       *
       *   lib/pdf/renderer, lib/pdf/images   need a real 2D canvas context
       *   lib/pdf/loader                     needs the pdf.js worker
       *   lib/storage/db, assets             need IndexedDB
       *   lib/platform/native                needs the Capacitor runtime
       *   hooks/*                            need React in a browser
       *
       * Those paths are exercised manually in a browser instead; see the
       * Testing section of the README. Branch coverage is high because the
       * decision-heavy logic - coordinates, ranges, snapping, search, the
       * export pipeline - is the part that is thoroughly covered.
       */
      thresholds: {
        lines: 45,
        functions: 52,
        branches: 75,
        statements: 45,
      },
    },
  },
});
