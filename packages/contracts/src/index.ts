import { z } from 'zod'

export const keySchema = z.string().regex(/^[A-Za-z0-9._-]{1,100}$/)
export const scopeSchema = z.string().regex(/^[A-Za-z0-9_-]{1,60}$/)
export const idSchema = z.uuid()
export const stateSchema = z.enum([
  'received',
  'processing',
  'accepted',
  'rejected',
  'retryable',
  'unknown',
])
export const payloadSchema = z.strictObject({
  recipient: z.string().max(254),
  subject: z.string().max(120),
  message: z.string().max(2000),
})
export const querySchema = z.strictObject({
  state: stateSchema.optional(),
  key: keySchema.optional(),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
})
export const providerAccepted = z.strictObject({ reference: z.string().min(1) })
export const providerError = z.strictObject({
  code: z.string().min(1),
  message: z.string().min(1),
})
const outcome = z.discriminatedUnion('state', [
  providerAccepted.extend({ state: z.literal('accepted') }),
  z.strictObject({ state: z.literal('rejected'), code: z.string() }),
  z.strictObject({ state: z.literal('unknown'), code: z.string() }),
  z.strictObject({
    state: z.literal('retryable'),
    code: z.string(),
    retryAfterMs: z.number().int().nonnegative().optional(),
  }),
])
export const notificationSchema = z.strictObject({
  id: idSchema,
  key: keySchema,
  payload: payloadSchema,
  state: stateSchema,
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
  nextRetryAt: z.number().int().nullable(),
  canRetry: z.boolean(),
  attempts: z.array(
    z.strictObject({
      number: z.number().int().positive(),
      startedAt: z.number().int(),
      endedAt: z.number().int().nullable(),
      outcome: outcome.nullable(),
      resolution: z.enum(['send', 'lookup']),
    }),
  ),
})
export const listSchema = z.strictObject({
  items: z.array(notificationSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
})
export const scenarioSchema = z.enum([
  'accept',
  'reject',
  'server_error',
  'slow_before',
  'rate_limit',
  'recover',
  'lost_response',
  'invalid_contract',
])
export const scenarioRequest = z.strictObject({ scenario: scenarioSchema })
export const infoSchema = z.strictObject({
  environment: z.enum(['demo', 'test', 'local']),
  provider: z.enum(['http', 'memory']),
  repository: z.enum(['sqlite', 'memory']),
  laboratory: z.boolean(),
  reports: z.boolean(),
})
export const simulationLog = z.strictObject({
  requests: z.number().int().nonnegative(),
  accepted: z.number().int().nonnegative(),
  entries: z.array(
    z.strictObject({
      key: keySchema,
      scenario: scenarioSchema,
      sequence: z.number().int().positive(),
    }),
  ),
})
export type NotificationDto = z.infer<typeof notificationSchema>
export type Scenario = z.infer<typeof scenarioSchema>
