import { defineConfig } from '@playwright/test'
import config from './playwright.config'
const baseURL = 'http://127.0.0.1:3107'
export default defineConfig({
  ...config,
  testMatch: '**/*.auth.ts',
  use: { baseURL },
  webServer: {
    command:
      'node --import ./tests/mock-auth.mjs node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3107',
    url: baseURL + '/recipes',
    reuseExistingServer: false,
    env: { RG_V2_SOURCE: 'local', RG_V2_LOCAL_KEY: 'sb_publishable_mock' },
  },
})
