import { defineConfig } from '@playwright/test';
export default defineConfig({
  testMatch: '**/*.spec.js',
  timeout: 180000,
  outputDir: './test-results',
  use: {
    baseURL: process.env.QL_TEST_URL,
    launchOptions: { executablePath: process.env.QL_CHROME },
  },
});
