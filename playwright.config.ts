import { defineConfig, devices } from '@playwright/test';

// Tests start their own copy of the app on a separate port, so they never talk to a
// developer's `npm start` instance by accident.
const PORT = Number(process.env.TEST_PORT ?? 3100);

export default defineConfig({
  testDir: './tests',
  // All tests share one SQLite file and reset it before each test, so they must run one at a time.
  fullyParallel: false,
  workers: 1,
  // No retries: the suite is deterministic by design, and a retry would hide flakiness instead of exposing it.
  retries: 0,
  forbidOnly: !!process.env.CI,
  // In CI, also annotate failures in the GitHub UI and write JSON for the job summary (scripts/ci-summary.js).
  reporter: process.env.CI
    ? [['list'], ['github'], ['html', { open: 'never' }], ['json', { outputFile: 'reports/results.json' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'helpers', testDir: './tests/support' },
    { name: 'api', testDir: './tests/api' },
    { name: 'ui', testDir: './tests/ui', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'node server.js',
    env: { PORT: String(PORT) },
    url: `http://localhost:${PORT}/api/towers`,
    reuseExistingServer: false,
    // The API-08 tests send bad requests on purpose, and the app prints a stack trace for each.
    // Hide that output; if the app fails to start, Playwright still reports it. Use `npm start` to debug.
    stdout: 'ignore',
    stderr: 'ignore',
  },
});
