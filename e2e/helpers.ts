import { expect, type Page } from '@playwright/test'

/** Training with every spot open, as for someone who skipped the lessons. */
export async function openTraining(page: Page, url = '/') {
  await page.goto(`${url}#/train`)
  await page.getByRole('button', { name: /^(Открыть всё|Open everything)$/ }).click()
  await expect(page.locator('svg.table')).toBeVisible()
}
