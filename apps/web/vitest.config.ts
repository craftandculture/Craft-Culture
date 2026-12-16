import path from 'path';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/*
  Tests must never reach the production database. Whatever DB_URL the shell
  or an env file carries, it is replaced by an unroutable value unless a
  dedicated TEST_DB_URL is given. (vitest.config.mts, which loads .env.local,
  applies the same guard.)
*/
// eslint-disable-next-line turbo/no-undeclared-env-vars
process.env.DB_URL = process.env.TEST_DB_URL || 'postgres://invalid:invalid@127.0.0.1:1/vitest_no_database';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['**/*.{test,spec}.{ts,tsx}'],
    exclude: ['node_modules', '.next', 'dist'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      include: [
        'src/**/*.{ts,tsx}',
        '!src/**/*.d.ts',
        '!src/**/*.stories.tsx',
        '!src/test/**',
      ],
      exclude: [
        'src/**/*.test.{ts,tsx}',
        'src/**/*.spec.{ts,tsx}',
        'src/app/**/layout.tsx',
        'src/app/**/page.tsx',
        'src/app/api/**',
        'src/database/schema.ts',
        'src/lib/better-auth/**',
        'src/trigger/**',
      ],
      thresholds: {
        lines: 70,
        functions: 70,
        branches: 70,
        statements: 70,
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
