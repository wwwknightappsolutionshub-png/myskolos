import { defineConfig } from '@playwright/test';

/**
 * Multi-host browser E2E. Must be launched via `pnpm run test:e2e:browser`
 * which provisions tenants, starts services, and sets PLAYWRIGHT_CREDENTIALS_FILE.
 *
 * Host resolver maps synthetic *.test.localhost → 127.0.0.1 so Windows Node/CI
 * without RFC 6761 localhost resolution still reaches the local Next server.
 * Cookies remain host-only (no shared parent domain).
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  // A stuck page used to burn the full test budget, then the suite kept going.
  // Stop after a few failures. A single click or navigation must fail in 30s,
  // not sit until the 2-minute test limit.
  maxFailures: 3,
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  reporter: [['list']],
  use: {
    actionTimeout: 30_000,
    navigationTimeout: 30_000,
    trace: 'retain-on-failure',
    ignoreHTTPSErrors: false,
    launchOptions: {
      args: [
        '--host-resolver-rules=MAP school-a.test.localhost 127.0.0.1, MAP school-b.test.localhost 127.0.0.1, MAP school-suspended.test.localhost 127.0.0.1, MAP accept-a.lab.localhost 127.0.0.1, MAP accept-b.lab.localhost 127.0.0.1, MAP *.test.localhost 127.0.0.1, MAP *.lab.localhost 127.0.0.1',
      ],
    },
  },
  // No webServer here — scripts/browser-e2e.mjs owns process lifecycle.
});
