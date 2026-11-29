import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import Fastify from 'fastify'
import serveStatic from '@fastify/static'
import type { FastifyReply } from 'fastify'
import { DomainError } from '@notifyqa/core'
import type {
  Notification,
  Notifications,
  NotificationRepository,
} from '@notifyqa/core'
import {
  idSchema,
  infoSchema,
  keySchema,
  listSchema,
  notificationSchema,
  payloadSchema,
  querySchema,
  scenarioRequest,
  simulationLog,
} from '@notifyqa/contracts'
import { ZodError } from 'zod'
import type { Config } from './config.ts'

const errorMessages = {
  INVALID_PAYLOAD: 'Verifique el destinatario, asunto y mensaje.',
  KEY_CONFLICT: 'La clave ya está asociada a otro contenido.',
  NOT_FOUND: 'La notificación no existe.',
  RETRY_FORBIDDEN:
    'El estado, el adaptador o el tiempo de espera impide el reintento.',
  INVALID_TRANSITION: 'Transición de estado inválida.',
}
const codes = {
  INVALID_PAYLOAD: 400,
  KEY_CONFLICT: 409,
  NOT_FOUND: 404,
  RETRY_FORBIDDEN: 409,
  INVALID_TRANSITION: 500,
}

export function createApi(
  config: Config,
  app: Notifications,
  storage: NotificationRepository,
  close: () => void,
) {
  const server = Fastify({ bodyLimit: 16384 })
  const reportRoot = resolve('reports')
  if (config.LAB_MODE && existsSync(reportRoot)) {
    server.register(serveStatic, {
      root: reportRoot,
      prefix: '/reports/',
      dotfiles: 'ignore',
      cacheControl: false,
    })
  }
  server.addHook('onClose', async () => close())
  server.setErrorHandler((error, _request, reply) => {
    if (error instanceof DomainError)
      return reply
        .code(codes[error.code])
        .send({ code: error.code, message: errorMessages[error.code] })
    if (error instanceof ZodError)
      return reply.code(400).send({
        code: 'INVALID_INPUT',
        message: 'Revise los campos de la solicitud.',
      })
    if (
      error instanceof Error &&
      'statusCode' in error &&
      typeof error.statusCode === 'number' &&
      error.statusCode < 500
    )
      return reply
        .code(error.statusCode)
        .send({ code: 'HTTP_INPUT', message: 'Solicitud HTTP inválida.' })
    console.error(error)
    return reply.code(500).send({
      code: 'INTERNAL_ERROR',
      message: 'No se pudo completar la operación.',
    })
  })

  function dto({ providerIdentity, ...notification }: Notification) {
    return notificationSchema.parse({
      ...notification,
      canRetry: app.canRetry({ providerIdentity, ...notification }),
    })
  }

  server.get('/health/live', async () => ({ status: 'live' }))
  server.get('/health/ready', async (_request, reply) => {
    try {
      if (storage.ready()) return { status: 'ready' }
    } catch {
      /* Report storage failure as unavailable. */
    }
    return reply.code(503).send({ status: 'unavailable' })
  })
  server.get('/api/info', async () =>
    infoSchema.parse({
      environment: config.APP_ENV,
      provider: config.NOTIFICATION_PROVIDER,
      repository: config.NOTIFICATION_REPOSITORY,
      laboratory: config.LAB_MODE && config.NOTIFICATION_PROVIDER === 'http',
      reports:
        config.LAB_MODE && existsSync(resolve(reportRoot, 'latest/index.html')),
    }),
  )
  server.post('/api/notifications', async (request, reply) => {
    const { notification, created } = await app.request({
      key: keySchema.parse(request.headers['idempotency-key']),
      payload: payloadSchema.parse(request.body),
    })
    const status = created
      ? 201
      : ['received', 'processing'].includes(notification.state)
        ? 202
        : 200
    return reply
      .header('location', '/api/notifications/' + notification.id)
      .code(status)
      .send(dto(notification))
  })
  server.get('/api/notifications', async (request) => {
    const query = querySchema.parse(request.query)
    const { items, total } = app.list(query)
    return listSchema.parse({
      items: items.map(dto),
      total,
      page: query.page,
      limit: query.limit,
    })
  })
  server.get<{ Params: { id: string } }>(
    '/api/notifications/:id',
    async (request) => dto(app.get(idSchema.parse(request.params.id))),
  )
  server.post<{ Params: { id: string } }>(
    '/api/notifications/:id/retry',
    async (request) => dto(await app.retry(idSchema.parse(request.params.id))),
  )

  if (config.LAB_MODE && config.NOTIFICATION_PROVIDER === 'http') {
    async function lab(path: string, reply: FastifyReply, body?: unknown) {
      try {
        const res = await fetch(config.PROVIDER_URL + path, {
          method: body ? 'PUT' : 'GET',
          redirect: 'error',
          signal: AbortSignal.timeout(config.LAB_CONTROL_TIMEOUT_MS),
          headers: {
            'content-type': 'application/json',
            'x-lab-scope': config.PROVIDER_SCOPE,
          },
          body: body ? JSON.stringify(body) : undefined,
        })
        if (!res.ok) throw new Error('Lab upstream returned ' + res.status)
        const data: unknown = await res.json()
        return body ? scenarioRequest.parse(data) : simulationLog.parse(data)
      } catch {
        return reply.code(502).send({
          code: 'LAB_UNAVAILABLE',
          message: 'El simulador no está disponible.',
        })
      }
    }
    server.put<{ Params: { key: string } }>(
      '/api/lab/scenarios/:key',
      async (request, reply) =>
        lab(
          '/lab/scenarios/' + keySchema.parse(request.params.key),
          reply,
          scenarioRequest.parse(request.body),
        ),
    )
    server.get<{ Querystring: { key: string } }>(
      '/api/lab/log',
      async (request, reply) =>
        lab('/lab/log?key=' + keySchema.parse(request.query.key), reply),
    )
  }
  return server
}
