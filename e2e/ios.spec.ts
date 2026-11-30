import { expect, test } from '@playwright/test'
import { openTraining } from './helpers'

test.skip(({ isMobile }) => !isMobile, 'phone only')

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'

test('controls keep clear of the notch and the home indicator', async ({ page, context }) => {
  const cdp = await context.newCDPSession(page)
  const insets = { top: 47, topMax: 47, bottom: 34, bottomMax: 34, left: 0, leftMax: 0, right: 0, rightMax: 0 }
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets })
  await openTraining(page)
  await expect(page.locator('[data-card]')).toHaveCount(2)
  const height = page.viewportSize()!.height
  const bottom = async (sel: string) => {
    const box = (await page.locator(sel).last().boundingBox())!
    return box.y + box.height
  }
  expect(await bottom('.action')).toBeLessThanOrEqual(height - 34)
  expect((await page.locator('.burger').boundingBox())!.y).toBeGreaterThanOrEqual(47)
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBe(true)
  expect((await page.locator('svg.table').boundingBox())!.height).toBeGreaterThan(height * 0.35)
  await page.screenshot({ path: 'test-results/ios-safe-area.png' })
  // Any result panel keeps its content clear too.
  await page.locator('.action-bar .action').first().click()
  await expect(page.getByRole('status')).toBeVisible()
  await page.screenshot({ path: 'test-results/ios-safe-area-result.png' })
  expect(await bottom('.feedback .next')).toBeLessThanOrEqual(height - 34)
})

test('focusing an input does not zoom: fonts are 16px or larger', async ({ page }) => {
  await page.goto('/#/settings')
  await expect(page.locator('section.account input').first()).toBeVisible()
  const sizes = await page
    .locator('input:not([type=range]):not([type=checkbox])')
    .evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)))
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(16)
})

test.describe('in Safari on iPhone', () => {
  test.use({ userAgent: IPHONE_UA })
  test('settings explain how to install', async ({ page }) => {
    await page.goto('/#/settings')
    await expect(page.getByTestId('install-hint')).toBeVisible()
    await page.screenshot({ path: 'test-results/ios-install.png', fullPage: true })
  })
})
