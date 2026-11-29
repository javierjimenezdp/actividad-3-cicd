import { randomUUID } from 'node:crypto'
import { test as base, expect } from '@playwright/test'
import type { APIRequestContext, Page } from '@playwright/test'
import type { Scenario } from '@notifyqa/contracts'

export const test = base.extend<{
  lab: APIRequestContext
  sample: ReturnType<typeof sample>
}>({
  lab: async ({ playwright }, use) => {
    const context = await playwright.request.newContext({
      baseURL: process.env.NOTIFYQA_API_URL ?? 'http://127.0.0.1:4300',
    })
    try {
      await use(context)
    } finally {
      await context.dispose()
    }
  },
  // eslint-disable-next-line no-empty-pattern -- Playwright uses destructuring to declare fixture dependencies.
  sample: async ({}, use) => {
    await use(sample())
  },
})
export { expect }

function sample() {
  const key = 'pw-' + randomUUID()
  return {
    key,
    data: {
      recipient: 'qa@example.test',
      subject: 'Aviso ' + key.slice(3, 15),
      message: 'Contenido para el laboratorio.',
    },
  }
}
export async function scenario(
  lab: APIRequestContext,
  key: string,
  name: Scenario,
) {
  const response = await lab.put('/api/lab/scenarios/' + key, {
    data: { scenario: name },
  })
  expect(response.status()).toBe(200)
}
export async function ledger(lab: APIRequestContext, key: string) {
  const response = await lab.get('/api/lab/log', { params: { key } })
  expect(response.status()).toBe(200)
  return response.json()
}
export function send(
  lab: APIRequestContext,
  { key, data }: ReturnType<typeof sample>,
) {
  return lab.post('/api/notifications', {
    headers: { 'idempotency-key': key },
    data,
  })
}
export async function fill(page: Page, record: ReturnType<typeof sample>) {
  await page.getByLabel('Destinatario').fill(record.data.recipient)
  await page.getByLabel('Asunto').fill(record.data.subject)
  await page.getByLabel('Mensaje').fill(record.data.message)
  await page.getByLabel('Clave de idempotencia').fill(record.key)
}
