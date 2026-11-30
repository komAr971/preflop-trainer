import { expect, type Page } from '@playwright/test'

/** Training with every spot open, as for someone who skipped the lessons. */
export async function openTraining(page: Page, url = '/') {
  await page.goto(`${url}#/train`)
  await page.getByRole('button', { name: /^(Открыть всё|Open everything)$/ }).click()
  await expect(page.locator('svg.table')).toBeVisible()
}

/** The daily goal as stored on disk: a reload right after a change would cut the write short. */
export const savedGoal = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open('preflop-trainer')
        open.onsuccess = () => {
          const get = open.result.transaction('meta').objectStore('meta').get('settings')
          get.onsuccess = () => {
            open.result.close()
            resolve(get.result?.value?.dailyGoal)
          }
        }
      }),
  )
