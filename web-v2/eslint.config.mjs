import { defineConfig, globalIgnores } from 'eslint/config'
import next from 'eslint-config-next/core-web-vitals'
import typescript from 'eslint-config-next/typescript'
export default defineConfig([
  ...next,
  ...typescript,
  globalIgnores(['.next/**', 'next-env.d.ts', 'playwright-report/**', 'test-results/**']),
  {
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: ['../**/web/**', '../**/prototype/**', '**/node_modules/**'] },
      ],
    },
  },
  {
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: ['react', 'next', 'next/*', '@/app/*', '@/features/*', '@/fixtures/*', '../*'],
        },
      ],
    },
  },
])
