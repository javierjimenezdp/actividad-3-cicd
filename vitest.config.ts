import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: {
    include: ['tests/{unit,integration,architecture}/**/*.test.ts'],
    testTimeout: 15000,
    coverage: {
      provider: 'v8',
      include: ['packages/core/src/{domain,application}/*.ts'],
      reporter: ['text', 'html'],
      reportsDirectory:
        process.env.NOTIFYQA_COVERAGE_DIR ?? 'reports/standalone/coverage',
      thresholds: { statements: 88, branches: 78, functions: 90, lines: 88 },
    },
  },
})
