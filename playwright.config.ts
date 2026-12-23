import { defineConfig } from '@playwright/test'

// Serve the prebuilt client with the local Lean process used by npm start.
export default defineConfig({
  testDir: './playwright',
  workers: 1,
  timeout: 60000,
  expect: { timeout: 10000 },
  use: {
    baseURL: 'http://127.0.0.1:4177',
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command: 'node server/index.mjs',
    env: { NODE_ENV: 'development', PORT: '4177' },
    url: 'http://127.0.0.1:4177/health',
  },
})
