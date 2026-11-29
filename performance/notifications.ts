import http from 'k6/http'
import { check, sleep } from 'k6'
import exec from 'k6/execution'
import { Counter } from 'k6/metrics'
import type { Options } from 'k6/options'

const origin = (__ENV.K6_TARGET ?? 'http://127.0.0.1:4300').replace(/\/$/, '')
const isLocal =
  /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]|api)(?::\d+)?$/i.test(origin)
if (
  !/^https?:\/\/[^/@?#]+$/i.test(origin) ||
  (!isLocal && __ENV.K6_ALLOW_EXTERNAL !== '1')
) {
  throw new Error(
    'Use un origen local o autorice explícitamente un destino externo.',
  )
}
type Profile = 'smoke' | 'load' | 'stress' | 'soak'
const profile = (__ENV.K6_PROFILE ?? 'smoke') as Profile
const settings = {
  smoke: { vus: 1, duration: '4s' },
  load: { vus: 8, duration: '2m' },
  stress: { vus: 30, duration: '2m' },
  soak: { vus: 5, duration: '15m' },
}[profile]
if (!settings) throw new Error('Perfil de k6 inválido.')
const vus = Number(__ENV.K6_VUS ?? settings.vus)
const duration = __ENV.K6_DURATION ?? settings.duration
const pacing = Number(__ENV.K6_PACING_SECONDS ?? 0.3)
const items = new Counter('verified_transactions')
const run = __ENV.K6_RUN_ID ?? 'k6-' + Date.now()
if (!/^[A-Za-z0-9._-]{1,50}$/.test(run))
  throw new Error('Identificador k6 inválido.')
const scope = ['healthy', 'resilience', 'idempotency'] as const
const passRate = __ENV.K6_CHECK_RATE ?? '0.99'
const errorRate = __ENV.K6_ERROR_RATE ?? '0.01'
const thresholds = Object.fromEntries(
  scope.map((name) => ['checks{scenario:' + name + '}', ['rate>=' + passRate]]),
)

export const options: Options = {
  discardResponseBodies: false,
  insecureSkipTLSVerify: false,
  maxRedirects: 0,
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
  scenarios: Object.fromEntries(
    scope.map((name, index) => [
      name,
      profile === 'stress'
        ? {
            executor: 'ramping-vus',
            exec: name,
            startVUs: 1,
            gracefulStop: '3s',
            stages: [
              { duration, target: Math.max(1, Math.floor(vus / (index + 1))) },
              { duration: '15s', target: 0 },
            ],
          }
        : {
            executor: 'constant-vus',
            exec: name,
            vus: Math.max(1, Math.floor(vus / (index + 1))),
            duration,
            gracefulStop: '3s',
          },
    ]),
  ),
  thresholds: {
    ...thresholds,
    'http_req_duration{scenario:healthy}': [
      'p(95)<' + (__ENV.K6_P95_MS ?? 500),
      'p(99)<' + (__ENV.K6_P99_MS ?? 1000),
    ],
    http_req_failed: ['rate<=' + errorRate],
    verified_transactions: ['count>0'],
  },
}

function key() {
  return run + '-' + exec.scenario.name + '-' + exec.scenario.iterationInTest
}
function payload(value: string) {
  return JSON.stringify({
    recipient: __ENV.K6_RECIPIENT ?? 'load@example.test',
    subject: value,
    message: 'Tráfico de k6 del laboratorio',
  })
}
function config(value: string) {
  return {
    headers: { 'content-type': 'application/json', 'idempotency-key': value },
    timeout: '4s',
  }
}
function record(value: string) {
  return http.get(origin + '/api/lab/log?key=' + encodeURIComponent(value), {
    timeout: '4s',
  })
}
function read<T>(response: ReturnType<typeof http.get>): Partial<T> {
  try {
    return response.json() as T
  } catch {
    return {}
  }
}
type Resource = {
  id: string
  state: string
  attempts: { outcome?: { code?: string; retryAfterMs?: number } }[]
}
type Ledger = { accepted: number; requests: number }

export function healthy() {
  const value = key()
  const response = http.post(
    origin + '/api/notifications',
    payload(value),
    config(value),
  )
  const receipt = read<Resource>(response)
  const effect = read<Ledger>(record(value))
  if (
    check(response, {
      'sano: 201, recurso aceptado y un intento': (r) =>
        r.status === 201 &&
        receipt.state === 'accepted' &&
        receipt.attempts?.length === 1,
      'sano: una aceptación registrada': () =>
        effect.accepted === 1 && effect.requests === 1,
    })
  )
    items.add(1)
  sleep(pacing)
}
export function resilience() {
  const value = key()
  const entries = [
    {
      name: 'recover',
      state: 'accepted',
      code: 'BEFORE_PROCESSING',
      requests: 2,
      accepted: 1,
    },
    {
      name: 'rate_limit',
      state: 'retryable',
      code: 'RATE_LIMIT',
      requests: 1,
      accepted: 0,
    },
    {
      name: 'reject',
      state: 'rejected',
      code: 'PROVIDER_REJECTED',
      requests: 1,
      accepted: 0,
    },
    {
      name: 'lost_response',
      state: 'unknown',
      code: 'PROVIDER_TIMEOUT',
      requests: 1,
      accepted: 1,
    },
  ]
  const expected = entries[exec.scenario.iterationInTest % entries.length]
  const setting = http.put(
    origin + '/api/lab/scenarios/' + value,
    JSON.stringify({ scenario: expected.name }),
    config(value),
  )
  const response = http.post(
    origin + '/api/notifications',
    payload(value),
    config(value),
  )
  const receipt = read<Resource>(response)
  const outcome = receipt.attempts?.[0]?.outcome
  const effect = read<Ledger>(record(value))
  if (
    check(response, {
      'resiliencia: escenario configurado y error de negocio esperado': (r) =>
        setting.status === 200 &&
        r.status === 201 &&
        receipt.state === expected.state &&
        outcome?.code === expected.code &&
        (expected.name !== 'rate_limit' || outcome.retryAfterMs === 1000),
      'resiliencia: número esperado de solicitudes y aceptaciones': () =>
        effect.accepted === expected.accepted &&
        effect.requests === expected.requests,
    })
  )
    items.add(1)
  sleep(pacing)
}
export function idempotency() {
  const value = key()
  const url = origin + '/api/notifications'
  const batch = http.batch(
    Array.from({ length: 5 }, () => ({
      method: 'POST' as const,
      url,
      body: payload(value),
      params: config(value),
    })),
  )
  const receipts = batch.map((response) => read<Resource>(response))
  const effect = read<Ledger>(record(value))
  if (
    check(batch, {
      'concurrencia: una creación y un id compartido': (responses) =>
        responses.filter((response) => response.status === 201).length === 1 &&
        responses.every((response) =>
          [200, 201, 202].includes(response.status),
        ) &&
        Boolean(receipts[0].id) &&
        receipts.every((receipt) => receipt.id === receipts[0].id),
      'concurrencia: una solicitud al proveedor y una aceptación': () =>
        effect.accepted === 1 && effect.requests === 1,
    })
  )
    items.add(1)
  sleep(pacing)
}

export function handleSummary(data: unknown) {
  return {
    [__ENV.K6_SUMMARY_FILE ?? 'summary.json']: JSON.stringify(data, null, 2),
  }
}
