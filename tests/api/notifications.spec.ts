import { randomUUID } from 'node:crypto'
import { expect, ledger, scenario, send, test } from '../fixtures/lab.ts'

test('crea, consulta, filtra y pagina recursos aceptados', async ({
  lab,
  sample,
}) => {
  const [live, ready] = await Promise.all(
    ['live', 'ready'].map((status) => lab.get('/health/' + status)),
  )
  expect(live.status()).toBe(200)
  expect(await live.json()).toEqual({ status: 'live' })
  expect(ready.status()).toBe(200)
  expect(await ready.json()).toEqual({ status: 'ready' })
  const created = await send(lab, sample)
  expect(created.status()).toBe(201)
  const result = await created.json()
  expect(result).toMatchObject({
    key: sample.key,
    payload: sample.data,
    state: 'accepted',
    canRetry: false,
    attempts: [
      {
        number: 1,
        resolution: 'send',
        outcome: { state: 'accepted', reference: expect.any(String) },
      },
    ],
  })
  const location = created.headers().location
  expect(location).toBe('/api/notifications/' + result.id)
  expect(await (await lab.get(location)).json()).toEqual(result)
  const params = { key: sample.key, state: 'accepted', limit: 1 }
  expect(
    await (await lab.get('/api/notifications', { params })).json(),
  ).toMatchObject({ total: 1, items: [result], page: 1, limit: 1 })
  expect(
    await (
      await lab.get('/api/notifications', { params: { ...params, page: 2 } })
    ).json(),
  ).toMatchObject({ total: 1, items: [] })
  expect(await ledger(lab, sample.key)).toMatchObject({
    requests: 1,
    accepted: 1,
  })
})

test('traduce entradas inválidas y recursos inexistentes', async ({
  lab,
  sample,
}) => {
  const bad = await send(lab, {
    ...sample,
    data: { ...sample.data, recipient: 'xxx' },
  })
  expect(bad.status()).toBe(400)
  expect(await bad.json()).toMatchObject({ code: 'INVALID_PAYLOAD' })
  const missingKey = await lab.post('/api/notifications', { data: sample.data })
  expect(missingKey.status()).toBe(400)
  expect(await missingKey.json()).toMatchObject({ code: 'INVALID_INPUT' })
  const badPage = await lab.get('/api/notifications?limit=0')
  expect(badPage.status()).toBe(400)
  const missing = await lab.get('/api/notifications/' + randomUUID())
  expect(missing.status()).toBe(404)
  expect(await missing.json()).toMatchObject({ code: 'NOT_FOUND' })
  expect(await ledger(lab, sample.key)).toMatchObject({
    requests: 0,
    accepted: 0,
  })
})

test('deduplica solicitudes secuenciales y rechaza otro contenido con la misma clave', async ({
  lab,
  sample,
}) => {
  const first = await send(lab, sample)
  const repeat = await send(lab, sample)
  const conflict = await send(lab, {
    ...sample,
    data: { ...sample.data, message: 'Distinto' },
  })
  expect(first.status()).toBe(201)
  expect(repeat.status()).toBe(200)
  expect(await repeat.json()).toEqual(await first.json())
  expect(conflict.status()).toBe(409)
  expect(await conflict.json()).toMatchObject({ code: 'KEY_CONFLICT' })
  expect(await ledger(lab, sample.key)).toMatchObject({
    requests: 1,
    accepted: 1,
  })
})

test('consolida 12 solicitudes HTTP simultáneas y expone procesamiento en curso', async ({
  lab,
  sample,
}) => {
  await scenario(lab, sample.key, 'lost_response')
  const results = await Promise.all(
    Array.from({ length: 12 }, () => send(lab, sample)),
  )
  const bodies = await Promise.all(results.map((result) => result.json()))
  expect(results.filter((result) => result.status() === 201)).toHaveLength(1)
  expect(results.filter((result) => result.status() === 202)).toHaveLength(11)
  expect(new Set(bodies.map((result) => result.id)).size).toBe(1)
  expect(bodies.filter((result) => result.state === 'processing')).toHaveLength(
    11,
  )
  expect(await ledger(lab, sample.key)).toMatchObject({
    requests: 1,
    accepted: 1,
  })
})

test('registra rechazo permanente sin reintentar', async ({ lab, sample }) => {
  await scenario(lab, sample.key, 'reject')
  const result = await (await send(lab, sample)).json()
  expect(result).toMatchObject({
    state: 'rejected',
    attempts: [{ outcome: { code: 'PROVIDER_REJECTED' } }],
    canRetry: false,
  })
  const retry = await lab.post('/api/notifications/' + result.id + '/retry')
  expect(retry.status()).toBe(409)
  expect(await ledger(lab, sample.key)).toMatchObject({
    requests: 1,
    accepted: 0,
  })
})

test('agota intentos automáticos y recupera tras corregir un 500', async ({
  lab,
  sample,
}) => {
  await scenario(lab, sample.key, 'server_error')
  const result = await (await send(lab, sample)).json()
  expect(result.state).toBe('retryable')
  expect(
    result.attempts.map(
      (attempt: { outcome: { code: string } }) => attempt.outcome.code,
    ),
  ).toEqual(['BEFORE_PROCESSING', 'BEFORE_PROCESSING'])
  await scenario(lab, sample.key, 'accept')
  const url = '/api/notifications/' + result.id + '/retry'
  let recovered
  await expect
    .poll(async () => {
      const response = await lab.post(url)
      recovered = await response.json()
      return response.status()
    })
    .toBe(200)
  expect(recovered).toMatchObject({
    state: 'accepted',
    attempts: [{ number: 1 }, { number: 2 }, { number: 3 }],
  })
  expect(await ledger(lab, sample.key)).toMatchObject({
    requests: 3,
    accepted: 1,
  })
})

test('respeta Retry-After y registra limitación en el historial', async ({
  lab,
  sample,
}) => {
  await scenario(lab, sample.key, 'rate_limit')
  const result = await (await send(lab, sample)).json()
  expect(result).toMatchObject({
    state: 'retryable',
    attempts: [{ outcome: { code: 'RATE_LIMIT', retryAfterMs: 1000 } }],
  })
  expect(result.nextRetryAt - result.attempts[0].endedAt).toBe(1000)
  expect(
    (await lab.post('/api/notifications/' + result.id + '/retry')).status(),
  ).toBe(409)
  expect(await ledger(lab, sample.key)).toMatchObject({
    requests: 1,
    accepted: 0,
  })
})

test('se recupera automáticamente ante un fallo temporal programado', async ({
  lab,
  sample,
}) => {
  await scenario(lab, sample.key, 'recover')
  const result = await (await send(lab, sample)).json()
  expect(result).toMatchObject({
    state: 'accepted',
    attempts: [
      {
        resolution: 'send',
        outcome: { state: 'retryable', code: 'BEFORE_PROCESSING' },
      },
      { resolution: 'send', outcome: { state: 'accepted' } },
    ],
  })
  expect(await ledger(lab, sample.key)).toMatchObject({
    requests: 2,
    accepted: 1,
  })
})

for (const fault of ['slow_before', 'lost_response'] as const) {
  test(
    'resuelve ' + fault + ' sin duplicar aceptaciones',
    async ({ lab, sample }) => {
      await scenario(lab, sample.key, fault)
      const result = await (await send(lab, sample)).json()
      const alreadyAccepted = fault === 'lost_response'
      expect(result).toMatchObject({
        state: 'unknown',
        attempts: [{ outcome: { code: 'PROVIDER_TIMEOUT' } }],
      })
      expect(await ledger(lab, sample.key)).toMatchObject({
        requests: 1,
        accepted: alreadyAccepted ? 1 : 0,
      })
      if (!alreadyAccepted) await scenario(lab, sample.key, 'accept')
      const retry = await lab.post('/api/notifications/' + result.id + '/retry')
      expect(retry.status()).toBe(200)
      const resolved = await retry.json()
      expect(resolved.state).toBe('accepted')
      expect(
        resolved.attempts.map(
          (attempt: { resolution: string }) => attempt.resolution,
        ),
      ).toEqual(
        alreadyAccepted ? ['send', 'lookup'] : ['send', 'lookup', 'send'],
      )
      expect(await ledger(lab, sample.key)).toMatchObject({
        requests: alreadyAccepted ? 1 : 2,
        accepted: 1,
      })
    },
  )
}
