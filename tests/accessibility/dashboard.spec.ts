import AxeBuilder from '@axe-core/playwright'
import { expect, fill, test } from '../fixtures/lab.ts'
import type { Page, TestInfo } from '@playwright/test'

async function scan(page: Page, info: TestInfo) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  await info.attach('axe', {
    body: JSON.stringify(results, null, 2),
    contentType: 'application/json',
  })
  expect(results.violations).toEqual([])
}

test('analiza el estado inicial y la navegación de teclado', async ({
  page,
}, info) => {
  await page.goto('/')
  await page.getByLabel('Filtrar por estado').selectOption('rejected')
  await expect(
    page.getByText('No hay notificaciones con este filtro.'),
  ).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(
    page.getByRole('link', { name: 'Ir al contenido' }),
  ).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/#main$/)
  await scan(page, info)
})

test('analiza el error de validación y el detalle aceptado en viewport móvil', async ({
  page,
  sample,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await fill(page, sample)
  await page.getByLabel('Asunto').fill('   ')
  await page.getByRole('button', { name: 'Enviar notificación' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await scan(page, info)
  await page.getByLabel('Asunto').fill(sample.data.subject)
  await page.getByRole('button', { name: 'Enviar notificación' }).click()
  await expect(page.getByText('Notificación registrada.')).toBeVisible()
  await expect(
    page.getByRole('heading', { name: sample.data.subject }),
  ).toBeVisible()
  await scan(page, info)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true)
})
