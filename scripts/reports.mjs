import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'

export const suites = {
  lint: ['Lint'],
  typecheck: ['TypeScript'],
  coverage: ['Unitarias y cobertura', 'coverage/index.html'],
  architecture: ['Arquitectura'],
  integration: ['Integración y contratos'],
  build: ['Build'],
  api: ['Playwright API', 'api/playwright/index.html', 'api/junit.xml'],
  e2e: ['Playwright Chromium', 'e2e/playwright/index.html', 'e2e/junit.xml'],
  'ui-demo': [
    'Demo UI · camino feliz',
    'ui-demo/playwright/index.html',
    'ui-demo/junit.xml',
  ],
  accessibility: [
    'Playwright y axe',
    'accessibility/playwright/index.html',
    'accessibility/junit.xml',
  ],
  browsers: [
    'Firefox y WebKit',
    'browsers/playwright/index.html',
    'browsers/junit.xml',
  ],
  smoke: ['k6 smoke', 'smoke/index.html'],
  load: ['k6 carga', 'load/index.html'],
  stress: ['k6 estrés', 'stress/index.html'],
  soak: ['k6 duración', 'soak/index.html'],
}
export function escape(value) {
  return String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ],
  )
}
export function html(title, content) {
  return (
    '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    escape(title) +
    '</title><style>body{font:16px system-ui;background:#eef3f9;color:#152641;margin:3rem auto;padding:0 1rem;max-width:1100px}table{border-collapse:collapse;width:100%;background:#fff}td,th{padding:.7rem;border-bottom:1px solid #d4e0ee;text-align:left}a{color:#144aa5}pre{white-space:pre-wrap}small{color:#495977}</style></head><body><h1>' +
    escape(title) +
    '</h1>' +
    content +
    '</body></html>'
  )
}
export async function index(run, target) {
  const folder = dirname(target)
  await mkdir(folder, { recursive: true })
  const rows = Object.entries(suites).map(([key, [label, ...files]]) => {
    const result = run.results[key] ?? { status: 'No ejecutado' }
    const links = files.flatMap((file) => {
      const absolute = resolve('reports', run.id, file)
      if (!existsSync(absolute) || !run.results[key]) return []
      const href = relative(folder, absolute)
        .split(/[\\/]/)
        .map(encodeURIComponent)
        .join('/')
      return [
        '<a href="' +
          escape(href) +
          '">' +
          (file.endsWith('.xml') ? 'JUnit XML' : 'HTML') +
          '</a>',
      ]
    })
    return (
      '<tr><th scope="row">' +
      escape(label) +
      '</th><td>' +
      escape(result.status) +
      '</td><td>' +
      links.join(' · ') +
      '</td><td>' +
      escape(result.note ?? '') +
      '</td></tr>'
    )
  })
  await writeFile(
    target,
    html(
      'Resultados de NotifyQA Lab',
      '<p>Ejecución <strong>' +
        escape(run.id) +
        '</strong><br>Fecha UTC ' +
        escape(run.date) +
        '<br>Commit ' +
        escape(run.commit || 'Sin commit') +
        '<br>Entorno ' +
        escape(run.environment) +
        '</p><table><thead><tr><th>Suite</th><th>Resultado</th><th>Enlaces</th><th>Detalle</th></tr></thead><tbody>' +
        rows.join('') +
        '</tbody></table>',
    ),
  )
}
export async function save(run, latest = true) {
  const target = resolve('reports', run.id, 'index.html')
  await index(run, target)
  await writeFile(
    resolve('reports', run.id, 'run.json'),
    JSON.stringify(run, null, 2),
  )
  if (latest) {
    await index(run, resolve('reports/latest/index.html'))
    await writeFile(
      resolve('reports/latest/run.json'),
      JSON.stringify(run, null, 2),
    )
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const latest = resolve('reports/latest/index.html')
  if (!existsSync(resolve('reports/latest/run.json')))
    throw new Error('Ejecute primero npm run test:all o una suite con índice.')
  const run = JSON.parse(
    await readFile(resolve('reports/latest/run.json'), 'utf8'),
  )
  await save(run)
  console.log(latest)
  if (process.argv.includes('--open')) {
    const url = pathToFileURL(latest).href
    const [command, args] =
      process.platform === 'win32'
        ? ['explorer.exe', [url]]
        : process.platform === 'darwin'
          ? ['open', [url]]
          : ['xdg-open', [url]]
    const proc = spawn(command, args, { detached: true, stdio: 'ignore' })
    proc.on('error', console.error)
    proc.unref()
  }
}
