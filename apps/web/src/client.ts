import {
  infoSchema,
  listSchema,
  notificationSchema,
  scenarioRequest,
  simulationLog,
} from '@notifyqa/contracts'
import type { Scenario } from '@notifyqa/contracts'

async function json<T>(
  path: string,
  schema: { parse(input: unknown): T },
  init?: RequestInit,
): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api' + path, {
      ...init,
      headers: {
        ...init?.headers,
        ...(init?.body ? { 'content-type': 'application/json' } : {}),
      },
    })
  } catch (error) {
    if (init?.signal?.aborted) throw error
    throw new Error('No se pudo conectar con la API.')
  }
  const data = await response.json().catch(() => null)
  if (!response.ok)
    throw new Error(
      typeof data?.message === 'string'
        ? data.message
        : 'La solicitud no pudo completarse.',
    )
  return schema.parse(data)
}

export const api = {
  info: (signal: AbortSignal) => json('/info', infoSchema, { signal }),
  list: (page: number, state: string, signal: AbortSignal) =>
    json(
      '/notifications?' +
        new URLSearchParams({
          page: String(page),
          limit: '8',
          ...(state ? { state } : {}),
        }),
      listSchema,
      { signal },
    ),
  detail: (id: string, signal: AbortSignal) =>
    json('/notifications/' + id, notificationSchema, { signal }),
  create: (
    key: string,
    payload: { recipient: string; subject: string; message: string },
  ) =>
    json('/notifications', notificationSchema, {
      method: 'POST',
      headers: { 'idempotency-key': key },
      body: JSON.stringify(payload),
    }),
  retry: (id: string) =>
    json('/notifications/' + id + '/retry', notificationSchema, {
      method: 'POST',
    }),
  scenario: (key: string, scenario: Scenario) =>
    json('/lab/scenarios/' + encodeURIComponent(key), scenarioRequest, {
      method: 'PUT',
      body: JSON.stringify({ scenario }),
    }),
  log: (key: string) =>
    json('/lab/log?key=' + encodeURIComponent(key), simulationLog),
}
