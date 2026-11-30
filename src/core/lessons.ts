import { ACTIONS, bbChecks, spotKey, type Action, type Chart, type CompiledSpot, type Spot, type SpotKey } from './chart'
import { ALL_SPOTS, rangeWidth } from './chartEdit'
import { ALL_HANDS, RANKS, type Hand } from './hands'
import { formatRange, type Range } from './range'
import type { ReviewItem } from './review'
import { buildScenario } from './scenario'
import type { AttemptLike } from './stats'
import { DEFAULT_BORDERLINE_SHARE, isBorderline, mainAction, weightedByCombos, type Rng } from './trainer'

export type Kind = Spot['kind']
export const SECTION_ORDER: Kind[] = ['rfi', 'vsOpen', 'vs3bet', 'vs4bet', 'vsLimp']

/** One row of the path: a lesson about one table, the section's raise sizes, or its final check. */
export interface PathItem {
  id: string
  type: 'lesson' | 'sizes' | 'check'
  kind: Kind
  /** Spots the hands come from; a lesson's spots share one table. */
  keys: SpotKey[]
}

export interface Section {
  kind: Kind
  items: PathItem[]
}

/** A hand to ask about. */
export interface LessonCard {
  spotKey: SpotKey
  hand: Hand
}

/** Learning progress with one chart. */
export interface LessonProgress {
  /** When it was passed: spot keys for lessons, item ids for sizes and checks. */
  passed: Record<string, number>
  /** Hands missed in the last exam, by item id: the next attempt includes them. */
  missed: Record<string, LessonCard[]>
}

export const EMPTY_LESSONS: LessonProgress = { passed: {}, missed: {} }

export const EXAM = { lesson: 20, sizes: 10, check: 30 } as const
/** Right answers needed. */
export const EXAM_NEED = { lesson: 20, sizes: 10, check: 27 } as const
const EASY_COUNT = 8
const BORDERS_COUNT = 10
export const WARMUP_COUNT = 10
const WEAK_WINDOW = 20
const WEAK_BELOW = 0.8

const signature = (s: CompiledSpot) =>
  ALL_HANDS.map((h) => ACTIONS.map((a) => s.hands.get(h)![a]).join('/')).join(' ')

/** The path of a chart. Sections and spots the chart lacks are left out. */
export function buildPath(chart: Chart): Section[] {
  const out: Section[] = []
  for (const kind of SECTION_ORDER) {
    const lessons = new Map<string, PathItem>()
    for (const { key, spot } of ALL_SPOTS) {
      const compiled = chart.spots.get(key)
      if (spot.kind !== kind || !compiled) continue
      const sig = signature(compiled)
      const same = lessons.get(sig)
      if (same) same.keys.push(key)
      else lessons.set(sig, { id: key, type: 'lesson', kind, keys: [key] })
    }
    if (!lessons.size) continue
    const items = [...lessons.values()]
    const keys = items.flatMap((i) => i.keys)
    // Facing a 4-bet the only raise is all-in: there is no size to learn.
    const sized = keys.filter((k) => kind !== 'vs4bet' && raisingHands(chart, k).length > 0)
    if (sized.length) items.push({ id: `sizes:${kind}`, type: 'sizes', kind, keys: sized })
    items.push({ id: `check:${kind}`, type: 'check', kind, keys })
    out.push({ kind, items })
  }
  return out
}

export const pathItems = (path: Section[]): PathItem[] => path.flatMap((s) => s.items)

export const isPassed = (p: LessonProgress, item: PathItem): boolean =>
  (item.type === 'lesson' ? item.keys : [item.id]).every((k) => p.passed[k] !== undefined)

export type ItemStatus = 'passed' | 'open' | 'locked'

/** Passed items never lock again; the first one not passed is open. */
export function itemStatus(path: Section[], p: LessonProgress, item: PathItem): ItemStatus {
  if (isPassed(p, item)) return 'passed'
  return currentItem(path, p)?.id === item.id ? 'open' : 'locked'
}

/** What "Continue" leads to; undefined when the whole path is done. */
export function currentItem(path: Section[], p: LessonProgress): PathItem | undefined {
  return pathItems(path).find((i) => !isPassed(p, i))
}

export function passItem(p: LessonProgress, item: PathItem, ts: number): LessonProgress {
  const passed = { ...p.passed }
  for (const k of item.type === 'lesson' ? item.keys : [item.id]) passed[k] = ts
  return setMissed({ ...p, passed }, item, [])
}

export function setMissed(p: LessonProgress, item: PathItem, cards: LessonCard[]): LessonProgress {
  return { ...p, missed: { ...p.missed, [item.id]: cards } }
}

/** Two devices: everything passed on either of them is passed; `a` wins for missed hands. */
export function mergeLessons(a: LessonProgress | undefined, b: LessonProgress | undefined): LessonProgress | undefined {
  if (!a || !b) return a ?? b
  const passed = { ...a.passed }
  for (const [k, ts] of Object.entries(b.passed)) passed[k] = Math.max(passed[k] ?? 0, ts)
  return { passed, missed: { ...b.missed, ...a.missed } }
}

// ── Which hands can be dealt ──

/** The spot whose raise leads here: the open before a 3-bet, the 3-bet before a 4-bet. */
function priorKey(spot: Spot): SpotKey | null {
  if (spot.kind === 'vs3bet') return spotKey({ kind: 'rfi', hero: spot.hero })
  if (spot.kind === 'vs4bet') return spotKey({ kind: 'vsOpen', hero: spot.hero, villain: spot.villain })
  return null
}

const dealableCache = new WeakMap<Chart, Map<SpotKey, Hand[]>>()

/** Hands hero can hold in the spot by this chart; all of them when the earlier spot is unknown. */
export function dealableHands(chart: Chart, key: SpotKey): Hand[] {
  let cache = dealableCache.get(chart)
  if (!cache) dealableCache.set(chart, (cache = new Map()))
  let hands = cache.get(key)
  if (!hands) {
    const prior = priorKey(chart.spots.get(key)!.spot)
    const before = prior === null ? undefined : chart.spots.get(prior)
    hands = before ? ALL_HANDS.filter((h) => before.hands.get(h)!.raise > 0) : [...ALL_HANDS]
    if (!hands.length) hands = [...ALL_HANDS]
    cache.set(key, hands)
  }
  return hands
}

export const isDealable = (chart: Chart, c: LessonCard): boolean =>
  chart.spots.has(c.spotKey) && dealableHands(chart, c.spotKey).includes(c.hand)

/** A random possible hand of the spot; with probability `share` a borderline one. Weighted by combos. */
export function dealHand(chart: Chart, key: SpotKey, rng: Rng, share = DEFAULT_BORDERLINE_SHARE): Hand {
  const all = dealableHands(chart, key)
  const border = bordersOf(chart, key)
  return weightedByCombos(border.length && rng() < share ? border : all, rng)
}

const bordersOf = (chart: Chart, key: SpotKey): Hand[] => {
  const spot = chart.spots.get(key)!
  return dealableHands(chart, key).filter((h) => isBorderline(spot, h))
}

function raisingHands(chart: Chart, key: SpotKey): Hand[] {
  const spot = chart.spots.get(key)!
  return dealableHands(chart, key).filter((h) => mainAction(spot.hands.get(h)!) === 'raise')
}

// ── Decks ──

export type Step = 'easy' | 'borders' | 'exam'

const cardId = (c: LessonCard) => `${c.spotKey} ${c.hand}`

function shuffle<T>(list: T[], rng: Rng): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * Draws `count` hands, positions in turn, without repeats while there are new ones.
 * Within a lesson all positions share a table, so a hand counts as used for all of them.
 */
function draw(keys: SpotKey[], pool: (key: SpotKey) => Hand[], count: number, used: Set<string>, oneTable: boolean, rng: Rng): LessonCard[] {
  const out: LessonCard[] = []
  const id = (c: LessonCard) => (oneTable ? c.hand : cardId(c))
  const pools = new Map(keys.map((k) => [k, pool(k)]))
  const alive = shuffle(keys.filter((k) => pools.get(k)!.length > 0), rng)
  if (!alive.length) return out
  for (let i = 0; out.length < count; i++) {
    const key = alive[i % alive.length]
    const all = pools.get(key)!
    const fresh = all.filter((hand) => !used.has(id({ spotKey: key, hand })))
    const card = { spotKey: key, hand: weightedByCombos(fresh.length ? fresh : all, rng) }
    used.add(id(card))
    out.push(card)
  }
  return out
}

/** Hands of one step, in order. Sizes and checks only have the exam. */
export function stepDeck(chart: Chart, item: PathItem, step: Step, progress: LessonProgress, rng: Rng): LessonCard[] {
  const { keys } = item
  const oneTable = item.type === 'lesson'
  const used = new Set<string>()
  const all = (k: SpotKey) => dealableHands(chart, k)
  const borders = (k: SpotKey) => bordersOf(chart, k)

  if (step === 'easy') {
    const clear = (played: boolean) => (k: SpotKey) => {
      const spot = chart.spots.get(k)!
      // The big blind facing limps never folds: raises against checks there.
      const passive = bbChecks(spot.spot) ? 'call' : 'fold'
      return all(k).filter((h) => !isBorderline(spot, h) && (mainAction(spot.hands.get(h)!) !== passive) === played)
    }
    // A narrow table may have few obvious raises: its always-played hands fill in.
    const sure = (k: SpotKey) => {
      const spot = chart.spots.get(k)!
      return all(k).filter((h) => (bbChecks(spot.spot) ? spot.hands.get(h)!.raise === 1 : spot.hands.get(h)!.fold === 0))
    }
    const distinct = (pool: (k: SpotKey) => Hand[]) => new Set(keys.flatMap(pool)).size
    const half = EASY_COUNT / 2
    const yes = draw(keys, clear(true), Math.min(half, distinct(clear(true))), used, oneTable, rng)
    yes.push(...draw(keys, sure, Math.min(half, distinct(sure)) - yes.length, used, oneTable, rng))
    const no = draw(keys, clear(false), Math.min(half, distinct(clear(false))), used, oneTable, rng)
    return shuffle([...yes, ...no], rng)
  }

  if (step === 'borders') {
    const distinct = new Set(keys.flatMap(borders)).size
    return draw(keys, borders, Math.min(BORDERS_COUNT, distinct), used, oneTable, rng)
  }

  const size = EXAM[item.type]
  const missed = (progress.missed[item.id] ?? []).filter((c) => keys.includes(c.spotKey) && isDealable(chart, c)).slice(0, size)
  for (const c of missed) used.add(oneTable ? c.hand : cardId(c))
  const left = size - missed.length
  if (item.type === 'sizes') {
    return shuffle([...missed, ...draw(keys, (k) => raisingHands(chart, k), left, used, false, rng)], rng)
  }
  const isBorder = (c: LessonCard) => isBorderline(chart.spots.get(c.spotKey)!, c.hand)
  const wanted = Math.max(0, Math.ceil(size / 2) - missed.filter(isBorder).length)
  const border = draw(keys, borders, Math.min(left, wanted), used, oneTable, rng)
  return shuffle([...missed, ...border, ...draw(keys, all, left - border.length, used, oneTable, rng)], rng)
}

// ── Training and repetition ──

/** Spots training may deal. */
export function trainableSpots(chart: Chart, p: LessonProgress, openAll: boolean): SpotKey[] {
  const keys = [...chart.spots.keys()]
  return openAll ? keys : keys.filter((k) => p.passed[k] !== undefined)
}

/** Passed lessons with accuracy below 80% over the last 20 training hands since passing. */
export function weakLessons(path: Section[], p: LessonProgress, attempts: AttemptLike[]): Set<string> {
  const out = new Set<string>()
  for (const item of pathItems(path)) {
    if (item.type !== 'lesson' || !isPassed(p, item)) continue
    const recent = attempts
      .filter((a) => item.keys.includes(a.spotKey) && a.ts > p.passed[a.spotKey])
      .sort((a, b) => a.ts - b.ts)
      .slice(-WEAK_WINDOW)
    if (recent.length < WEAK_WINDOW) continue
    if (recent.filter((a) => a.correct).length / recent.length < WEAK_BELOW) out.add(item.id)
  }
  return out
}

/** 10 hands from mistakes and weak topics; empty when there is nothing to repeat. */
export function warmupDeck(
  chart: Chart,
  path: Section[],
  p: LessonProgress,
  reviews: ReviewItem[],
  attempts: AttemptLike[],
  rng: Rng,
): LessonCard[] {
  const passed = (c: LessonCard) => p.passed[c.spotKey] !== undefined && isDealable(chart, c)
  const mistakes = [...reviews].sort((a, b) => a.due - b.due).filter(passed).slice(0, WARMUP_COUNT)
  const weak = weakLessons(path, p, attempts)
  const weakKeys = pathItems(path).filter((i) => weak.has(i.id)).flatMap((i) => i.keys)
  if (!mistakes.length && !weakKeys.length) return []
  const cards = mistakes.map(({ spotKey: key, hand }) => ({ spotKey: key, hand }))
  // Mistakes alone may be few: their topics fill the rest.
  const keys = weakKeys.length ? weakKeys : [...new Set(cards.map((c) => c.spotKey))]
  const used = new Set(cards.map(cardId))
  const pool = (k: SpotKey) => {
    const b = bordersOf(chart, k)
    return b.length ? b : dealableHands(chart, k)
  }
  return shuffle([...cards, ...draw(keys, pool, WARMUP_COUNT - cards.length, used, false, rng)], rng)
}

// ── Landmarks ──

export type Landmark =
  | { kind: 'width'; raise: number; call: number }
  | { kind: 'pairs'; from: Hand }
  | { kind: 'aces'; suited: Hand | null; offsuit: Hand | null }
  | { kind: 'list'; action: Exclude<Action, 'fold'>; range: string }

const NARROW_TOKENS = 12
const NARROW_WIDTH = 10

/** 2–3 things to remember about a table. */
export function landmarks(spot: CompiledSpot): Landmark[] {
  // The big blind facing limps checks everything it doesn't raise: only raises need remembering.
  const checks = bbChecks(spot.spot)
  const played = (h: Hand) => (checks ? spot.hands.get(h)!.raise >= 0.5 : spot.hands.get(h)!.fold <= 0.5)
  const width = { raise: rangeWidth(spot, 'raise'), call: checks ? 0 : rangeWidth(spot, 'call') }
  const out: Landmark[] = [{ kind: 'width', ...width }]

  const lists = (checks ? (['raise'] as const) : (['raise', 'call'] as const)).flatMap((action) => {
    const range: Range = new Map()
    for (const h of ALL_HANDS) if (spot.hands.get(h)![action] >= 0.5) range.set(h, 1)
    return range.size ? [{ kind: 'list' as const, action, range: formatRange(range) }] : []
  })
  const tokens = lists.reduce((n, x) => n + x.range.split(',').length, 0)
  if (lists.length && tokens <= NARROW_TOKENS && width.raise + width.call <= NARROW_WIDTH) return [...out, ...lists]

  /** Lowest hand of an unbroken run from the strongest one. */
  const lowest = (hands: Hand[]): Hand | null => {
    let last: Hand | null = null
    for (const h of hands) {
      if (!played(h)) break
      last = h
    }
    return last
  }
  const pair = lowest(RANKS.map((r) => r + r))
  if (pair) out.push({ kind: 'pairs', from: pair })
  const aces = (s: 's' | 'o') => lowest(RANKS.slice(1).map((r) => `A${r}${s}`))
  const [suited, offsuit] = [aces('s'), aces('o')]
  if (suited || offsuit) out.push({ kind: 'aces', suited, offsuit })
  return out
}

/** Distinct raise sizes of a section, for the "Sizes" lesson: one spot per size rule. */
export function sizeExamples(chart: Chart, item: PathItem): { to: number; keys: SpotKey[] }[] {
  const by = new Map<string, { to: number; keys: SpotKey[] }>()
  for (const key of item.keys) {
    // The fewest limpers of a 3+ spot: the rule itself explains the extra ones.
    const s = buildScenario(chart.spots.get(key)!, chart.sizings, () => 0)
    const rule = s.actions.find((a) => a.action === 'raise')?.rule
    if (!rule) continue
    const id = JSON.stringify(rule)
    const row = by.get(id)
    if (row) row.keys.push(key)
    else by.set(id, { to: rule.to, keys: [key] })
  }
  return [...by.values()]
}
