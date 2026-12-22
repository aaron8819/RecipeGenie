import { defineConfig } from '@playwright/test'
import config from './playwright.config'
import { integrationInputs } from './tests/connection'
const baseURL = 'http://127.0.0.1:3107'
const { key } = integrationInputs(process.env)
export default defineConfig({
  ...config,
  testMatch: '**/*.integration.ts',
  use: { baseURL, trace: 'off', screenshot: 'off', video: 'off' },
  webServer: {
    command: 'node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3107',
    url: baseURL + '/recipes',
    reuseExistingServer: false,
    env: {
      RG_V2_SOURCE: process.env.RG_V2_WRITE_OWNERS ? 'local' : 'local-readonly',
      RG_V2_LOCAL_KEY: key,
      NODE_OPTIONS: '',
      RG_V2_TEST_PASSWORD_A: '',
      RG_V2_TEST_PASSWORD_B: '',
    },
  },
})
