import { useTranslation } from 'react-i18next'
import type { Position, Spot } from '../core/chart'
import { ALL_SPOTS } from '../core/chartEdit'
import type { PathItem } from '../core/lessons'
import { useSpotLabel } from './spotLabel'
import { usePositionName } from './usePositionName'

const spotOf = (key: string): Spot => ALL_SPOTS.find((s) => s.key === key)!.spot

/** [group, members] pairs: equal member lists are joined into one group. */
function groupBy(pairs: [Position, Position][]): [Position[], Position[]][] {
  const members = new Map<Position, Position[]>()
  for (const [g, m] of pairs) members.set(g, [...(members.get(g) ?? []), m])
  const joined = new Map<string, [Position[], Position[]]>()
  for (const [g, list] of members) {
    const id = list.join()
    const row = joined.get(id)
    if (row) row[0].push(g)
    else joined.set(id, [[g], list])
  }
  return [...joined.values()]
}

/** "BTN против опена CO", "MP, CO, BTN против опена UTG", "RFI · CO", "Размеры рейзов", "Проверка раздела". */
export function useLessonTitle() {
  const { t } = useTranslation()
  const spotLabel = useSpotLabel()
  const pos = usePositionName()
  const list = (ps: Position[]) => ps.map(pos).join(', ')
  return (item: PathItem): string => {
    if (item.type !== 'lesson') return t(`learn.${item.type}Title`)
    const spots = item.keys.map(spotOf)
    if (spots.length === 1) return spotLabel(spots[0])
    if (item.kind === 'rfi') return t('spotLabel.rfi', { hero: list(spots.map((s) => s.hero)) })
    if (item.kind === 'vsLimp') return spots.map(spotLabel).join('; ')
    const pairs = spots.flatMap((s): [Position, Position][] => ('villain' in s ? [[s.villain, s.hero]] : []))
    const byVillain = groupBy(pairs).map(([villains, heroes]) => ({ heroes, villains }))
    const byHero = groupBy(pairs.map(([v, h]) => [h, v])).map(([heroes, villains]) => ({ heroes, villains }))
    return (byHero.length < byVillain.length ? byHero : byVillain)
      .map((g) => t(`spotLabel.${item.kind}`, { hero: list(g.heroes), villain: list(g.villains) }))
      .join('; ')
  }
}
