import { defineConfig, devices } from '@playwright/test'

// The installer opens local HTML files. It needs neither a CMS server nor a seeded database.
export default defineConfig({
  testDir: './tests/e2e',
  testMatch: 'installer.e2e.spec.ts',
  forbidOnly: !!process.env.CI,
  use: { ...devices['Desktop Chrome'], channel: 'chromium' },
})
