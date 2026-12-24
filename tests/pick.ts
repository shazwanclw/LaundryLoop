import type { Locator, Page } from '@playwright/test'

/** Opens a dropdown by its label and taps an option, as a person would. */
export async function pick(scope: Page | Locator, label: string | RegExp, option: string | RegExp) {
  const page = 'page' in scope ? scope.page() : scope
  const box = scope.getByRole('combobox', { name: label, exact: typeof label === 'string' })
  // Scrolling closes a menu, so settle first.
  await box.scrollIntoViewIfNeeded()
  await box.click()
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click()
}
