import { parentPort, workerData } from 'node:worker_threads'
import { SqliteRepository } from '@notifyqa/adapters/sqlite'
import type { Notification } from '@notifyqa/core'

const { path, candidate, barrier } = workerData as {
  path: string
  candidate: Notification
  barrier: SharedArrayBuffer
}
const repository = new SqliteRepository(path)
const view = new Int32Array(barrier)
parentPort!.postMessage('ready')
Atomics.wait(view, 0, 0)
const reservation = repository.reserve(candidate)
repository.close()
parentPort!.postMessage(reservation)
