import { expect, test } from '@playwright/test'

test('a filtered washer search and comparison reflect a cycle starting', async ({ page }) => {
  await page.goto('/customer/overview')
  await page.getByRole('link', { name: '12 kg and up', exact: true }).click()
  await expect(page.getByLabel('Minimum capacity')).toHaveValue('12')
  await expect(page.getByLabel('Free now')).toBeChecked()
  await page.getByRole('button', { name: 'Compare Lagoon Loop Laundry', exact: true }).click()
  await page.getByRole('button', { name: 'Compare Suds & Co. Studio', exact: true }).click()
  await page.getByRole('link', { name: 'Compare shops', exact: true }).click()
  const count = page
    .getByRole('row', { name: /Washers free/ })
    .getByRole('cell')
    .first()
  await expect(count).toHaveText('3 of 6')
  await page.goto('/admin/controls')
  await page.getByRole('combobox', { name: 'Machine', exact: true }).selectOption('loop-lagoon-w01')
  await page.getByRole('button', { name: 'Start cycle', exact: true }).click()
  await page.goto('/customer/compare')
  await expect(count).toHaveText('2 of 6')
})

test('small screens fit the workspace without demo or coursework wording', async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/customer/overview')
    await page.evaluate(() => document.fonts.ready)
    await expect(page.getByRole('search')).toBeVisible()
    const photo = page.locator('.place-photo img').first()
    await photo.scrollIntoViewIfNeeded()
    await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(960)
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect(page.locator('body')).not.toContainText(/demo|prototype|CSC3024|supabase/i)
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
    const sheet = page.getByRole('dialog', { name: 'Filters' })
    await sheet.getByRole('button', { name: /^Show \d+/ }).click()
    await expect(sheet).toHaveCount(0)
    await page.getByRole('button', { name: 'Clear search' }).click()
    await expect(search).toHaveValue('')
    await expect(search).toBeFocused()
  }
})

test('phone shop pages split machines, busy times and shop info into tabs', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/customer/laundromats/loop-lagoon')
  const glance = page.getByRole('region', { name: 'Free machines right now' })
  await expect(glance).toContainText('3 of 6')
  const machines = page.getByRole('heading', { name: 'Machines at this shop' })
  await expect(machines).toBeVisible()
  await page.getByRole('button', { name: 'Busy times', exact: true }).click()
  await expect(machines).toBeHidden()
  await expect(page.getByRole('figure', { name: 'Typical machine use by hour' })).toBeVisible()
  await page.getByRole('button', { name: 'Shop info', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Report an issue', exact: true })).toBeVisible()
  await expect(glance).toBeVisible()
})

test('quick filters narrow the shop list on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/customer/explore')
  const chips = page.getByRole('group', { name: 'Quick filters' })
  const free = chips.getByRole('button', { name: 'Free now' })
  await free.click()
  await chips.getByRole('button', { name: 'Dryers' }).click()
  await expect(free).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/state=available/)
  await expect(page).toHaveURL(/type=dryer/)
  await free.click()
  await expect(page).not.toHaveURL(/state=available/)
})

test('the phone menu switches between roles', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/customer/overview')
  await page.getByRole('button', { name: 'More navigation' }).click()
  await page.getByRole('group', { name: 'View as' }).getByRole('button', { name: 'Operator' }).click()
  await expect(page).toHaveURL(/\/operator\/overview/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('Find laundry lists shops only and old machine links lead there', async ({ page }) => {
  await page.goto('/customer/machines')
  await expect(page).toHaveURL(/\/customer\/explore$/)
  await expect(page.getByRole('heading', { name: 'Find laundry', level: 1 })).toBeVisible()
  await expect(page.getByRole('main').getByRole('link', { name: 'Machines', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Filters', exact: true }).click()
  await page.getByRole('combobox', { name: 'Machine type', exact: true }).selectOption('dryer')
  await page.getByRole('checkbox', { name: 'Free now' }).click()
  await expect(page).toHaveURL(/type=dryer/)
  await expect(page).toHaveURL(/state=available/)
  await expect(page.getByRole('status').filter({ hasText: /laundromats?$/ })).not.toHaveText('30 laundromats')
})

test('the phone map keeps the chosen pin and the shop card in step', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/customer/explore?view=map')
  const map = page.getByRole('region', { name: 'Bandar Sunway shop map' })
  const lagoon = map.getByRole('button', { name: /^Lagoon Loop Laundry/ })
  await expect(lagoon).toHaveAttribute('aria-pressed', 'true')
  const kapas = map.getByRole('button', { name: /^Kapas Wash House/ })
  await kapas.dispatchEvent('click')
  await expect(kapas).toHaveAttribute('aria-pressed', 'true')
  const card = map.getByRole('link', { name: /Kapas Wash House/ })
  await expect(card).toBeInViewport({ ratio: 0.9 })
  await expect(lagoon).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: 'List' }).click()
  await expect(page).not.toHaveURL(/view=map/)
})
