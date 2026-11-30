import { expect, test, type Page } from '@playwright/test'
import { parseChart, type Action } from '../src/core/chart'
import { correctActions } from '../src/core/trainer'
import { starterChart } from '../src/data/starterChart'

const parsed = parseChart(starterChart)
if (!parsed.ok) throw new Error(parsed.errors.join())
const { chart } = parsed

const ORDER = 'AKQJT98765432'

/** The hand on the table. */
async function current(page: Page) {
  const cards = page.locator('[data-card]')
  await expect(cards).toHaveCount(2)
  const spot = (await page.getByTestId('spot-text').getAttribute('data-spot'))!
  const [a, b] = await cards.evaluateAll((els) => els.map((e) => e.getAttribute('data-card')!))
  const [hi, lo] = [a, b].sort((x, y) => ORDER.indexOf(x[0]) - ORDER.indexOf(y[0]))
  const hand = hi[0] === lo[0] ? hi[0] + lo[0] : hi[0] + lo[0] + (hi[1] === lo[1] ? 's' : 'o')
  return { spot, hand }
}

async function answer(page: Page, ok: boolean) {
  const { spot, hand } = await current(page)
  const right = correctActions(chart.spots.get(spot)!.hands.get(hand)!)
  const shown = await page.locator('.action-bar .action').evaluateAll((els) => els.map((e) => /action-(fold|call|raise)/.exec(e.className)![1]))
  const action = shown.find((a) => right.includes(a as Action) === ok)!
  await page.locator(`.action-${action}`).click()
}

async function exam(page: Page, count: number, mistakes = 0) {
  for (let i = 0; i < count; i++) {
    await expect(page.getByTestId('lesson-count')).toHaveText(`${i}/${count}`)
    await answer(page, i >= mistakes)
    await expect(page.getByRole('status')).toHaveCount(0)
  }
}

const noSideScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

test('a whole lesson: table, easy hands with a hint, borders, exam; the next lesson opens', async ({ page }, info) => {
  test.setTimeout(90_000)
  await page.goto('/')
  await expect(page.getByTestId('item-rfi:UTG')).toHaveAttribute('data-status', 'open')
  await expect(page.getByTestId('item-rfi:HJ')).toHaveAttribute('data-status', 'locked')
  expect(await noSideScroll(page)).toBe(true)
  await page.screenshot({ path: `test-results/learn-path-${info.project.name}.png`, fullPage: true })

  // Training is closed until something is passed.
  await page.goto('/#/train')
  await expect(page.getByTestId('train-locked')).toBeVisible()
  await page.goto('/#/')

  await page.getByRole('button', { name: /^(Продолжить|Continue)/ }).click()
  await expect(page.getByTestId('landmarks').locator('li')).toHaveCount(3)
  await page.screenshot({ path: `test-results/learn-look-${info.project.name}.png`, fullPage: true })
  await page.getByRole('button', { name: /^(Начать урок|Start the lesson)/ }).click()

  await page.getByRole('button', { name: /^(Подсказка|Hint)$/ }).click()
  await page.screenshot({ path: `test-results/learn-hint-${info.project.name}.png` })
  await page.getByRole('button', { name: /^(Понятно|Got it)$/ }).click()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `test-results/learn-easy-${info.project.name}.png` })
  if (info.project.name === 'mobile') {
    expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBe(true)
    await expect(page.locator('.action').last()).toBeInViewport({ ratio: 1 })
    expect((await page.locator('svg.table').boundingBox())!.height).toBeGreaterThan(page.viewportSize()!.height * 0.4)
  }
  // A mistake explains itself and comes back later.
  await answer(page, false)
  await expect(page.getByTestId('mistake-modal')).toBeVisible()
  await page.getByRole('button', { name: /^(Дальше|Next)/ }).click()

  const step = page.locator('.lesson-step')
  while (!/^(Зачёт|Exam)$/.test((await step.textContent())!)) {
    await answer(page, true)
    await expect(page.getByRole('status')).toBeVisible()
    await expect(page.getByRole('status')).toBeHidden()
  }
  await exam(page, 20)
  await expect(page.getByTestId('lesson-result')).toHaveAttribute('data-passed', 'true')
  await page.screenshot({ path: `test-results/learn-passed-${info.project.name}.png`, fullPage: true })
  await page.getByRole('button', { name: /^(К урокам|To lessons)/ }).click()
  await expect(page.getByTestId('item-rfi:UTG')).toHaveAttribute('data-status', 'passed')
  await expect(page.getByTestId('item-rfi:HJ')).toHaveAttribute('data-status', 'open')
  await expect(page.getByTestId('learn-progress')).toContainText('1')

  // Kept after a reload; training deals the passed spot.
  await page.reload()
  await expect(page.getByTestId('item-rfi:UTG')).toHaveAttribute('data-status', 'passed')
  await page.goto('/#/train')
  await expect(page.getByTestId('spot-text')).toHaveAttribute('data-spot', 'rfi:UTG')
})

test('"pass now": a failed exam shows the mistakes at the end, the retake brings them back', async ({ page }, info) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^(Сдать сразу|Pass now)$/ }).click()
  const first = await current(page)
  await exam(page, 20, 2)
  await expect(page.getByTestId('lesson-result')).toHaveAttribute('data-passed', 'false')
  await expect(page.getByTestId('result-score')).toContainText('18')
  await expect(page.getByTestId('exam-mistake')).toHaveCount(2)
  await page.getByTestId('exam-mistake').first().locator('summary').click()
  expect(await noSideScroll(page)).toBe(true)
  await page.screenshot({ path: `test-results/learn-failed-${info.project.name}.png`, fullPage: true })
  await page.getByRole('button', { name: /^(Пересдать|Try again)/ }).click()
  const seen: string[] = []
  for (let i = 0; i < 20; i++) {
    await expect(page.getByTestId('lesson-count')).toHaveText(`${i}/20`)
    seen.push((await current(page)).hand)
    await answer(page, true)
  }
  expect(seen).toContain(first.hand)
  await expect(page.getByTestId('lesson-result')).toHaveAttribute('data-passed', 'true')
})
