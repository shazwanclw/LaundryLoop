import { expect, test } from '@playwright/test'

test('a paused counter can still serve tickets it has already accepted', async ({ page }) => {
  await page.goto('/operator/queues?branch=loop-lagoon')
  await expect(page.getByRole('heading', { name: 'Queue management', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Pause intake', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Pause intake', exact: true }).click()
  await expect(page.getByText('Intake paused', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Call next', exact: true }).click()
  await page.getByRole('button', { name: 'Start handover', exact: true }).click()
  await page.getByRole('button', { name: 'Complete handover', exact: true }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Complete handover', exact: true })
    .click()

  await page.getByRole('link', { name: 'View drop-off orders', exact: true }).click()
  await expect(page.getByRole('cell', { name: 'Received', exact: true }).first()).toBeVisible()
})

test('staffed hours reject a reversed range and persist a valid closing time', async ({ page }) => {
  await page.goto('/operator/office-hours?branch=loop-lagoon')
  await page.getByLabel('Monday closes').fill('08:00')
  await page.getByRole('button', { name: 'Save counter hours' }).click()
  await expect(page.getByRole('alert')).toContainText('Monday closing time must be later')

  await page.getByLabel('Monday closes').fill('10:00')
  await page.getByRole('button', { name: 'Save counter hours' }).click()
  await expect(page.getByText('Counter hours saved.', { exact: true }).first()).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Monday closes')).toHaveValue('10:00')

  await page.goto('/operator/queues?branch=loop-lagoon')
  await expect(page.getByText('Closed', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Call next', exact: true })).toBeEnabled()
})

test('another owner?s case stays hidden when opened by direct link', async ({ page }) => {
  await page.goto('/operator/maintenance/M-002')
  const hidden = page.getByRole('heading', { name: 'Maintenance case unavailable' })
  await expect(hidden).toBeVisible()

  await page.getByRole('combobox', { name: 'Owner', exact: true }).click()
  await page.getByRole('option').nth(1).click()
  await page.goto('/operator/maintenance/M-002')
  await expect(page.getByRole('heading', { name: 'Dryer 02', exact: true })).toBeVisible()
  await expect(page.getByText('Case M-002', { exact: true })).toBeVisible()
  await page.goto('/operator/maintenance/M-001')
  await expect(hidden).toBeVisible()
})
