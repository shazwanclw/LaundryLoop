import { expect, test, type Page } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, storageState: { cookies: [], origins: [] } })

const washer = '/customer/laundromats/loop-lagoon/machines/loop-lagoon-w02'

async function logIn(page: Page, username: string, password: string) {
  await page.getByLabel('Username').fill(username)
  await page.locator('input[name=password]').fill(password)
  await page.getByRole('button', { name: 'Log in', exact: true }).click()
}
async function openMenu(page: Page) {
  await page.getByRole('button', { name: 'More navigation' }).click()
  return page.getByRole('dialog')
}

test('the app opens on Log in, and a guest gets straight in and stays in', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Log in', level: 1 })).toBeVisible()
  await expect(page.locator('body')).not.toContainText(/demo|prototype|dummy|admin/i)
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  await expect(page).toHaveURL(/\/customer\/overview$/)
  await page.reload()
  await expect(page.getByRole('search')).toBeVisible()
})

test('a shared link opens its own page after the login page', async ({ page }) => {
  await page.goto(washer)
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  await expect(page).toHaveURL(new RegExp(`${washer}$`))
  await expect(page.getByRole('heading', { name: 'Washer 02', level: 1 })).toBeVisible()
})

test('View as opens the business view straight away, for the same shop as the business login', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  await (await openMenu(page)).getByRole('button', { name: 'Business owner' }).click()
  await expect(page).toHaveURL(/\/operator\/overview$/)
  await expect(page.locator('.scope-shop')).toContainText('Lagoon Loop Laundry')
  await expect(page.locator('#main-content')).not.toContainText(/PJS Spin House|Loop Laundry Geo/)
  await page.goBack()
  await expect(page).toHaveURL(/\/customer\/overview$/)
})

test('a business account sees only its own shop, and logging out closes it', async ({ page }) => {
  await page.goto('/')
  await logIn(page, 'admin', 'wrong')
  await expect(page.getByRole('alert')).toContainText('isn’t right')
  await logIn(page, ' Admin ', 'admin')
  await expect(page).toHaveURL(/\/operator\/overview$/)
  await expect(page.locator('.scope-shop')).toContainText('Lagoon Loop Laundry')
  for (const path of ['overview', 'machines', 'maintenance', 'checks', 'queues', 'drop-off-orders', 'analytics', 'branches', 'integrations', 'settings', 'office-hours', 'notifications']) {
    await page.goto(`/operator/${path}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.locator('#main-content')).not.toContainText(/PJS Spin House|Loop Laundry Geo/)
  }
  await page.goto('/operator/machines/pjs-spin-w01')
  await expect(page.getByRole('heading', { name: 'Machine unavailable' })).toBeVisible()

  // The other views stay one tap away.
  await (await openMenu(page)).getByRole('button', { name: 'Administrator' }).click()
  await expect(page).toHaveURL(/\/admin\/overview$/)
  await (await openMenu(page)).getByRole('button', { name: 'Business owner' }).click()
  await expect(page).toHaveURL(/\/operator\//)

  await (await openMenu(page)).getByRole('button', { name: 'Log out' }).click()
  await expect(page).toHaveURL(/\/login$/)
  await page.goBack()
  await expect(page.getByLabel('Username')).toBeVisible()
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  await expect(page).toHaveURL(/\/customer\/overview$/)
})

test('registering explains mistakes, opens the app and keeps no password', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Register' }).click()
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('alert')).toHaveCount(3)
  await page.locator('input[name=name]').fill('Mei Ling')
  await page.getByLabel('Username').fill('admin')
  await page.locator('input[name=password]').fill('sudsy-secret-1')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('alert')).toContainText('taken')
  await page.getByLabel('Username').fill('meiling')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('Welcome, Mei Ling')).toBeVisible()
  const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, location.href]))
  expect(kept).not.toContain('sudsy-secret-1')

  await (await openMenu(page)).getByRole('button', { name: 'Log out' }).click()
  await logIn(page, 'meiling', 'sudsy-secret-1')
  await expect(page.getByText('Welcome back, Mei Ling')).toBeVisible()
})

test('the demo counts down, finishes the laundry and resets to the same start', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  const start = () => page.evaluate(() => JSON.parse(localStorage.getItem('laundryloop.workspace.v1')!).ws)
  let first: unknown
  for (let take = 0; take < 2; take++) {
    await page.goto('/admin/controls')
    await expect(page.locator('.demo-next li').first()).toContainText(/Washer 02.*8 min/s)
    await page.getByText('30×', { exact: true }).click()
    await page.getByRole('button', { name: 'Start demo' }).click()
    await expect(page.locator('.demo-next li').first()).toContainText(/Washer 02.*7:\d\d/s)
    await page.goto(washer)
    await page.getByRole('button', { name: 'Add to My Laundry' }).click()
    await page.goto('/customer/my-laundry')
    await expect(page.locator('.laundry-card')).toContainText(/\d:\d\d/)
    await expect(page.locator('.laundry-card')).toContainText('Cycle finished', { timeout: 20_000 })
    await page.goto('/customer/notifications')
    await expect(page.getByText('Washer 02 · Cycle complete').first()).toBeVisible()
    await page.goto('/customer/laundromats/loop-lagoon')
    await page.goto('/admin/controls')
    await page.getByRole('button', { name: 'Reset demo' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Reset demo' }).click()
    await expect(page.getByText('Ready to start')).toBeVisible()
    await expect(page.locator('.demo-next li').first()).toContainText(/Washer 02.*8 min/s)
    expect(await page.evaluate(() => localStorage.getItem('laundryloop-recent-shops'))).toBeNull()
    const now = await start()
    first ??= now
    expect(now).toEqual(first)
  }
})
