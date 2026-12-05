import { defineConfig } from '@playwright/test'

const url = 'http://127.0.0.1:4173'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  use: { baseURL: url, browserName: 'chromium', trace: 'retain-on-failure' },
  workers: 2,
  timeout: 30_000,
  webServer: { command: 'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort', env: { VITE_LAUNDRYLOOP_LOCAL_DEMO: '1' }, url, reuseExistingServer: false, timeout: 45_000 },
})
