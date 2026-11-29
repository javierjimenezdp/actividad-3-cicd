import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  infoSchema,
  notificationSchema,
  simulationLog,
} from '@notifyqa/contracts'
import type { Scenario } from '@notifyqa/contracts'
import { compose } from '../apps/api/src/composition.ts'
import { parseConfig } from '../apps/api/src/config.ts'
import { createSimulator } from '../apps/provider-simulator/src/server.ts'

const simulator = createSimulator({ lab: true, latency: 3500 })
let api: ReturnType<typeof compose> | undefined
try {
  const providerUrl = await simulator.listen({ host: '127.0.0.1', port: 0 })
  const config = parseConfig({
    APP_ENV: 'demo',
    LAB_MODE: 'true',
    SQLITE_PATH: ':memory:',
    PROVIDER_URL: providerUrl,
    PROVIDER_TIMEOUT_MS: '1500',
  })
  api = compose(config)
  let apiUrl = await api.listen({ host: '127.0.0.1', port: 0 })

  async function call(path: string, options?: RequestInit) {
    const response = await fetch(apiUrl + path, {
      ...options,
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    assert.ok(
      response.ok,
      `La API respondió HTTP ${response.status} en ${path}`,
    )
    return (await response.json()) as unknown
  }

  async function send(key: string, subject: string) {
    return notificationSchema.parse(
      await call('/api/notifications', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': key },
        body: JSON.stringify({
          recipient: 'qa@example.test',
          subject,
          message: 'Aviso de prueba de NotifyQA Lab.',
        }),
      }),
    )
  }

  async function selectScenario(key: string, scenario: Scenario) {
    await call('/api/lab/scenarios/' + key, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scenario }),
    })
  }

  const key = randomUUID()
  console.log('\n1. Envío normal')
  const normal = await send(key + '-normal', 'Envío normal')
  assert.equal(normal.state, 'accepted')
  assert.equal(normal.attempts.length, 1)
  console.log('   Aceptada en 1 intento.')

  console.log('\n2. El proveedor acepta, pero retrasa su respuesta')
  await selectScenario(key, 'lost_response')
  const uncertain = await send(key, 'Timeout después de aceptar')
  assert.equal(uncertain.state, 'unknown')
  const ledgerPath = '/api/lab/log?key=' + key
  const before = simulationLog.parse(await call(ledgerPath))
  assert.equal(before.requests, 1)
  assert.equal(before.accepted, 1)
  console.log('   Resultado desconocido para la aplicación.')
  console.log(
    `   Registro del proveedor: ${before.requests} envío, ${before.accepted} aceptación.`,
  )

  console.log('\n3. Consultar por la misma clave')
  const resolved = notificationSchema.parse(
    await call('/api/notifications/' + uncertain.id + '/retry', {
      method: 'POST',
    }),
  )
  assert.equal(resolved.state, 'accepted')
  assert.deepEqual(
    resolved.attempts.map((attempt) => attempt.resolution),
    ['send', 'lookup'],
  )
  const after = simulationLog.parse(await call(ledgerPath))
  assert.equal(after.requests, 1)
  assert.equal(after.accepted, 1)
  console.log('   Aceptada. Historial: envío → consulta al proveedor.')
  console.log(
    `   Registro final: ${after.requests} envío, ${after.accepted} aceptación.`,
  )

  console.log(
    '\n4. Dos respuestas del proveedor que requieren decisiones distintas',
  )
  await selectScenario(key + '-reject', 'reject')
  const rejected = await send(key + '-reject', 'Rechazo permanente')
  assert.equal(rejected.state, 'rejected')
  assert.equal(rejected.canRetry, false)
  console.log('   Rechazo permanente: reintento bloqueado.')
  await selectScenario(key + '-contract', 'invalid_contract')
  const invalid = await send(key + '-contract', 'Respuesta incompatible')
  assert.equal(invalid.state, 'unknown')
  assert.deepEqual(invalid.attempts[0]?.outcome, {
    state: 'unknown',
    code: 'PROVIDER_CONTRACT',
  })
  console.log(
    '   Respuesta incompatible: aceptación sin confirmar (PROVIDER_CONTRACT).',
  )

  console.log('\n5. Repetir el flujo con el proveedor en memoria')
  await api.close()
  api = undefined
  api = compose({ ...config, NOTIFICATION_PROVIDER: 'memory' })
  apiUrl = await api.listen({ host: '127.0.0.1', port: 0 })
  const info = infoSchema.parse(await call('/api/info'))
  assert.equal(info.provider, 'memory')
  const memory = await send(key + '-memory', 'Envío con proveedor en memoria')
  assert.equal(memory.state, 'accepted')
  const outcome = memory.attempts[0]?.outcome
  assert.ok(outcome?.state === 'accepted')
  assert.match(outcome.reference, /^mem-/)
  console.log(
    `   Proveedor: memoria. Aceptada con referencia ${outcome.reference}.\n`,
  )
} finally {
  await Promise.all([api?.close(), simulator.close()])
}
