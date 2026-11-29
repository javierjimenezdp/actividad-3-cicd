import { z } from 'zod'
import { scopeSchema } from '@notifyqa/contracts'

const bool = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true')
const positive = (fallback: number, maximum: number) =>
  z.coerce.number().int().positive().max(maximum).default(fallback)
const schema = z
  .object({
    APP_ENV: z.enum(['demo', 'test', 'local']).default('local'),
    LAB_MODE: bool,
    HOST: z.string().default('127.0.0.1'),
    API_PORT: positive(4300, 65535),
    NOTIFICATION_PROVIDER: z.enum(['http', 'memory']).default('http'),
    NOTIFICATION_REPOSITORY: z.enum(['sqlite', 'memory']).default('sqlite'),
    SQLITE_PATH: z.string().min(1).default('data/demo.sqlite'),
    PROVIDER_URL: z
      .url({ protocol: /^https?$/ })
      .default('http://127.0.0.1:4301')
      .transform((value) => value.replace(/\/$/, ''))
      .refine(
        (value) => new URL(value).origin === value,
        'Indique únicamente el origen HTTP del simulador',
      ),
    PROVIDER_SCOPE: scopeSchema.default('demo'),
    PROVIDER_TIMEOUT_MS: positive(600, 60000),
    LAB_CONTROL_TIMEOUT_MS: positive(5000, 60000),
    MAX_ATTEMPTS: positive(4, 20),
    AUTO_ATTEMPTS: positive(2, 20),
    BACKOFF_MS: positive(50, 60000),
    MAX_BACKOFF_MS: positive(300, 60000),
  })
  .refine(
    (config) =>
      config.AUTO_ATTEMPTS <= config.MAX_ATTEMPTS &&
      config.BACKOFF_MS <= config.MAX_BACKOFF_MS,
    'Los límites de intentos o backoff no son coherentes',
  )

export type Config = z.infer<typeof schema>
export const parseConfig = (env: NodeJS.ProcessEnv = process.env) =>
  schema.parse(env)
