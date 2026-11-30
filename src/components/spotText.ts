import { useTranslation } from 'react-i18next'
import { fmtBb } from '../core/format'
import type { Scenario } from '../core/scenario'
import { usePositionName } from './usePositionName'

/** What happened before hero's turn, in words. */
export function useSpotText(s: Scenario): string {
  const { t } = useTranslation()
  const pos = usePositionName()
  const { spot } = s
  if (spot.kind === 'rfi') return t('spot.rfi')
  if (spot.kind === 'vsOpen') return t('spot.vsOpen', { villain: pos(spot.villain), amount: fmtBb(s.facingBb!) })
  if (spot.kind === 'vsLimp') return t('spot.vsLimp', { limpers: s.limpers!.map(pos).join(', '), count: s.limpers!.length })
  if (spot.kind === 'vs4bet') {
    return t('spot.vs4bet', { villain: pos(spot.villain), amount: fmtBb(s.facingBb!), threeBet: fmtBb(s.heroThreeBetBb!) })
  }
  return t('spot.vs3bet', { villain: pos(spot.villain), amount: fmtBb(s.facingBb!), open: fmtBb(s.heroOpenBb!) })
}
