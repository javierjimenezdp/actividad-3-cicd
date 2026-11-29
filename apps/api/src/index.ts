import { compose } from './composition.ts'
import { parseConfig } from './config.ts'

const config = parseConfig()
const server = compose(config)
const address = await server.listen({
  host: config.HOST,
  port: config.API_PORT,
})
console.log('API', address)
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => void server.close())
