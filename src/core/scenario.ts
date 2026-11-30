import { POSITIONS, type Action, type CompiledSpot, type Position, type Sizings, type Spot } from './chart'
import type { Rng } from './trainer'

export type SeatStatus = 'hero' | 'folded' | 'acted' | 'waiting'

export interface SeatState {
  position: Position
  status: SeatStatus
  /** Chips in front of the player this street. */
  betBb: number
}

/** How the raise size is derived — shown when the user enters a wrong size. */
export type SizeRule =
  | { kind: 'open'; to: number }
  | { kind: 'threeBet'; ip: boolean; base: number; mult?: number; to: number }
  | { kind: 'fourBet'; ip: boolean; base: number; mult: number; to: number }
  | { kind: 'iso'; ip: boolean; base: number; extraLimpers: number; to: number }
  | { kind: 'allIn'; to: number }

export interface ActionOption {
  action: Action
  /** Total bet after the action (call/raise). */
  toBb?: number
  /** Raise only. */
  rule?: SizeRule
}

export interface Scenario {
  spot: Spot
  /** In preflop action order: UTG … BB. */
  seats: SeatState[]
  potBb: number
  actions: ActionOption[]
  /** Size of the bet hero faces (open or 3-bet), if any. */
  facingBb?: number
  /** Hero's 3-bet in vs4bet. */
  heroThreeBetBb?: number
  /** Hero's own open in vs3bet. */
  heroOpenBb?: number
  /** Seats that limped (vsLimp), in action order. */
  limpers?: Position[]
  /** Smallest legal raise-to amount (bet sizer minimum). */
  minRaiseBb: number
}

export const STACK_BB = 100
const POSTFLOP_ORDER: Position[] = ['SB', 'BB', 'UTG', 'HJ', 'CO', 'BTN']
const preIdx = (p: Position) => POSITIONS.indexOf(p)
const isInPosition = (a: Position, b: Position) => POSTFLOP_ORDER.indexOf(a) > POSTFLOP_ORDER.indexOf(b)
const roundHalf = (n: number) => Math.round(n * 2) / 2
const blind = (p: Position) => (p === 'SB' ? 0.5 : p === 'BB' ? 1 : 0)

function openSize(opener: Position, s: Sizings): number {
  const exact = opener === 'BB' ? undefined : s.openBbBy?.[opener]
  return exact ?? (opener === 'SB' ? s.sbOpenBb : s.openBb)
}

type ThreeBetRule = Extract<SizeRule, { kind: 'threeBet' }>
type FourBetRule = Extract<SizeRule, { kind: 'fourBet' }>

function threeBetRule(threeBettor: Position, opener: Position, s: Sizings): ThreeBetRule {
  const base = openSize(opener, s)
  const ip = isInPosition(threeBettor, opener)
  const listed = (ip ? s.threeBetIpTo : s.threeBetOopTo)?.find((x) => Math.abs(x.openBb - base) < 1e-9)
  if (listed) return { kind: 'threeBet', ip, base, to: listed.toBb }
  const mult = ip ? s.threeBetIpX : s.threeBetOopX
  return { kind: 'threeBet', ip, base, mult, to: roundHalf(base * mult) }
}

function fourBetRule(opener: Position, threeBettor: Position, s: Sizings): FourBetRule {
  const base = threeBetRule(threeBettor, opener, s).to
  const ip = isInPosition(opener, threeBettor)
  const mult = ip ? s.fourBetX : (s.fourBetOopX ?? s.fourBetX)
  return { kind: 'fourBet', ip, base, mult, to: roundHalf(base * mult) }
}

function raiseOption(rule: SizeRule): ActionOption {
  return { action: 'raise', toBb: rule.to, rule }
}

/** `rng` picks limper seats in vsLimp spots. */
export function buildScenario(compiled: CompiledSpot, sizings: Sizings, rng: Rng = Math.random): Scenario {
  const { spot } = compiled
  const hero = spot.hero
  const seats: SeatState[] = POSITIONS.map((position) => ({ position, status: 'folded', betBb: blind(position) }))
  const at = (p: Position) => seats[preIdx(p)]
  at(hero).status = 'hero'

  let actions: ActionOption[]
  let facingBb: number | undefined
  let heroOpenBb: number | undefined
  let heroThreeBetBb: number | undefined
  let limpers: Position[] | undefined

  switch (spot.kind) {
    case 'rfi': {
      for (const s of seats) if (preIdx(s.position) > preIdx(hero)) s.status = 'waiting'
      const canLimp = hero === 'SB' && [...compiled.hands.values()].some((f) => f.call > 0)
      actions = [
        { action: 'fold' },
        ...(canLimp ? [{ action: 'call' as const, toBb: 1 }] : []),
        raiseOption({ kind: 'open', to: openSize(hero, sizings) }),
      ]
      break
    }
    case 'vsOpen': {
      const open = openSize(spot.villain, sizings)
      at(spot.villain).status = 'acted'
      at(spot.villain).betBb = open
      for (const s of seats) if (preIdx(s.position) > preIdx(hero)) s.status = 'waiting'
      facingBb = open
      actions = [
        { action: 'fold' },
        { action: 'call', toBb: open },
        raiseOption(threeBetRule(hero, spot.villain, sizings)),
      ]
      break
    }
    case 'vs3bet': {
      const open = openSize(hero, sizings)
      const threeBet = threeBetRule(spot.villain, hero, sizings).to
      at(hero).betBb = open
      at(spot.villain).status = 'acted'
      at(spot.villain).betBb = threeBet
      facingBb = threeBet
      heroOpenBb = open
      actions = [
        { action: 'fold' },
        { action: 'call', toBb: threeBet },
        raiseOption(fourBetRule(hero, spot.villain, sizings)),
      ]
      break
    }
    case 'vs4bet': {
      const { base: threeBet, to: fourBet } = fourBetRule(spot.villain, hero, sizings)
      at(hero).betBb = threeBet
      at(spot.villain).status = 'acted'
      at(spot.villain).betBb = fourBet
      facingBb = fourBet
      heroThreeBetBb = threeBet
      actions = [
        { action: 'fold' },
        { action: 'call', toBb: fourBet },
        // 5-bet = all-in at 100bb.
        raiseOption({ kind: 'allIn', to: STACK_BB }),
      ]
      break
    }
    case 'vsLimp': {
      // "3" means 3+: pick 3..all of the seats before hero.
      const before = POSITIONS.slice(0, preIdx(hero))
      const count = spot.limpers < 3 ? spot.limpers : 3 + Math.floor(rng() * (before.length - 2))
      const pool = [...before]
      const chosen: Position[] = []
      for (let i = 0; i < count; i++) chosen.push(pool.splice(Math.floor(rng() * pool.length), 1)[0])
      limpers = chosen.sort((a, b) => preIdx(a) - preIdx(b))
      for (const p of limpers) {
        at(p).status = 'acted'
        at(p).betBb = 1
      }
      for (const s of seats) if (preIdx(s.position) > preIdx(hero)) s.status = 'waiting'
      const inPosition = hero !== 'SB' && hero !== 'BB'
      const isoBase = inPosition ? sizings.isoIpBb : sizings.isoOopBb
      const iso = raiseOption({
        kind: 'iso',
        ip: inPosition,
        base: isoBase,
        extraLimpers: limpers.length - 1,
        to: isoBase + (limpers.length - 1),
      })
      facingBb = 1
      actions =
        hero === 'BB' ? [{ action: 'call', toBb: 1 }, iso] : [{ action: 'fold' }, { action: 'call', toBb: 1 }, iso]
      break
    }
  }

  const potBb = seats.reduce((sum, s) => sum + s.betBb, 0)
  // Min raise: the current bet plus the last raise increment (the BB counts as a 1bb bet).
  const bets = [...new Set([0, 1, ...seats.map((s) => s.betBb)])].sort((a, b) => a - b)
  const top = bets[bets.length - 1]
  const prev = bets[bets.length - 2] ?? 0
  const minRaiseBb = Math.min(STACK_BB, top + Math.max(1, top - prev))
  return { spot, seats, potBb, actions, facingBb, heroOpenBb, heroThreeBetBb, limpers, minRaiseBb }
}
