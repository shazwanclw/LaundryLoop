import { defineConfig } from '@playwright/test'

const url = 'http://127.0.0.1:4173'
/** Most tests start inside the app. The account below sees every shop of its owner. */
export const loggedIn = (origin: string, account: object = { kind: 'owner', username: 'group' }) => ({
  cookies: [],
  origins: [{ origin, localStorage: [{ name: 'laundryloop-account', value: JSON.stringify({ account, registered: {} }) }] }],
})
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  use: { baseURL: url, browserName: 'chromium', trace: 'retain-on-failure', storageState: loggedIn(url) },
  workers: 2,
  timeout: 30_000,
  webServer: { command: 'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort', env: { VITE_LAUNDRYLOOP_LOCAL_DEMO: '1' }, url, reuseExistingServer: false, timeout: 45_000 },
})
