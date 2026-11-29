import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import Fastify from 'fastify'
import {
  keySchema,
  payloadSchema,
  scenarioRequest,
  scopeSchema,
  simulationLog,
} from '@notifyqa/contracts'
import type { Scenario } from '@notifyqa/contracts'

export function createSimulator({
  lab = false,
  latency = 1600,
  path = ':memory:',
} = {}) {
  const server = Fastify()
  const db = new DatabaseSync(path, { timeout: 5000 })
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS scenarios (scope TEXT, key TEXT, scenario TEXT, PRIMARY KEY(scope,key));
    CREATE TABLE IF NOT EXISTS requests (sequence INTEGER PRIMARY KEY, scope TEXT, key TEXT, scenario TEXT);
    CREATE TABLE IF NOT EXISTS accepted (scope TEXT, key TEXT, reference TEXT, payload TEXT, PRIMARY KEY(scope,key));
    CREATE INDEX IF NOT EXISTS requests_scope_key ON requests (scope, key);
  `)
  server.addHook('onClose', async () => db.close())

  function error(code: string, message: string) {
    return { code, message }
  }

  function scopeOf(headers: Record<string, unknown>) {
    return scopeSchema.safeParse(headers['x-lab-scope'] ?? 'default')
  }

  const read = db.prepare(
    'SELECT reference, payload FROM accepted WHERE scope = ? AND key = ?',
  )
  server.get('/health/ready', async () => ({ status: 'ready' }))
  server.post('/provider/notifications', async (request, reply) => {
    const key = keySchema.safeParse(request.headers['idempotency-key'])
    const scope = scopeOf(request.headers)
    const payload = payloadSchema.safeParse(request.body)
    if (!key.success || !scope.success || !payload.success) {
      return reply.code(400).send(error('PROVIDER_INPUT', 'Solicitud inválida'))
    }
    const address = [scope.data, key.data] as const
    const scenario = (db
      .prepare('SELECT scenario FROM scenarios WHERE scope = ? AND key = ?')
      .get(...address)?.scenario ?? 'accept') as Scenario
    db.prepare(
      'INSERT INTO requests (scope, key, scenario) VALUES (?, ?, ?)',
    ).run(...address, scenario)
    const document = JSON.stringify(payload.data)
    const existing = read.get(...address)
    if (existing) {
      if (existing.payload !== document)
        return reply
          .code(409)
          .send(error('PROVIDER_CONFLICT', 'Clave reutilizada'))
      return { reference: existing.reference }
    }

    if (scenario === 'reject')
      return reply
        .code(422)
        .send(error('PROVIDER_REJECTED', 'Datos rechazados'))
    if (scenario === 'rate_limit')
      return reply
        .header('retry-after', '1')
        .code(429)
        .send(error('RATE_LIMIT', 'Espere antes de enviar'))
    if (scenario === 'slow_before') {
      await delay(latency)
      return reply
        .code(500)
        .send(error('BEFORE_PROCESSING', 'No se procesó la solicitud'))
    }
    const count = db
      .prepare(
        'SELECT count(*) AS n FROM requests WHERE scope = ? AND key = ? AND scenario = ?',
      )
      .get(...address, 'recover')?.n
    if (
      scenario === 'server_error' ||
      (scenario === 'recover' && count === 1)
    ) {
      return reply
        .code(500)
        .send(error('BEFORE_PROCESSING', 'Fallo previo a la aceptación'))
    }
    if (scenario === 'invalid_contract')
      return reply.code(201).send({ receipt: 42 })

    const reference = randomUUID()
    db.prepare(
      'INSERT INTO accepted VALUES (?, ?, ?, ?) ON CONFLICT(scope,key) DO NOTHING',
    ).run(...address, reference, document)
    const accepted = read.get(...address)!
    if (accepted.payload !== document)
      return reply
        .code(409)
        .send(error('PROVIDER_CONFLICT', 'Clave reutilizada'))
    if (scenario === 'lost_response') await delay(latency)
    return reply.code(201).send({ reference: accepted.reference })
  })
  server.get<{ Params: { key: string } }>(
    '/provider/notifications/:key',
    async (request, reply) => {
      const scope = scopeOf(request.headers)
      const key = keySchema.safeParse(request.params.key)
      if (!scope.success || !key.success)
        return reply
          .code(400)
          .send(error('PROVIDER_INPUT', 'Clave o ámbito inválido'))
      const row = read.get(scope.data, key.data)
      if (!row)
        return reply
          .code(404)
          .send(error('NO_PROVIDER_RECORD', 'Sin registro de aceptación'))
      return { reference: row.reference }
    },
  )
  if (lab) {
    server.put<{ Params: { key: string } }>(
      '/lab/scenarios/:key',
      async (request, reply) => {
        const scope = scopeOf(request.headers)
        const key = keySchema.safeParse(request.params.key)
        const scenario = scenarioRequest.safeParse(request.body)
        if (!scope.success || !key.success || !scenario.success) {
          return reply
            .code(400)
            .send(error('INVALID_SCENARIO', 'Escenario inválido'))
        }
        db.prepare(
          'INSERT INTO scenarios VALUES (?, ?, ?) ON CONFLICT(scope,key) DO UPDATE SET scenario=excluded.scenario',
        ).run(scope.data, key.data, scenario.data.scenario)
        return scenario.data
      },
    )
    server.get<{ Querystring: { key?: string } }>(
      '/lab/log',
      async (request, reply) => {
        const scope = scopeOf(request.headers)
        const key = keySchema.optional().safeParse(request.query.key)
        if (!scope.success || !key.success)
          return reply
            .code(400)
            .send(error('PROVIDER_INPUT', 'Clave o ámbito inválido'))
        const args = [scope.data, key.data ?? null, key.data ?? null]
        const where = 'WHERE scope = ? AND (? IS NULL OR key = ?)'
        const requests = db
          .prepare(`SELECT count(*) AS n FROM requests ${where}`)
          .get(...args)
        const accepted = db
          .prepare(`SELECT count(*) AS n FROM accepted ${where}`)
          .get(...args)
        const entries = db
          .prepare(
            `SELECT key, scenario, sequence FROM requests ${where} ORDER BY sequence DESC LIMIT 200`,
          )
          .all(...args)
        return simulationLog.parse({
          requests: requests?.n,
          accepted: accepted?.n,
          entries,
        })
      },
    )
    server.delete('/lab/data', async (request, reply) => {
      const scope = scopeSchema.safeParse(request.headers['x-lab-scope'])
      if (!scope.success)
        return reply
          .code(400)
          .send(error('PROVIDER_INPUT', 'Indique el ámbito'))
      db.exec('BEGIN IMMEDIATE')
      try {
        for (const table of ['requests', 'scenarios', 'accepted']) {
          db.prepare('DELETE FROM ' + table + ' WHERE scope = ?').run(
            scope.data,
          )
        }
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      return reply.code(204).send()
    })
  }
  return server
}
