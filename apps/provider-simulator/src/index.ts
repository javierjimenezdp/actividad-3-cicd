import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createSimulator } from './server.ts'

const path = process.env.SIMULATOR_DB ?? ':memory:'
if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
const server = createSimulator({
  lab: process.env.LAB_MODE === 'true',
  latency: Number(process.env.SIMULATOR_LATENCY_MS ?? 1600),
  path,
})
const address = await server.listen({
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.SIMULATOR_PORT ?? 4301),
})
console.log('Simulador', address)
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => void server.close())
