import { defineConfig, devices } from '@playwright/test'

const reportDir = process.env.NOTIFYQA_REPORT_DIR ?? 'reports/standalone'
const uiDemo = process.env.NOTIFYQA_UI_DEMO === '1'
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: process.env.CI ? 2 : 3,
  reporter: [
    ['list'],
    ['html', { outputFolder: reportDir + '/playwright', open: 'never' }],
    ['junit', { outputFile: reportDir + '/junit.xml' }],
  ],
  outputDir: reportDir + '/artifacts',
  use: {
    baseURL: process.env.NOTIFYQA_WEB_URL ?? 'http://127.0.0.1:4310',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'api',
      testMatch: '**/api/**/*.spec.ts',
      use: { baseURL: process.env.NOTIFYQA_API_URL ?? 'http://127.0.0.1:4300' },
    },
    {
      name: 'chromium',
      testMatch: '**/e2e/**/*.spec.ts',
      ...(uiDemo ? { timeout: 60000 } : {}),
      use: {
        ...devices['Desktop Chrome'],
        ...(uiDemo
          ? {
              headless: false,
              launchOptions: { slowMo: 600 },
              trace: 'on',
              video: { mode: 'on', size: { width: 1280, height: 900 } },
              viewport: { width: 1280, height: 900 },
            }
          : {}),
      },
    },
    {
      name: 'accessibility',
      testMatch: '**/accessibility/**/*.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      testMatch: '**/e2e/**/*.spec.ts',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      testMatch: '**/e2e/**/*.spec.ts',
      use: { ...devices['Desktop Safari'] },
    },
  ],
})
