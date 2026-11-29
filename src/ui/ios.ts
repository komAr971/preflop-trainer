/** iPhone or iPad. iPadOS Safari presents itself as a Mac, but Macs have no touch screen. */
export function isIos(nav: { userAgent: string; maxTouchPoints: number }): boolean {
  return /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1)
}

/** Opened from the home screen icon rather than in a browser tab. */
export function isStandalone(): boolean {
  const legacy = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return legacy || (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches)
}
