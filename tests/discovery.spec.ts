import { expect, test } from '@playwright/test'

test('a filtered washer search and comparison reflect simulated occupancy changes', async ({ page }) => {
  await page.goto('/customer/overview')
  await page.getByRole('link', { name: '12 kg and up', exact: true }).click()
  await expect(page.getByLabel('Minimum capacity')).toHaveValue('12')
  await expect(page.getByLabel('Machine status')).toHaveValue('available')
  await page.getByRole('button', { name: 'Compare Lagoon Loop Laundry', exact: true }).click()
  await page.getByRole('button', { name: 'Compare Suds & Co. Studio', exact: true }).click()
  await page.getByRole('link', { name: 'Compare shops', exact: true }).click()
  const count = page
    .getByRole('row', { name: /Washers free/ })
    .getByRole('cell')
    .first()
  await expect(count).toHaveText('3 of 6')
  await page.goto('/admin/demo')
  await page.getByLabel('Demo machine').selectOption('loop-lagoon-w01')
  await page.getByRole('button', { name: 'Start simulated cycle', exact: true }).click()
  await page.goto('/customer/compare')
  await expect(count).toHaveText('2 of 6')
})

test('small screens fit the workspace and keep the demo data label visible', async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/customer/overview')
    await page.evaluate(() => document.fonts.ready)
    await expect(page.getByText('Demo data', { exact: true }).filter({ visible: true })).toBeVisible()
    const headerFits = await page.evaluate(() => {
      const brand = document.querySelector('.mobile-wordmark')!.getBoundingClientRect()
      const actions = document.querySelector('.topbar-actions')!.getBoundingClientRect()
      return (
        brand.right <= actions.left &&
        actions.right <= innerWidth - 10 &&
        document.documentElement.scrollWidth <= innerWidth
      )
    })
    expect(headerFits).toBe(true)
    await page.getByRole('button', { name: 'More navigation', exact: true }).click()
    await expect(
      page.getByRole('dialog').getByRole('link', { name: 'Live Machines', exact: true }),
    ).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
})
