import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export const root = new URL('../', import.meta.url)
export const dataDir = resolve('data')
const children = new Set()
const demoStartupTimeout = 90000
const compiler = [
  '--disable-warning=ExperimentalWarning',
  '--experimental-transform-types',
]

function launch(args, env) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    stdio: 'inherit',
    env,
  })
  children.add(child)
  child.once('exit', () => children.delete(child))
  child.once('error', () => children.delete(child))
  return child
}

async function freePort() {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  )
  return String(port)
}

export async function waitReady(url, child, timeout = 20000) {
  const end = Date.now() + timeout
  let lastResult = 'sin respuesta'
  while (Date.now() < end) {
    if (child && !children.has(child))
      throw new Error(
        `El servicio terminó antes de responder en ${url} (${child.signalCode ?? child.exitCode ?? 'error al iniciar el proceso'}).`,
      )
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(1500),
        redirect: 'error',
      })
      await response.body?.cancel()
      if (response.ok) return
      lastResult = 'HTTP ' + response.status
    } catch (error) {
      lastResult = error.cause?.code ?? error.message
      if (lastResult === 'EACCES' || lastResult === 'EPERM')
        throw new Error(
          `El entorno bloqueó la conexión local a ${url} (${lastResult}).`,
          { cause: error },
        )
    }
    await delay(120)
  }
  throw new Error(
    `El servicio no respondió en ${url} tras ${timeout / 1000} s. Último resultado: ${lastResult}.`,
  )
}

async function stop(childrenToStop) {
  await Promise.all(
    childrenToStop.map(async (child) => {
      if (!children.has(child)) return
      const exit = once(child, 'exit').catch(() => {})
      child.kill()
      await Promise.race([exit, delay(2200, undefined, { ref: false })])
      if (children.has(child)) {
        child.kill('SIGKILL')
        await exit
      }
    }),
  )
}

export async function startStack({
  temporary = false,
  memory = false,
  web = true,
  profile = 'test',
  startupTimeoutMs = temporary ? 20000 : demoStartupTimeout,
} = {}) {
  await mkdir(dataDir, { recursive: true })
  await mkdir(resolve('reports'), { recursive: true })
  const directory = temporary
    ? await mkdtemp(resolve(dataDir, profile + '-'))
    : dataDir
  const owned = []
  const cleanup = async () => {
    await stop([...owned].reverse())
    if (temporary)
      await rm(directory, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 100,
      })
  }
  try {
    const apiPort = temporary
      ? await freePort()
      : (process.env.API_PORT ?? '4300')
    const simPort = temporary
      ? await freePort()
      : (process.env.SIMULATOR_PORT ?? '4301')
    const webPort = temporary
      ? await freePort()
      : (process.env.WEB_PORT ?? '4310')
    const apiUrl = 'http://127.0.0.1:' + apiPort
    const simUrl = 'http://127.0.0.1:' + simPort
    const webUrl = 'http://127.0.0.1:' + webPort
    const provider = temporary
      ? 'http'
      : memory
        ? 'memory'
        : (process.env.NOTIFICATION_PROVIDER ?? 'http')
    const env = {
      ...process.env,
      HOST: '127.0.0.1',
      APP_ENV: temporary ? 'test' : 'demo',
      LAB_MODE: temporary ? 'true' : (process.env.LAB_MODE ?? 'true'),
      NOTIFICATION_PROVIDER: provider,
      NOTIFICATION_REPOSITORY: temporary
        ? 'sqlite'
        : (process.env.NOTIFICATION_REPOSITORY ??
          (memory ? 'memory' : 'sqlite')),
      SQLITE_PATH: temporary
        ? resolve(directory, 'app.sqlite')
        : (process.env.SQLITE_PATH ?? resolve(directory, 'demo.sqlite')),
      SIMULATOR_DB: temporary
        ? resolve(directory, 'provider.sqlite')
        : (process.env.SIMULATOR_DB ?? resolve(directory, 'simulator.sqlite')),
      PROVIDER_URL: simUrl,
      PROVIDER_SCOPE: temporary
        ? profile
        : (process.env.PROVIDER_SCOPE ?? 'demo'),
      API_PORT: apiPort,
      SIMULATOR_PORT: simPort,
      WEB_API_URL: apiUrl,
      ...(temporary
        ? {
            PROVIDER_TIMEOUT_MS: '1500',
            SIMULATOR_LATENCY_MS: '3500',
            MAX_ATTEMPTS: '4',
            AUTO_ATTEMPTS: '2',
            BACKOFF_MS: '50',
            MAX_BACKOFF_MS: '300',
          }
        : {}),
    }
    if (provider === 'http') {
      if (!temporary) console.log('Iniciando simulador en', simUrl)
      const simulator = launch(
        [...compiler, 'apps/provider-simulator/src/index.ts'],
        env,
      )
      owned.push(simulator)
      await waitReady(simUrl + '/health/ready', simulator, startupTimeoutMs)
    }
    if (!temporary) console.log('Iniciando API en', apiUrl)
    const api = launch([...compiler, 'apps/api/src/index.ts'], env)
    owned.push(api)
    await waitReady(apiUrl + '/health/ready', api, startupTimeoutMs)
    if (web) {
      if (!temporary) console.log('Iniciando dashboard en', webUrl)
      const browser = launch(
        [
          'node_modules/vite/bin/vite.js',
          'apps/web',
          '--port',
          webPort,
          '--strictPort',
        ],
        env,
      )
      owned.push(browser)
      await waitReady(webUrl, browser, startupTimeoutMs)
    }
    return {
      apiUrl,
      simUrl,
      webUrl,
      scope: env.PROVIDER_SCOPE,
      close: cleanup,
      exited: Promise.race(owned.map((child) => once(child, 'exit'))),
    }
  } catch (error) {
    await cleanup()
    throw error
  }
}
