import { expect, fill, ledger, scenario, send, test } from '../fixtures/lab.ts'

test(
  'registra una notificación desde el formulario y consulta el historial',
  { tag: '@happy-path' },
  async ({ page, lab, sample }, testInfo) => {
    async function capture(name: string) {
      const path = testInfo.outputPath(name + '.png')
      await page.screenshot({ path, fullPage: true, animations: 'disabled' })
      await testInfo.attach(name, { path, contentType: 'image/png' })
    }

    await page.goto('/')
    await expect(
      page.getByRole('heading', { name: 'Centro de notificaciones' }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Aplicar escenario' }),
    ).toBeVisible()
    await capture('01-dashboard')
    await fill(page, sample)
    await capture('02-formulario-completo')
    await page.getByRole('button', { name: 'Enviar notificación' }).click()
    await expect(page.getByText('Notificación registrada.')).toBeVisible()
    const row = page.getByRole('row').filter({ hasText: sample.data.subject })
    await expect(row.getByText('Aceptada', { exact: true })).toBeVisible()
    await capture('03-notificacion-aceptada')
    await row.getByRole('button', { name: sample.data.subject }).click()
    const detail = page.getByRole('region', { name: 'Detalle e historial' })
    await expect(
      detail.getByRole('heading', { name: sample.data.subject }),
    ).toBeVisible()
    await expect(
      detail.getByText('Aceptada', { exact: true }).first(),
    ).toBeVisible()
    await expect(detail.getByText('Envío 1')).toBeVisible()
    await expect(detail.getByText(sample.data.message)).toBeVisible()
    expect(await ledger(lab, sample.key)).toMatchObject({
      requests: 1,
      accepted: 1,
    })
    await capture('04-detalle-e-historial')
  },
)

test('presenta validación nativa y el error de negocio de la API', async ({
  page,
  lab,
  sample,
}) => {
  await page.goto('/')
  await fill(page, sample)
  const recipient = page.getByLabel('Destinatario')
  await recipient.fill('invalido')
  await page.getByRole('button', { name: 'Enviar notificación' }).click()
  await expect(recipient).toBeFocused()
  expect(
    await recipient.evaluate(
      (element: HTMLInputElement) => element.validity.typeMismatch,
    ),
  ).toBe(true)
  await recipient.fill(sample.data.recipient)
  await page.getByLabel('Asunto').fill('   ')
  await page.getByRole('button', { name: 'Enviar notificación' }).click()
  await expect(page.getByRole('alert')).toHaveText(
    'Verifique el destinatario, asunto y mensaje.',
  )
  expect(await ledger(lab, sample.key)).toMatchObject({
    requests: 0,
    accepted: 0,
  })
})

test('aplica un fallo de proveedor y recupera la misma notificación', async ({
  page,
  lab,
  sample,
}) => {
  await page.goto('/')
  await fill(page, sample)
  const labPanel = page.getByRole('region', { name: 'Laboratorio QA' })
  await labPanel
    .getByLabel('Escenario del proveedor')
    .selectOption('server_error')
  await labPanel.getByRole('button', { name: 'Aplicar escenario' }).click()
  await expect(labPanel.getByRole('status')).toContainText('Escenario aplicado')
  await page.getByRole('button', { name: 'Enviar notificación' }).click()
  const detail = page.getByRole('region', { name: 'Detalle e historial' })
  await expect(
    detail.getByText('El proveedor falló antes de procesar.'),
  ).toHaveCount(2)
  await labPanel.getByLabel('Escenario del proveedor').selectOption('accept')
  await labPanel.getByRole('button', { name: 'Aplicar escenario' }).click()
  await expect(labPanel.getByRole('status')).toContainText('Escenario aplicado')
  await detail.getByRole('button', { name: 'Reintentar notificación' }).click()
  await expect(detail.getByText('Envío 3')).toBeVisible()
  await expect(
    detail.getByText('Aceptada', { exact: true }).first(),
  ).toBeVisible()
  expect(await ledger(lab, sample.key)).toMatchObject({
    requests: 3,
    accepted: 1,
  })
})

test('filtra por rechazo y abre el intento con su causa', async ({
  page,
  lab,
  sample,
}) => {
  await scenario(lab, sample.key, 'reject')
  expect((await send(lab, sample)).status()).toBe(201)
  await page.goto('/')
  await page.getByLabel('Filtrar por estado').selectOption('rejected')
  const table = page.getByRole('table')
  const row = table.getByRole('row').filter({ hasText: sample.data.subject })
  await expect(row.getByText('Rechazada')).toBeVisible()
  await row.getByRole('button', { name: sample.data.subject }).click()
  const detail = page.getByRole('region', { name: 'Detalle e historial' })
  await expect(
    detail.getByText('El proveedor rechazó los datos.'),
  ).toBeVisible()
  await expect(
    detail.getByRole('button', { name: 'Reintentar notificación' }),
  ).toHaveCount(0)
})
