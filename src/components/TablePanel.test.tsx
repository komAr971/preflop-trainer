// @vitest-environment jsdom
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'
import '../i18n'
import { parseChart } from '../core/chart'
import { starterChart } from '../data/starterChart'
import { useTrainer } from '../store/trainerStore'
import { TablePanel } from './TablePanel'

const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
beforeEach(() => {
  env.IS_REACT_ACT_ENVIRONMENT = false
})
afterEach(() => {
  env.IS_REACT_ACT_ENVIRONMENT = true
})

it('keeps a size typed right after the hand is painted, before passive effects run', async () => {
  const res = parseChart(starterChart)
  if (!res.ok) throw new Error('bad chart')
  // First spot (UTG open): a raise with a size.
  useTrainer.getState().reset(res.chart, () => 0)
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const typed = new Promise<string>((resolve) => {
    new MutationObserver((_, o) => {
      const input = host.querySelector<HTMLInputElement>('.bet-input input')
      const slider = host.querySelector<HTMLInputElement>('input[type=range]')
      if (!input || !slider || slider.disabled) return
      o.disconnect()
      const size = String(Number(slider.min) + 1)
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, size)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      resolve(size)
    }).observe(host, { childList: true, subtree: true })
  })
  root.render(<TablePanel index={0} multi={false} active register={() => {}} />)
  const size = await typed
  await new Promise((r) => setTimeout(r, 50))
  expect(host.querySelector('.action-raise')!.textContent).toContain(`${size}bb`)
  root.unmount()
})
