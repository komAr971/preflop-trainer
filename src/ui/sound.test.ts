// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'

const contexts: FakeContext[] = []
let started = 0
const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, exponentialRampToValueAtTime() {} })
const node = () => ({ gain: param(), frequency: param(), Q: param(), type: '', buffer: null, connect: (n: unknown) => n, start: () => void started++, stop() {} })
class FakeContext {
  state = 'suspended'
  currentTime = 0
  sampleRate = 8000
  destination = {}
  resume = vi.fn(async () => {
    this.state = 'running'
  })
  constructor() {
    contexts.push(this)
  }
  createGain = node
  createOscillator = node
  createBiquadFilter = node
  createBufferSource = node
  createBuffer = (_: number, len: number) => ({ getChannelData: () => new Float32Array(len) })
}

async function load() {
  vi.resetModules()
  return import('./sound')
}

beforeEach(() => {
  contexts.length = 0
  started = 0
  vi.stubGlobal('AudioContext', FakeContext)
})

it('stays silent before the first gesture instead of queuing stale sounds', async () => {
  const { playSound } = await load()
  playSound('deal', 1)
  expect(started).toBe(0)
})

it('the first tap unlocks audio and later sounds play', async () => {
  const { installSoundUnlock, playSound } = await load()
  const uninstall = installSoundUnlock()
  window.dispatchEvent(new Event('pointerup'))
  await Promise.resolve()
  expect(contexts).toHaveLength(1)
  expect(contexts[0].state).toBe('running')
  playSound('chip', 1)
  expect(started).toBeGreaterThan(0)
  uninstall()
})

it('a tap revives audio that iOS interrupted (call, locked screen)', async () => {
  const { installSoundUnlock } = await load()
  const uninstall = installSoundUnlock()
  window.dispatchEvent(new Event('pointerup'))
  contexts[0].state = 'interrupted'
  window.dispatchEvent(new Event('touchend'))
  await Promise.resolve()
  expect(contexts[0].state).toBe('running')
  expect(contexts).toHaveLength(1)
  uninstall()
})

it('does nothing on a tap while already running', async () => {
  const { installSoundUnlock } = await load()
  const uninstall = installSoundUnlock()
  window.dispatchEvent(new Event('pointerup'))
  window.dispatchEvent(new Event('pointerup'))
  expect(contexts[0].resume).toHaveBeenCalledTimes(1)
  uninstall()
})
