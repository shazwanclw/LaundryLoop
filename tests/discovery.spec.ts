import { expect, test } from '@playwright/test'
import { pick } from './pick'

test('a filtered washer search and comparison reflect a cycle starting', async ({ page }) => {
  await page.goto('/customer/overview')
  await page.getByRole('link', { name: '12 kg and up', exact: true }).click()
  await expect(page).toHaveURL(/capacity=12/)
  await expect(page.getByText('Washers · 12 kg and up · Free now · Open now')).toBeVisible()
  await page.getByRole('button', { name: 'Compare Lagoon Loop Laundry', exact: true }).click()
  await page.getByRole('button', { name: 'Compare Suds & Co. Studio', exact: true }).click()
  await page.getByRole('link', { name: 'Compare shops', exact: true }).click()
  const count = page
    .getByRole('row', { name: /Washers free/ })
    .getByRole('cell')
    .first()
  await expect(count).toHaveText('3 of 6')
  await page.goto('/admin/controls')
  await pick(page, 'Machine', /^Washer 01/)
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
  const filter = page.getByRole('button', { name: /^Filter machines/ })
  await expect(filter).toHaveAccessibleName('Filter machines, 3 on')
  await page.getByRole('button', { name: 'Show all machines' }).click()
  await expect(filter).toHaveAccessibleName('Filter machines')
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
  await page.getByRole('group', { name: 'View as' }).getByRole('button', { name: 'Business owner' }).click()
  await expect(page).toHaveURL(/\/operator\/overview/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('Find laundry lists shops only and old machine links lead there', async ({ page }) => {
  await page.goto('/customer/machines')
  await expect(page).toHaveURL(/\/customer\/explore$/)
  await expect(page.getByRole('heading', { name: 'Find laundry', level: 1 })).toBeVisible()
  await expect(page.getByRole('main').getByRole('link', { name: 'Machines', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Filters', exact: true }).click()
  await pick(page, 'Machine type', 'Dryer')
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

test('the machine filter applies at once, survives a tap outside and undoes on Cancel', async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 700 })
    await page.goto('/customer/laundromats/loop-lagoon')
    const cards = page.locator('.discovery-machine-card')
    await expect(cards).toHaveCount(10)
    const open = page.getByRole('button', { name: /^Filter machines/ })
    await open.click()
    const popup = page.getByRole('dialog', { name: 'Filter machines' })
    const box = (await popup.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    expect(box.y + box.height).toBeLessThanOrEqual(700)
    await popup.getByRole('group', { name: 'Type' }).getByRole('radio', { name: 'Dryers' }).check()
    await expect(cards).toHaveCount(4)
    await page.mouse.click(4, 4)
    await expect(popup).toHaveCount(0)
    await expect(cards).toHaveCount(4)
    await open.click()
    await popup.getByRole('group', { name: 'Status' }).getByRole('radio', { name: 'Available' }).check()
    await expect(cards).toHaveCount(1)
    await popup.getByRole('button', { name: 'Cancel' }).click()
    await expect(cards).toHaveCount(4)
    await open.click()
    await popup.getByRole('group', { name: 'Type' }).getByRole('radio', { name: 'Any' }).check()
    await popup.getByRole('button', { name: 'OK' }).click()
    await expect(cards).toHaveCount(10)
    await expect(open).toBeFocused()
  }
})

test('shop actions fit one row with Report at the right edge', async ({ page }) => {
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 844 })
    for (const [shop, actions] of [['loop-lagoon', 3], ['shop-04', 2]] as const) {
      await page.goto(`/customer/laundromats/${shop}`)
      const row = page.locator('.pill-actions')
      await expect(row.locator('.button')).toHaveCount(actions)
      const fit = await row.evaluate((element) => {
        const last = element.lastElementChild!.getBoundingClientRect()
        const box = element.getBoundingClientRect()
        return { overflow: element.scrollWidth - element.clientWidth, gap: Math.round(box.right - last.right) }
      })
      expect(fit).toEqual({ overflow: 0, gap: 0 })
      await expect(row.getByRole('link', { name: 'Report' })).toBeVisible()
      await expect(page.getByRole('main')).not.toContainText(/Compare|Updated|Vendor API/)
    }
  }
})

test('dropdown menus stay on the screen and work from the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/customer/explore')
  const sort = page.getByRole('combobox', { name: 'Sort laundromats' })
  await sort.click()
  const menu = page.getByRole('listbox')
  const box = (await menu.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(8)
  expect(box.x + box.width).toBeLessThanOrEqual(312)
  expect(box.y + box.height).toBeLessThanOrEqual(640)
  await page.mouse.click(5, 5)
  await expect(menu).toHaveCount(0)
  await expect(sort).toHaveText('Nearest first')
  await sort.press('ArrowDown')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await expect(sort).toHaveText('Soonest estimated finish')
  await sort.press('Enter')
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(sort).toBeFocused()
})

test('back returns to the same place in Find laundry with its sorting, page and filters', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/customer/explore')
  await pick(page, 'Sort laundromats', 'Lowest price')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await page.evaluate(() => window.scrollTo(0, 1300))
  const card = page.locator('.place').nth(4)
  const name = await card.getByRole('heading').innerText()
  await card.getByRole('link', { name: 'View shop' }).click()
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await page.getByRole('button', { name: 'Shop info' }).click()
  await page.getByRole('link', { name: 'Report an issue' }).click()
  await page.getByRole('link', { name: 'Cancel' }).click()
  await expect(page.getByRole('button', { name: 'Shop info' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('link', { name: 'Back to Find laundry' }).click()
  await expect(page.getByRole('combobox', { name: 'Sort laundromats' })).toHaveText('Lowest price')
  await expect(page.getByText('9–16 of 30')).toBeVisible()
  await expect(card.getByRole('heading')).toHaveText(name)
  await expect(card.getByRole('link', { name: 'View shop' })).toBeInViewport()
})

test('back restores Home, its sideways rows and the shops viewed on the way', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/customer/overview')
  await expect(page.getByText('Shops you open or use will show up here.')).toBeVisible()
  await expect(page.getByRole('button', { name: /pause|play/i })).toHaveCount(0)
  await page.evaluate(() => {
    window.scrollTo(0, 300)
    document.querySelector('.nearby-grid')!.scrollLeft = 296
  })
  const second = page.locator('.nearby-grid article').nth(1)
  const name = await second.getByRole('heading').innerText()
  // A real press would let Playwright scroll the page first.
  await second.getByRole('link').dispatchEvent('click')
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  await page.goBack()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(300)
  expect(await page.evaluate(() => document.querySelector('.nearby-grid')!.scrollLeft)).toBe(296)
  const recent = page.getByRole('region', { name: 'Recently viewed' })
  await expect(recent.getByRole('link')).toHaveCount(1)
  await expect(recent.getByRole('link', { name })).toBeVisible()
})

test('Find cards show free washers and dryers in tiles that fit every phone', async ({ page }) => {
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/customer/explore')
    await page.evaluate(() => document.fonts.ready)
    const tiles = page.locator('#shop-card-loop-lagoon .free-tiles li')
    await expect(tiles).toHaveText(['3 washers free from RM 4.00', '1 dryer free from RM 3.00'])
    const clipped = await page.locator('.free-tiles p').evaluateAll((lines) => lines.filter((line) => line.scrollWidth > line.clientWidth).length)
    expect(clipped).toBe(0)
  }
  // A shop that opens later says what it has, not how many are free.
  await expect(page.locator('#shop-card-shop-06 .free-tiles li').first()).toHaveText('7 washers from RM 5.00')
  await page.goto('/customer/explore?type=dryer')
  await expect(page.locator('#shop-card-loop-lagoon .free-tiles li')).toHaveText(['1 dryer free from RM 3.00'])
})
