import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { MemoryProvider, MemoryRepository } from '@notifyqa/adapters/memory'
import { SqliteRepository } from '@notifyqa/adapters/sqlite'
import { HttpProvider } from '@notifyqa/adapters/http'
import { NotificationService } from '@notifyqa/core'
import type { Config } from './config.ts'
import { createApi } from './server.ts'

export function compose(config: Config) {
  if (config.NOTIFICATION_REPOSITORY === 'sqlite')
    mkdirSync(dirname(config.SQLITE_PATH), { recursive: true })
  const storage =
    config.NOTIFICATION_REPOSITORY === 'sqlite'
      ? new SqliteRepository(config.SQLITE_PATH)
      : new MemoryRepository()
  const provider =
    config.NOTIFICATION_PROVIDER === 'http'
      ? new HttpProvider(
          config.PROVIDER_URL,
          config.PROVIDER_SCOPE,
          config.PROVIDER_TIMEOUT_MS,
        )
      : new MemoryProvider()
  const service = new NotificationService(
    storage,
    provider,
    { now: Date.now, id: randomUUID, sleep },
    {
      maxAttempts: config.MAX_ATTEMPTS,
      autoAttempts: config.AUTO_ATTEMPTS,
      backoffMs: config.BACKOFF_MS,
      maxBackoffMs: config.MAX_BACKOFF_MS,
    },
  )
  service.recoverInterrupted()
  return createApi(config, service, storage, () => {
    if (storage instanceof SqliteRepository) storage.close()
  })
}
