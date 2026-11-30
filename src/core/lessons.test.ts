import { describe, expect, it } from 'vitest'
import { starterChart } from '../data/starterChart'
import { parseChart, type Chart, type ChartFile } from './chart'
import {
  EMPTY_LESSONS,
  buildPath,
  dealHand,
  dealableHands,
  itemStatus,
  landmarks,
  mergeLessons,
  passItem,
  pathItems,
  setMissed,
  stepDeck,
  trainableSpots,
  weakLessons,
  warmupDeck,
} from './lessons'
import { correctActions, isBorderline, mulberry32 } from './trainer'

const sizings = starterChart.sizings
function chartOf(spots: ChartFile['spots']): Chart {
  const res = parseChart({ version: 1, name: 't', format: { players: 6, stackBb: 100 }, sizings, spots })
  if (!res.ok) throw new Error(res.errors.join())
  return res.chart
}

const small = chartOf([
  { spot: { kind: 'vs3bet', hero: 'UTG', villain: 'BB' }, actions: { raise: 'KK+', call: 'TT-QQ,AQs' } },
  { spot: { kind: 'vs3bet', hero: 'UTG', villain: 'SB' }, actions: { raise: 'KK+', call: 'TT-QQ,AQs' } },
  { spot: { kind: 'rfi', hero: 'CO' }, actions: { raise: '22+,A2s+,K5s+,Q8s+,J9s+,A8o+,KTo+,QJo' } },
  { spot: { kind: 'rfi', hero: 'UTG' }, actions: { raise: '88+,AJs+,AQo:0.5' } },
  { spot: { kind: 'vs4bet', hero: 'CO', villain: 'UTG' }, actions: { raise: 'AA', call: 'KK' } },
])
const rng = () => mulberry32(5)

describe('path', () => {
  const path = buildPath(small)
  it('orders sections and lessons, skips missing sections, joins identical tables', () => {
    expect(path.map((s) => s.kind)).toEqual(['rfi', 'vs3bet', 'vs4bet'])
    expect(path[0].items.map((i) => i.id)).toEqual(['rfi:UTG', 'rfi:CO', 'sizes:rfi', 'check:rfi'])
    expect(path[1].items[0]).toMatchObject({ type: 'lesson', keys: ['vs3bet:UTG:SB', 'vs3bet:UTG:BB'] })
  })

  it('has no sizes lesson where the only raise is all-in', () => {
    expect(path[2].items.map((i) => i.type)).toEqual(['lesson', 'check'])
  })

  it('opens the next item only after the previous one; passed items stay open', () => {
    const items = pathItems(path)
    let p = EMPTY_LESSONS
    const status = () => items.map((i) => itemStatus(path, p, i))
    expect(status().slice(0, 3)).toEqual(['open', 'locked', 'locked'])
    p = passItem(p, items[0], 100)
    expect(status().slice(0, 3)).toEqual(['passed', 'open', 'locked'])
    p = passItem(EMPTY_LESSONS, items[1], 100)
    expect(status().slice(0, 3)).toEqual(['open', 'passed', 'locked'])
  })

  it('a passed lesson stays passed when the chart tables are grouped differently', () => {
    const p = passItem(EMPTY_LESSONS, path[1].items[0], 1)
    const split = buildPath(
      chartOf([
        { spot: { kind: 'vs3bet', hero: 'UTG', villain: 'BB' }, actions: { raise: 'KK+', call: 'TT-QQ' } },
        { spot: { kind: 'vs3bet', hero: 'UTG', villain: 'SB' }, actions: { raise: 'KK+', call: 'TT-QQ,AQs' } },
      ]),
    )
    expect(split[0].items.slice(0, 2).map((i) => itemStatus(split, p, i))).toEqual(['passed', 'passed'])
  })
})

describe('impossible hands', () => {
  it('vs 3-bet deals only hands hero opens, vs 4-bet only hands hero 3-bets', () => {
    expect(dealableHands(small, 'vs3bet:UTG:BB')).toContain('AQo')
    expect(dealableHands(small, 'vs3bet:UTG:BB')).not.toContain('77')
  })
  it('everything is dealt when the earlier spot is missing', () => {
    expect(dealableHands(small, 'vs4bet:CO:UTG')).toHaveLength(169)
    expect(dealableHands(small, 'rfi:CO')).toHaveLength(169)
  })
  it('dealHand keeps to them', () => {
    const r = rng()
    const ok = new Set(dealableHands(small, 'vs3bet:UTG:BB'))
    for (let i = 0; i < 200; i++) expect(ok.has(dealHand(small, 'vs3bet:UTG:BB', r, 0.7))).toBe(true)
  })
})

describe('decks', () => {
  const path = buildPath(small)
  const co = path[0].items[1]
  it('easy hands are clear ones, half of them played', () => {
    const deck = stepDeck(small, co, 'easy', EMPTY_LESSONS, rng())
    const spot = small.spots.get('rfi:CO')!
    expect(deck).toHaveLength(8)
    for (const c of deck) expect(isBorderline(spot, c.hand)).toBe(false)
    expect(deck.filter((c) => spot.hands.get(c.hand)!.raise === 1)).toHaveLength(4)
  })
  it('the big blind facing a limp: easy raises against easy checks', () => {
    const bb = chartOf([{ spot: { kind: 'vsLimp', hero: 'BB', limpers: 1 }, actions: { raise: '77+,A9s+,ATo+' } }])
    const deck = stepDeck(bb, buildPath(bb)[0].items[0], 'easy', EMPTY_LESSONS, rng())
    const raises = deck.filter((c) => bb.spots.get('vsLimp:BB:1')!.hands.get(c.hand)!.raise === 1)
    expect([deck.length, raises.length]).toEqual([8, 4])
  })
  it('borders are borderline hands', () => {
    const spot = small.spots.get('rfi:CO')!
    for (const c of stepDeck(small, co, 'borders', EMPTY_LESSONS, rng())) expect(isBorderline(spot, c.hand)).toBe(true)
  })
  it('the exam has 20 hands, at least half of them borderline, from every position', () => {
    const exam = stepDeck(small, path[1].items[0], 'exam', EMPTY_LESSONS, rng())
    expect(exam).toHaveLength(20)
    expect(new Set(exam.map((c) => c.spotKey)).size).toBe(2)
    const spot = small.spots.get('rfi:CO')!
    const coExam = stepDeck(small, co, 'exam', EMPTY_LESSONS, rng())
    expect(coExam.filter((c) => isBorderline(spot, c.hand)).length).toBeGreaterThanOrEqual(10)
    expect(new Set(coExam.map((c) => c.hand)).size).toBe(20)
  })
  it('hands missed in the last exam surely come back', () => {
    const p = setMissed(EMPTY_LESSONS, co, [{ spotKey: 'rfi:CO', hand: 'K9o' }, { spotKey: 'rfi:CO', hand: 'A2s' }])
    const hands = stepDeck(small, co, 'exam', p, rng()).map((c) => c.hand)
    expect(hands).toEqual(expect.arrayContaining(['K9o', 'A2s']))
    expect(hands).toHaveLength(20)
  })
  it('a check has 30 hands of the section, sizes 10 raising hands', () => {
    const check = stepDeck(small, path[0].items[3], 'exam', EMPTY_LESSONS, rng())
    expect(check).toHaveLength(30)
    expect(new Set(check.map((c) => c.spotKey)).size).toBe(2)
    const sizes = stepDeck(small, path[0].items[2], 'exam', EMPTY_LESSONS, rng())
    expect(sizes).toHaveLength(10)
    for (const c of sizes) expect(correctActions(small.spots.get(c.spotKey)!.hands.get(c.hand)!)).toContain('raise')
  })
})

describe('landmarks', () => {
  it('name the width, the lowest pair and the aces of a wide range', () => {
    const p = landmarks(small.spots.get('rfi:CO')!)
    expect(p[0]).toMatchObject({ kind: 'width' })
    expect(p).toContainEqual({ kind: 'pairs', from: '22' })
    expect(p).toContainEqual({ kind: 'aces', suited: 'A2s', offsuit: 'A8o' })
  })
  it('list a narrow range hand by hand', () => {
    expect(landmarks(small.spots.get('vs3bet:UTG:BB')!).slice(1)).toEqual([
      { kind: 'list', action: 'raise', range: 'KK+' },
      { kind: 'list', action: 'call', range: 'QQ-TT,AQs' },
    ])
  })
})

describe('training', () => {
  const path = buildPath(small)
  it('deals passed spots; everything when all is open', () => {
    const p = passItem(EMPTY_LESSONS, path[0].items[0], 1)
    expect(trainableSpots(small, EMPTY_LESSONS, false)).toEqual([])
    expect(trainableSpots(small, p, false)).toEqual(['rfi:UTG'])
    expect(trainableSpots(small, p, true)).toHaveLength(5)
  })

  const at = (correct: boolean, ts: number) => ({ spotKey: 'rfi:UTG', hand: 'AA', correct, ts })
  it('a topic below 80% over the last 20 hands after passing needs repeating', () => {
    const p = passItem(EMPTY_LESSONS, path[0].items[0], 100)
    const bad = Array.from({ length: 20 }, (_, i) => at(i >= 5, 101 + i))
    expect(weakLessons(path, p, bad)).toEqual(new Set(['rfi:UTG']))
    expect(weakLessons(path, p, bad.slice(0, 19))).toEqual(new Set())
    expect(weakLessons(path, p, bad.map((a) => ({ ...a, ts: 1 })))).toEqual(new Set())
    expect(weakLessons(path, p, Array.from({ length: 20 }, (_, i) => at(i >= 4, 101 + i)))).toEqual(new Set())
  })

  it('warm-up: mistakes first, then weak topics, only passed spots; none when there is nothing to repeat', () => {
    const p = passItem(EMPTY_LESSONS, path[0].items[0], 100)
    const reviews = [
      { spotKey: 'rfi:UTG', hand: '77', box: 0, due: 1 },
      { spotKey: 'rfi:CO', hand: '44', box: 0, due: 1 },
    ]
    expect(warmupDeck(small, path, p, [], [], rng())).toEqual([])
    const deck = warmupDeck(small, path, p, reviews, [], rng())
    expect(deck).toHaveLength(10)
    expect(deck.every((c) => c.spotKey === 'rfi:UTG')).toBe(true)
    expect(deck).toContainEqual({ spotKey: 'rfi:UTG', hand: '77' })
  })
})

describe('merging devices', () => {
  it('keeps everything passed on either side', () => {
    const a = { passed: { 'rfi:UTG': 5, 'rfi:CO': 9 }, missed: { 'rfi:CO': [] } }
    const b = { passed: { 'rfi:UTG': 7, 'sizes:rfi': 1 }, missed: { x: [{ spotKey: 'rfi:CO', hand: 'AA' }] } }
    expect(mergeLessons(a, b)!.passed).toEqual({ 'rfi:UTG': 7, 'rfi:CO': 9, 'sizes:rfi': 1 })
    expect(mergeLessons(a, b)!.missed).toEqual({ 'rfi:CO': [], x: [{ spotKey: 'rfi:CO', hand: 'AA' }] })
    expect(mergeLessons(undefined, b)).toEqual(b)
  })
})
