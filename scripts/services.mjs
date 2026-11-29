import { randomUUID } from 'node:crypto'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { dataDir, startStack, waitReady } from './stack.mjs'

const mode = process.argv[2]
const lock = resolve(dataDir, 'demo-control.json')
async function control() {
  try {
    return JSON.parse(await readFile(lock, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}
if (mode === 'ready') {
  const active = await control()
  if (!active) throw new Error('No se encontró una demostración activa.')
  await Promise.all([
    waitReady(active.api + '/health/ready'),
    waitReady(active.web),
    ...(active.sim ? [waitReady(active.sim + '/health/ready')] : []),
  ])
  console.log('Readiness verificado.')
} else if (mode === 'stop') {
  const active = await control()
  if (active) {
    const response = await fetch('http://127.0.0.1:' + active.port, {
      method: 'POST',
      redirect: 'error',
      headers: { authorization: active.token },
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw new Error('No se pudo detener la demostración.')
  }
} else if (mode === 'clean') {
  if (await control())
    throw new Error('Detenga la demostración antes de limpiar los datos.')
  for (const base of ['demo.sqlite', 'simulator.sqlite']) {
    for (const suffix of ['', '-wal', '-shm']) {
      await unlink(resolve(dataDir, base + suffix)).catch((error) => {
        if (error.code !== 'ENOENT') throw error
      })
    }
  }
  console.log('Se limpiaron las bases predeterminadas de la demo.')
} else if (mode === 'demo' || mode === 'memory') {
  if (process.env.NOTIFYQA_ENV_FILE === '1') process.loadEnvFile('.env')
  await mkdir(dataDir, { recursive: true })
  const token = randomUUID()
  let finish
  const ending = new Promise((resolve) => {
    finish = resolve
  })
  const server = createServer((request, response) => {
    if (request.method !== 'POST' || request.headers.authorization !== token) {
      response.writeHead(404).end()
      return
    }
    finish(response)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  let stack
  let ownsLock = false
  let response
  try {
    await writeFile(
      lock,
      JSON.stringify({ port: server.address().port, token }),
      { flag: 'wx', mode: 0o600 },
    )
    ownsLock = true
    for (const signal of ['SIGINT', 'SIGTERM'])
      process.once(signal, () => finish())
    stack = await startStack({ memory: mode === 'memory' })
    const active = {
      port: server.address().port,
      token,
      api: stack.apiUrl,
      web: stack.webUrl,
      sim:
        mode === 'memory' || process.env.NOTIFICATION_PROVIDER === 'memory'
          ? null
          : stack.simUrl,
    }
    await writeFile(lock, JSON.stringify(active), { mode: 0o600 })
    console.log('Dashboard', stack.webUrl)
    response = await Promise.race([
      ending,
      stack.exited.then(() => {
        throw new Error('Se cerró un servicio del laboratorio.')
      }),
    ])
  } catch (error) {
    if (ownsLock || error.code !== 'EEXIST') throw error
    const active = await control()
    if (active?.web) {
      console.error('La demo ya tiene un arranque registrado en ' + active.web)
      console.error(
        'Abre ese enlace. Si no carga, comprueba con npm run ready.',
      )
    } else {
      console.error(
        'La demo está iniciando o cerrando en otra terminal. Espera a que termine antes de volver a ejecutar npm run dev.',
      )
    }
    process.exitCode = 1
  } finally {
    await stack?.close()
    if (ownsLock) await unlink(lock)
    response?.writeHead(204).end()
    server.close()
  }
} else {
  throw new Error('Modo esperado: demo, memory, ready, stop o clean.')
}
