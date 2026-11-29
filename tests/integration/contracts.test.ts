import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { HttpProvider, retryAfter } from '@notifyqa/adapters/http'
import {
  notificationSchema,
  providerAccepted,
  providerError,
} from '@notifyqa/contracts'
import { createSimulator } from '../../apps/provider-simulator/src/server.ts'
import { compose } from '../../apps/api/src/composition.ts'
import { parseConfig } from '../../apps/api/src/config.ts'

const data = { recipient: 'qa@example.test', subject: 'Aviso', message: 'Hola' }
const key = () => randomUUID()
const headers = (id: string) => ({
  'x-lab-scope': 'integration',
  'idempotency-key': id,
})
const simulator = createSimulator({ lab: true, latency: 700 })
let origin: string
let adapter: HttpProvider

beforeAll(async () => {
  origin = await simulator.listen({ port: 0, host: '127.0.0.1' })
  adapter = new HttpProvider(origin, 'integration', 340)
})
afterAll(() => simulator.close())

async function configure(id: string, scenario: string) {
  const result = await simulator.inject({
    method: 'PUT',
    url: '/lab/scenarios/' + id,
    headers: headers(id),
    payload: { scenario },
  })
  expect(result.statusCode).toBe(200)
}

describe('contrato HTTP del simulador y adaptación', () => {
  it('conserva el ledger al reiniciar y traduce una caída de red real', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'notifyqa-ledger-'))
    const path = join(directory, 'provider.sqlite')
    const initial = createSimulator({ path })
    let initialClosed = false
    let reopened: ReturnType<typeof createSimulator> | undefined
    const id = key()
    try {
      const address = await initial.listen({ host: '127.0.0.1', port: 0 })
      const client = new HttpProvider(address, 'persisted', 500)
      const first = await client.send(id, data)
      expect(first.state).toBe('accepted')
      await initial.close()
      initialClosed = true
      expect(await client.send(id, data)).toEqual({
        state: 'unknown',
        code: 'PROVIDER_UNAVAILABLE',
      })
      reopened = createSimulator({ path, lab: true })
      const next = new HttpProvider(
        await reopened.listen({ host: '127.0.0.1', port: 0 }),
        'persisted',
        500,
      )
      expect(await next.lookup(id)).toEqual(first)
      expect(await next.send(id, data)).toEqual(first)
      const ledger = await reopened.inject({
        url: '/lab/log?key=' + id,
        headers: { 'x-lab-scope': 'persisted' },
      })
      expect(ledger.json()).toMatchObject({ requests: 2, accepted: 1 })
    } finally {
      if (!initialClosed) await initial.close()
      await reopened?.close()
      await rm(directory, { recursive: true, force: true })
    }
  })
  it('valida forma de aceptación y conflicto usando mensajes independientes', async () => {
    const id = key()
    const uri = '/provider/notifications'
    const first = await simulator.inject({
      method: 'POST',
      url: uri,
      headers: headers(id),
      payload: data,
    })
    expect(first.statusCode).toBe(201)
    const receipt = first.json()
    expect(receipt).toEqual({
      reference: expect.stringMatching(/^[0-9a-f-]{36}$/),
    })
    expect(providerAccepted.safeParse(receipt).success).toBe(true)
    const second = await simulator.inject({
      method: 'POST',
      url: uri,
      headers: headers(id),
      payload: { ...data, subject: 'Otra' },
    })
    expect(second.statusCode).toBe(409)
    expect(providerError.parse(second.json()).code).toBe('PROVIDER_CONFLICT')
    expect(await adapter.lookup(id)).toEqual({
      state: 'accepted',
      reference: receipt.reference,
    })
  })

  it('detecta respuesta HTTP 201 incompatible y conserva incertidumbre', async () => {
    const id = key()
    await configure(id, 'invalid_contract')
    const bad = await simulator.inject({
      method: 'POST',
      url: '/provider/notifications',
      headers: headers(id),
      payload: data,
    })
    expect(bad.statusCode).toBe(201)
    expect(bad.json()).toEqual({ receipt: 42 })
    expect(providerAccepted.safeParse(bad.json()).success).toBe(false)
    expect(await adapter.send(id, data)).toEqual({
      state: 'unknown',
      code: 'PROVIDER_CONTRACT',
    })
  })

  it('distingue timeout antes y después de aceptación mediante consulta', async () => {
    const before = key(),
      after = key()
    await configure(before, 'slow_before')
    await configure(after, 'lost_response')
    const result = await Promise.all([
      adapter.send(before, data),
      adapter.send(after, data),
    ])
    expect(result).toEqual(
      Array.from({ length: 2 }, () => ({
        state: 'unknown',
        code: 'PROVIDER_TIMEOUT',
      })),
    )
    expect(await adapter.lookup(before)).toBeNull()
    expect(await adapter.lookup(after)).toEqual({
      state: 'accepted',
      reference: expect.any(String),
    })
  })

  it('interpreta Retry-After en segundos y fecha', async () => {
    const id = key()
    await configure(id, 'rate_limit')
    expect(await adapter.send(id, data)).toEqual({
      state: 'retryable',
      code: 'RATE_LIMIT',
      retryAfterMs: 1000,
    })
    expect(
      retryAfter(
        'Wed, 21 Oct 2015 07:28:00 GMT',
        Date.parse('Wed, 21 Oct 2015 07:27:59 GMT'),
      ),
    ).toBe(1000)
    expect(retryAfter('invalid-value', 0)).toBeUndefined()
  })

  it('aísla ámbitos y deshabilita operaciones del laboratorio por defecto', async () => {
    const id = key()
    await configure(id, 'reject')
    expect((await adapter.send(id, data)).state).toBe('rejected')
    const other = new HttpProvider(origin, 'other', 340)
    expect((await other.send(id, data)).state).toBe('accepted')
    const disabled = createSimulator()
    try {
      expect(
        (
          await disabled.inject({
            method: 'PUT',
            url: '/lab/scenarios/' + id,
            payload: { scenario: 'reject' },
          })
        ).statusCode,
      ).toBe(404)
      expect(
        (
          await disabled.inject({
            method: 'DELETE',
            url: '/lab/data',
            headers: headers(id),
          })
        ).statusCode,
      ).toBe(404)
    } finally {
      await disabled.close()
    }
    expect(
      (
        await simulator.inject({
          method: 'DELETE',
          url: '/lab/data',
          headers: { 'x-lab-scope': 'other' },
        })
      ).statusCode,
    ).toBe(204)
    expect(await other.lookup(id)).toBeNull()
  })
})

describe('contrato de NotifyQA API', () => {
  it('serializa el recurso, valida entradas y traduce errores de negocio', async () => {
    const app = compose(
      parseConfig({
        NOTIFICATION_PROVIDER: 'memory',
        NOTIFICATION_REPOSITORY: 'memory',
      }),
    )
    try {
      const id = key()
      const created = await app.inject({
        method: 'POST',
        url: '/api/notifications',
        headers: headers(id),
        payload: data,
      })
      expect(created.statusCode).toBe(201)
      const response = notificationSchema.parse(created.json())
      expect(created.headers.location).toBe('/api/notifications/' + response.id)
      expect(response).toMatchObject({
        state: 'accepted',
        key: id,
        canRetry: false,
        attempts: [{ number: 1, outcome: { reference: 'mem-' + id } }],
      })
      expect(created.json()).not.toHaveProperty('providerIdentity')
      const invalid = await app.inject({
        method: 'POST',
        url: '/api/notifications',
        headers: headers(id),
        payload: { ...data, unexpected: true },
      })
      expect(invalid.statusCode).toBe(400)
      expect(invalid.json()).toEqual({
        code: 'INVALID_INPUT',
        message: expect.any(String),
      })
      const missing = await app.inject('/api/notifications/' + key())
      expect(missing.statusCode).toBe(404)
      expect(missing.json().code).toBe('NOT_FOUND')
      expect((await app.inject('/api/lab/log?key=' + id)).statusCode).toBe(404)
    } finally {
      await app.close()
    }
  })
})
