import { fileURLToPath } from 'node:url'
const config = {
  outputFileTracingRoot: fileURLToPath(new URL('.', import.meta.url)),
  devIndicators: false,
  poweredByHeader: false,
}
export default config
