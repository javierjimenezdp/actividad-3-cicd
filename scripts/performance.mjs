import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { escape, html } from './reports.mjs'
import { startStack } from './stack.mjs'
import { execute, newRun, runCommand } from './runner.mjs'

const profiles = ['smoke', 'load', 'stress', 'soak']
function target(value) {
  const url = new URL(value)
  const local = ['127.0.0.1', 'localhost', '[::1]', 'api'].includes(
    url.hostname,
  )
  if (
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    !['http:', 'https:'].includes(url.protocol) ||
    (!local && process.env.K6_ALLOW_EXTERNAL !== '1')
  ) {
    throw new Error('Destino k6 inválido o sin autorización explícita.')
  }
  return url.origin
}
export async function runPerformance(run, profile) {
  if (!profiles.includes(profile)) throw new Error('Perfil desconocido.')
  const vendored = resolve('data/tools/k6-v2.1.0-windows-amd64/k6.exe')
  const binary = process.env.K6_BIN ?? (existsSync(vendored) ? vendored : 'k6')
  try {
    await runCommand(binary, ['version'])
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    throw Object.assign(new Error('Instale k6 v2.1.0 o indique K6_BIN.'), {
      code: 'K6_UNAVAILABLE',
    })
  }

  const configured = process.env.K6_TARGET
    ? target(process.env.K6_TARGET)
    : null
  const stack = configured
    ? null
    : await startStack({
        temporary: true,
        web: false,
        profile: 'perf-' + profile,
      })
  const folder = resolve('reports', run.id, profile)
  const summary = join(folder, 'summary.json')
  let error
  try {
    await mkdir(folder, { recursive: true })
    await runCommand(
      binary,
      ['run', '--no-usage-report', 'performance/notifications.ts'],
      {
        ...process.env,
        K6_PROFILE: profile,
        K6_TARGET: configured ?? stack.apiUrl,
        K6_RUN_ID: process.env.K6_RUN_ID ?? run.id,
        K6_SUMMARY_FILE: summary,
      },
    )
  } catch (failure) {
    error = failure
  } finally {
    await stack?.close()
  }
  if (existsSync(summary)) {
    const raw = JSON.parse(await readFile(summary, 'utf8'))
    const metrics = Object.entries(raw.metrics ?? {}).map(([name, metric]) => {
      const values = Object.entries(metric.values ?? {})
        .map(
          ([key, value]) =>
            escape(key) +
            ' ' +
            escape(
              typeof value === 'number' ? Number(value.toFixed(3)) : value,
            ),
        )
        .join(' · ')
      const limits = Object.entries(metric.thresholds ?? {})
        .map(
          ([key, result]) =>
            escape(key) + ' ' + (result.ok ? 'Aprobado' : 'Fallido'),
        )
        .join(' · ')
      return (
        '<tr><th scope="row">' +
        escape(name) +
        '</th><td>' +
        values +
        '</td><td>' +
        limits +
        '</td></tr>'
      )
    })
    await writeFile(
      join(folder, 'index.html'),
      html(
        'Resultados de k6 · ' + profile,
        '<p>Ejecución ' +
          escape(run.id) +
          '. Resultado ' +
          (error ? 'Fallido' : 'Aprobado') +
          '</p><p><a href="summary.json">Resumen JSON</a></p><table><thead><tr><th>Métrica</th><th>Valores</th><th>Umbrales</th></tr></thead><tbody>' +
          metrics.join('') +
          '</tbody></table>',
      ),
    )
  }
  if (error) throw error
  if (!existsSync(summary))
    throw new Error('k6 terminó sin escribir el resumen.')
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const profile = process.argv[2]
  if (!profiles.includes(profile))
    throw new Error('Perfil esperado: smoke, load, stress o soak.')
  const run = newRun()
  if (!(await execute(run, profile, () => runPerformance(run, profile))))
    process.exitCode = 1
}
