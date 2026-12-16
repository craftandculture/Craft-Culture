import dotenv from 'dotenv';
import tsconfigPaths from 'vite-tsconfig-paths';
import { defineConfig } from 'vitest/config';

dotenv.config({ path: '.env.local' });

/*
  .env.local holds the production database URL. Tests must never reach it:
  DB_URL is forced to an unroutable value unless a dedicated TEST_DB_URL is
  given, so a test that imports the DB client fails fast instead of writing
  to live data.
*/
// eslint-disable-next-line turbo/no-undeclared-env-vars
process.env.DB_URL = process.env.TEST_DB_URL || 'postgres://invalid:invalid@127.0.0.1:1/vitest_no_database';

export default defineConfig(() => {
  return {
    plugins: [tsconfigPaths()],
    test: {
      pool: 'forks',
      poolOptions: {
        forks: {
          singleFork: true,
        },
      },
      maxConcurrency: 10,
    },
  };
});
