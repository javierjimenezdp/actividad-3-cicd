import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { startStack } from './stack.mjs'
import { execute, newRun, runCommand } from './runner.mjs'
import { runPerformance } from './performance.mjs'

const vitest = 'node_modules/vitest/vitest.mjs'
const playwright = 'node_modules/@playwright/test/cli.js'
const projects = {
  api: ['api'],
  e2e: ['chromium'],
  'ui-demo': ['chromium'],
  accessibility: ['accessibility'],
  browsers: ['firefox', 'webkit'],
}
const commands = {
  lint: ['node_modules/eslint/bin/eslint.js', '.'],
  typecheck: ['node_modules/typescript/bin/tsc', '--noEmit'],
  build: ['node_modules/vite/bin/vite.js', 'build', 'apps/web'],
  coverage: [vitest, 'run', 'tests/unit', '--coverage'],
  architecture: [vitest, 'run', 'tests/architecture'],
  integration: [vitest, 'run', 'tests/integration'],
}
async function suite(run, name, recording = false) {
  const folder = resolve('reports', run.id)
  const browsers = resolve('data/playwright')
  const env = {
    ...process.env,
    ...(existsSync(browsers) && !process.env.PLAYWRIGHT_BROWSERS_PATH
      ? { PLAYWRIGHT_BROWSERS_PATH: browsers }
      : {}),
  }
  if (projects[name]) {
    const stack = await startStack({
      temporary: true,
      web: name !== 'api',
      startupTimeoutMs: recording ? 90000 : undefined,
    })
    try {
      await runCommand(
        process.execPath,
        [
          playwright,
          'test',
          ...projects[name].map((project) => '--project=' + project),
          ...(name === 'ui-demo' ? ['--grep=@happy-path', '--workers=1'] : []),
          ...(recording && name === 'e2e' ? ['--headed', '--workers=1'] : []),
        ],
        {
          ...env,
          NOTIFYQA_API_URL: stack.apiUrl,
          NOTIFYQA_WEB_URL: stack.webUrl,
          NOTIFYQA_REPORT_DIR: resolve(folder, name),
          NOTIFYQA_UI_DEMO: name === 'ui-demo' ? '1' : '0',
        },
      )
    } finally {
      await stack.close()
    }
  } else {
    if (!commands[name]) throw new Error('Suite desconocida: ' + name)
    await runCommand(process.execPath, commands[name], {
      ...env,
      NOTIFYQA_COVERAGE_DIR: resolve(folder, 'coverage'),
    })
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const mode = process.argv
    .slice(2)
    .find((argument) => !argument.startsWith('--'))
  const run = newRun()
  await mkdir(resolve('reports', run.id), { recursive: true })
  const names =
    mode === 'qa'
      ? ['api', 'e2e']
      : mode
        ? [mode]
        : [
            'lint',
            'typecheck',
            'coverage',
            'architecture',
            'integration',
            'build',
            'api',
            'e2e',
            'accessibility',
          ]
  for (const name of names) {
    if (mode === 'qa')
      console.log(
        name === 'api'
          ? '\n=== QA API ==='
          : '\n=== QA UI · Chromium visible ===',
      )
    await execute(run, name, () => suite(run, name, mode === 'qa'))
  }
  if (!mode && !process.argv.includes('--skip-smoke')) {
    await execute(run, 'smoke', () => runPerformance(run, 'smoke'))
  }
  console.log('Índice:', resolve('reports', run.id, 'index.html'))
  if (
    Object.values(run.results).some(
      (result) =>
        result.status === 'Fallido' || (mode && result.status === 'Omitido'),
    )
  )
    process.exitCode = 1
}
