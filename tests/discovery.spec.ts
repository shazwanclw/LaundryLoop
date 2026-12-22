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
    const photo = page.locator('.hero-photo')
    await expect(photo).toBeVisible()
    await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1536)
    const photoBounds = (await photo.boundingBox())!
    const searchBounds = (await page.getByRole('search').boundingBox())!
    expect(photoBounds.width / photoBounds.height).toBeCloseTo(1.5, 1)
    expect(photoBounds.y).toBeGreaterThan(searchBounds.y + searchBounds.height)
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
      page.getByRole('dialog').getByRole('link', { name: 'Find laundry', exact: true }),
    ).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
})

test('a customer can inspect matching washers and then see every machine at the shop', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/customer/overview')
  await page.getByRole('link', { name: '12 kg and up' }).click()
  await page.getByRole('link', { name: 'View machines' }).first().click()
  await expect(page.getByLabel('Machine type', { exact: true })).toHaveValue('washer')
  await expect(page.getByLabel('Minimum capacity')).toHaveValue('12')
  await expect(page.getByLabel('Machine status')).toHaveValue('available')
  await page.getByRole('button', { name: 'Show all machines' }).click()
  await expect(page.getByLabel('Machine type', { exact: true })).toHaveValue('any')
  await expect(page.getByLabel('Minimum capacity')).toHaveValue('0')
  await expect(page.getByLabel('Machine status')).toHaveValue('any')
})

test('nearby shops show the same quieter hour as their all-days chart', async ({ page }) => {
  await page.goto('/customer/overview')
  const shop = page.locator('.nearby-grid article').first()
  const hint = shop.getByText(/Usually quieter/)
  await expect(hint).toBeVisible()
  const time = await hint.locator('strong').innerText()
  await shop.getByRole('link', { name: 'View shop' }).click()
  await expect(page.getByRole('heading', { name: 'Typical busy hours' })).toBeVisible()
  await expect(page.getByText(/Usually quieter/)).toContainText(time)
})

test('customer search and filters work on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  for (const [path, label, filter] of [
    ['explore', 'Search laundromats', 'Minimum capacity'],
    ['drop-off', 'Search drop-off counters', 'Service'],
  ]) {
    await page.goto('/customer/' + path)
    const search = page.getByRole('searchbox', { name: label })
    const filters = page.getByRole('button', { name: 'Filters', exact: true })
    await expect(filters).toHaveAttribute('aria-expanded', 'false')
    await search.pressSequentially('LaGoon Loop')
    await expect(page.getByRole('heading', { name: 'Lagoon Loop Laundry', exact: true })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Suds & Co. Studio', exact: true })).toHaveCount(0)
    await filters.click()
    await expect(page.getByRole('combobox', { name: filter, exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    await page.getByRole('button', { name: 'Clear search' }).click()
    await expect(search).toHaveValue('')
    await expect(search).toBeFocused()
  }
})
