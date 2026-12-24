import type { Locator, Page } from '@playwright/test'

/** Opens a dropdown by its label and taps an option, as a person would. */
export async function pick(scope: Page | Locator, label: string | RegExp, option: string | RegExp) {
  const page = 'page' in scope ? scope.page() : scope
  await scope.getByRole('combobox', { name: label, exact: typeof label === 'string' }).click()
  await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click()
}
