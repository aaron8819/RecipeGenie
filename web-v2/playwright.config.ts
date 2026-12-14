import { defineConfig } from '@playwright/test'
const baseURL = 'http://127.0.0.1:3261'
export default defineConfig({
  testDir: 'tests',
  workers: 1,
  use: { baseURL },
  webServer: {
    command: 'node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3261',
    url: baseURL + '/recipes',
    reuseExistingServer: false,
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium', channel: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
})
