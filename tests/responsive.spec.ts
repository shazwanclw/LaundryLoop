import { expect, test } from '@playwright/test'

for (const viewport of [{ width: 320, height: 640 }, { width: 834, height: 1194 }, { width: 1024, height: 768 }]) {
  test(`core pages fit a ${viewport.width}px viewport`, async ({ page }) => {
    await page.setViewportSize(viewport)
    for (const route of [
      '/customer/explore', '/customer/notifications', '/customer/usage',
      '/operator/office-hours', '/operator/analytics', '/admin/controls',
    ]) {
      await page.goto(route)
      await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      const overflow = await page.evaluate(() =>
        document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(overflow, route).toBeLessThanOrEqual(1)
    }
  })
}

test('tablet navigation works after rotating between compact and desktop layouts', async ({ page }) => {
  await page.setViewportSize({ width: 834, height: 1194 })
  await page.goto('/customer/overview')
  const menu = page.getByRole('button', { name: 'More navigation' })
  const closeNavigation = page.getByRole('dialog', { name: 'Customer navigation' })
  await menu.click()
  await expect(closeNavigation).toBeVisible()
  await page.setViewportSize({ width: 1194, height: 834 })
  await expect(closeNavigation).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: 'Customer navigation' })).toBeVisible()
  await page.setViewportSize({ width: 834, height: 1194 })
  await expect(menu).toHaveAttribute('aria-expanded', 'false')
  await menu.click()
  await closeNavigation.getByRole('link', { name: 'Find laundry' }).click()
  await expect(page.getByRole('heading', { name: 'Find laundry', level: 1 })).toBeVisible()
})

test('operator machine results open as cards on phones and the full table can scroll', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/operator/machines')
  await expect(page.getByRole('combobox', { name: 'Status' })).toHaveCount(0)
  const filter = page.getByRole('button', { name: /^Filter machines/ })
  await filter.click()
  const popup = page.getByRole('dialog', { name: 'Filter machines' })
  await expect(popup.getByRole('radio', { name: 'Cards' })).toBeChecked()
  await popup.getByText('Dryers', { exact: true }).click()
  await popup.getByText('Table', { exact: true }).click()
  // Choices apply at once, and a tap outside keeps them.
  await page.mouse.click(5, 5)
  await expect(popup).toHaveCount(0)
  await expect(filter).toHaveAccessibleName('Filter machines, 1 on')
  const table = page.getByRole('region', { name: 'Machine results' })
  await expect(table).toBeVisible()
  await table.focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => table.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0)
})
