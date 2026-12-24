import { expect, test } from '@playwright/test'

const branch = 'loop-lagoon'
const machine = `${branch}-w02`
const machinePath = `/customer/laundromats/${branch}/machines/${machine}`

test('a customer can correct the receipt code and enable a session alert', async ({ page }) => {
  await page.goto(machinePath)
  await page.getByRole('button', { name: 'Track my laundry', exact: true }).click()
  const code = page.getByRole('textbox', { name: 'Session code' })
  await code.fill('WRONG-CODE')
  await page.getByRole('button', { name: 'Link session', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible()
  await code.fill('LOOP-4281')
  await page.getByRole('button', { name: 'Link session', exact: true }).click()
  await expect(page).toHaveURL(/\/customer\/my-laundry/)
  await expect(page.getByText('Verified session', { exact: true })).toBeVisible()
  const alerts = page.getByRole('checkbox', { name: 'In-app completion alert' })
  await alerts.uncheck()
  await expect(alerts).not.toBeChecked()
  await alerts.check()
  await page.reload()
  await expect(alerts).toBeChecked()

  await page.goto(`/admin/controls?shop=${branch}&machine=${machine}`)
  await page.getByRole('button', { name: 'Finish cycle', exact: true }).click()
  await page.goto('/customer/notifications')
  const completion = page.getByRole('link', { name: /Washer 02 · Cycle complete/ })
  await expect(completion).toHaveCount(1)
  await completion.click()
  await expect(page.getByText('Collect your laundry from the machine.')).toBeVisible()
  await page.goto(machinePath)
  await expect(page.getByText('Cycle finished', { exact: true })).toBeVisible()
})

test('a customer can review and revisit a machine report', async ({ page }) => {
  await page.goto(`/customer/reports/new?shop=${branch}&machine=${machine}`)
  await expect(page.getByRole('combobox', { name: 'Machine', exact: true })).toHaveValue(machine)
  await page.getByLabel('Issue category').selectOption('Not starting')
  await page.getByLabel('Describe the issue').fill('The start button clicks but the drum stays still.')
  await page.getByRole('button', { name: 'Review report', exact: true }).click()
  await expect(page.getByText('The start button clicks but the drum stays still.')).toBeVisible()
  await page.getByRole('button', { name: 'Submit report', exact: true }).click()
  await expect(page).toHaveURL(/\/customer\/reports\/R-/)
  await expect(page.getByText('Pending review', { exact: false }).first()).toBeVisible()
  await page.reload()
  await expect(page.getByText('The start button clicks but the drum stays still.')).toBeVisible()
})

test('an estimated reminder can end while the machine remains in use', async ({ page }) => {
  const unsupported = '/customer/laundromats/pjs-spin/machines/pjs-spin-w02'
  await page.goto(unsupported)
  await expect(page.getByRole('button', { name: 'Track my laundry', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Set an estimated reminder', exact: true }).click()
  await page.getByLabel('Remind me in minutes').fill('1')
  await page.getByRole('button', { name: 'Set reminder', exact: true }).click()
  await expect(page.getByText('Estimated reminder', { exact: true })).toBeVisible()

  await page.goto('/admin/controls')
  await page.getByLabel('Minutes to advance').fill('1')
  await page.getByRole('button', { name: 'Advance time', exact: true }).click()
  await page.goto('/customer/notifications')
  await page.getByRole('link', { name: /Estimated laundry reminder/ }).click()
  await expect(page.getByText('Reminder due', { exact: true })).toBeVisible()
  await page.goto(unsupported)
  await expect(page.getByText('In use', { exact: true })).toBeVisible()
})

test('a confirmed drop-off ticket is visible after reload and can be cancelled', async ({ page }) => {
  await page.goto(`/customer/drop-off/${branch}`)
  await page.getByRole('button', { name: 'Join queue', exact: true }).click()
  await page.getByRole('button', { name: 'Review ticket', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm and join', exact: true }).click()
  await expect(page).toHaveURL(/\/customer\/my-queue/)
  await expect(page.getByText('People ahead', { exact: true })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Cancel ticket', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel ticket', exact: true }).click()
  await expect(page.getByText('Cancelled', { exact: true }).first()).toBeVisible()
})

test('a customer cannot join after staffed hours, even from a saved join link', async ({ page }) => {
  await page.goto('/admin/controls')
  await page.getByRole('button', { name: 'After hours', exact: true }).click()
  await page.goto(`/customer/drop-off/${branch}?join=1`)
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Next opening')
  await expect(page.getByRole('button', { name: 'Confirm and join', exact: true })).toHaveCount(0)
})

test('a staff handover updates the customer ticket and creates a single receipt', async ({ page }) => {
  await page.goto(`/customer/drop-off/${branch}`)
  await page.getByRole('button', { name: 'Join queue', exact: true }).click()
  await page.getByRole('button', { name: 'Review ticket', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm and join', exact: true }).click()
  const ticketURL = page.url()
  await expect(page.locator('.activity-ticket').getByText('Q-006', { exact: true })).toBeVisible()
  await expect(page.locator('.activity-ticket').getByText('2', { exact: true })).toBeVisible()

  await page.goto(`/operator/queues?branch=${branch}`)
  const dialog = page.getByRole('dialog')
  for (let index = 0; index < 2; index++) {
    await page.getByRole('button', { name: 'Call next', exact: true }).click()
    await page.getByRole('button', { name: 'Mark no-show', exact: true }).click()
    await dialog.getByRole('button', { name: 'Mark no-show', exact: true }).click()
  }
  await page.getByRole('button', { name: 'Call next', exact: true }).click()

  await page.goto(ticketURL)
  await expect(page.getByText('It’s your turn. Show this ticket to the counter staff.')).toBeVisible()

  await page.goto(`/operator/queues?branch=${branch}`)
  await page.getByRole('button', { name: 'Start handover', exact: true }).click()
  await page.getByRole('button', { name: 'Complete handover', exact: true }).click()
  await dialog.getByRole('button', { name: 'Complete handover', exact: true }).click()

  await page.goto(ticketURL)
  await expect(page.getByRole('heading', { name: 'Drop-off receipts' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /^D-\d+$/ })).toHaveCount(1)
  await expect(page.getByText('Handed over', { exact: true })).toBeVisible()
})

test('a failed maintenance check remains restricted and public updates exclude staff notes', async ({ page }) => {
  const issue = 'The door latch works intermittently after pressing Start.'
  await page.goto(`/customer/reports/new?shop=${branch}&machine=${machine}`)
  await page.getByLabel('Issue category').selectOption('Door error')
  await page.getByLabel('Describe the issue').fill(issue)
  await page.getByRole('button', { name: 'Review report', exact: true }).click()
  await page.getByRole('button', { name: 'Submit report', exact: true }).click()
  await expect(page).toHaveURL(/\/customer\/reports\/R-/)
  const reportURL = page.url()
  await page.goto(`/operator/maintenance?branch=${branch}`)
  await page.getByLabel('Search cases').fill(issue)
  const matchingCase = page.getByRole('link', { name: /M-\d+ · Door error/ })
  await expect(matchingCase).toHaveCount(1)
  await matchingCase.click()
  const dialog = page.getByRole('dialog')
  const update = async (name: string, note?: string, field = 'Notes') => {
    await page.getByRole('button', { name, exact: true }).click()
    if (note) await dialog.getByLabel(field, { exact: true }).fill(note)
    await dialog.getByRole('button', { name, exact: true }).click()
  }

  await update('Start investigation')
  await page.getByRole('button', { name: 'Confirm fault', exact: true }).click()
  await dialog.getByLabel('Assign technician').fill('Aina')
  await dialog.getByRole('button', { name: 'Confirm fault', exact: true }).click()
  await update('Restrict machine', 'Latch check needed.', 'Restriction reason')
  await update('Record repair', 'Internal service note for Aina.')
  await update('Fail verification', 'First cycle test failed.')
  await expect(page.getByText('Machine restricted', { exact: true })).toBeVisible()
  const caseURL = page.url()

  await page.goto(machinePath)
  await expect(page.getByText('Out of service', { exact: true })).toBeVisible()
  await page.goto(reportURL)
  await expect(page.getByText('Staff found that the machine needs further work.')).toBeVisible()
  await expect(page.getByText('Internal service note for Aina.')).toHaveCount(0)

  await page.goto(caseURL)
  await update('Record repair', 'Replacement latch fitted.')
  await update('Pass verification', 'Test cycle confirmed.')
  await page.goto(reportURL)
  await expect(page.getByText('Resolved', { exact: true })).toBeVisible()
  await expect(page.getByText('Staff verified the repair and resolved this case.')).toBeVisible()
})

test('customers choose their notifications and the choice is kept', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/customer/notifications')
  await page.getByRole('link', { name: 'Customise' }).click()
  const cycle = page.getByRole('switch', { name: 'Cycle finished' })
  await expect(cycle).toBeChecked()
  await cycle.click()
  await page.getByRole('radio', { name: '10 min' }).check()
  await page.reload()
  await expect(cycle).not.toBeChecked()
  await expect(page.getByRole('switch', { name: 'Queue turn' })).toBeChecked()
  await expect(page.getByRole('radio', { name: '10 min' })).toBeChecked()
})

test('the drop-off list keeps waiting times for the shop page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/customer/drop-off')
  const cards = page.locator('.activity-counter-card')
  await expect(cards).toHaveCount(8)
  await expect(cards.getByText('Estimated counter wait')).toHaveCount(0)
  await cards.first().getByRole('link', { name: 'View service' }).click()
  await expect(page.getByText('Estimated counter wait')).toBeVisible()
})
