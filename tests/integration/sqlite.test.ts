import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { describe, expect, it } from 'vitest'
import { SqliteRepository } from '@notifyqa/adapters/sqlite'
import { compose } from '../../apps/api/src/composition.ts'
import { parseConfig } from '../../apps/api/src/config.ts'
import { startAttempt } from '@notifyqa/core'
import type { Notification } from '@notifyqa/core'

const candidate = (key: string): Notification => ({
  id: randomUUID(),
  key,
  state: 'received',
  attempts: [],
  providerIdentity: 'memory',
  payload: {
    recipient: 'qa@example.test',
    subject: 'Aviso',
    message: 'Prueba',
  },
  createdAt: Date.now(),
  updatedAt: Date.now(),
  nextRetryAt: null,
})

describe('SQLite en bases de prueba únicas', () => {
  it('inicializa, conserva datos y rechaza versiones obsoletas desde otra conexión', async () => {
    const temp = await mkdtemp(join(tmpdir(), 'notifyqa-sqlite-'))
    const path = join(temp, 'store.sqlite')
    const a = new SqliteRepository(path)
    const b = new SqliteRepository(path)
    try {
      const row = candidate('atomic')
      expect(a.reserve(row).created).toBe(true)
      const rival = candidate(row.key)
      expect(b.reserve(rival)).toEqual({ created: false, notification: row })
      const next = startAttempt(row, Date.now(), 'send')
      expect(a.compareAndSet(row, next)).toBe(true)
      expect(b.compareAndSet(row, next)).toBe(false)
      expect(
        b.list({ state: 'processing', key: row.key, page: 1, limit: 1 }),
      ).toEqual({ items: [next], total: 1 })
    } finally {
      a.close()
      b.close()
      await rm(temp, { recursive: true, force: true })
    }
  })

  it('colisiona con cuatro escritores reales en un mismo archivo', async () => {
    const temp = await mkdtemp(join(tmpdir(), 'notifyqa-race-'))
    const path = join(temp, 'store.sqlite')
    const repo = new SqliteRepository(path)
    const barrier = new Int32Array(new SharedArrayBuffer(4))
    const workers = Array.from(
      { length: 4 },
      () =>
        new Worker(new URL('./reservation-worker.ts', import.meta.url), {
          execArgv: [
            '--disable-warning=ExperimentalWarning',
            '--experimental-transform-types',
          ],
          workerData: {
            path,
            candidate: candidate('shared'),
            barrier: barrier.buffer,
          },
        }),
    )
    try {
      await Promise.all(workers.map((worker) => once(worker, 'message')))
      const promises = workers.map((worker) => once(worker, 'message'))
      Atomics.store(barrier, 0, 1)
      Atomics.notify(barrier, 0)
      const results = (await Promise.all(promises)).map(([value]) => value)
      expect(results.filter((result) => result.created)).toHaveLength(1)
      expect(
        new Set(results.map((result) => result.notification.id)).size,
      ).toBe(1)
      expect(repo.list({ key: 'shared', page: 1, limit: 5 }).total).toBe(1)
    } finally {
      await Promise.all(workers.map((worker) => worker.terminate()))
      repo.close()
      await rm(temp, { recursive: true, force: true })
    }
  })

  it('marca unknown al reiniciar con un intento en curso', async () => {
    const temp = await mkdtemp(join(tmpdir(), 'notifyqa-restart-'))
    const path = join(temp, 'store.sqlite')
    const repo = new SqliteRepository(path)
    const row = candidate('interrupted')
    repo.reserve(row)
    repo.compareAndSet(row, startAttempt(row, Date.now(), 'send'))
    repo.close()
    const app = compose(
      parseConfig({ SQLITE_PATH: path, NOTIFICATION_PROVIDER: 'memory' }),
    )
    try {
      const response = await app.inject('/api/notifications/' + row.id)
      expect(response.statusCode).toBe(200)
      expect(response.json()).toMatchObject({
        state: 'unknown',
        attempts: [{ outcome: { code: 'PROCESS_INTERRUPTED' } }],
      })
    } finally {
      await app.close()
      await rm(temp, { recursive: true, force: true })
    }
  })
})
