import { defineConfig } from '@playwright/test'
import config from './playwright.config'
const baseURL = 'http://127.0.0.1:3107'
export default defineConfig({
  ...config,
  testMatch: '**/*.rehearsal.ts',
  timeout: 60000,
  use: { baseURL, trace: 'off', video: 'off', screenshot: 'off' },
  webServer: {
    command:
      'node --import ./tests/mock-hosted.mjs node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3107',
    url: baseURL + '/recipes',
    reuseExistingServer: false,
    env: {
      RG_V2_SOURCE: 'local-readonly',
      RG_V2_LOCAL_KEY: 'sb_publishable_rehearsal',
      RG_V2_WRITE_OWNERS: '',
      NODE_OPTIONS: '',
    },
  },
})
