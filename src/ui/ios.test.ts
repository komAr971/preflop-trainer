import { expect, it } from 'vitest'
import { isIos } from './ios'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15'
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36'

it('recognises iPhone and iPad (which claims to be a Mac), not Mac or Android', () => {
  expect(isIos({ userAgent: IPHONE, maxTouchPoints: 5 })).toBe(true)
  expect(isIos({ userAgent: MAC, maxTouchPoints: 5 })).toBe(true)
  expect(isIos({ userAgent: MAC, maxTouchPoints: 0 })).toBe(false)
  expect(isIos({ userAgent: ANDROID, maxTouchPoints: 5 })).toBe(false)
})
