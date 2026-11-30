import type { ChartId, TrainerDb } from './repo'

/** Charts that used to be built in. Their history moves to an own chart with the same name once it appears. */
export const RETIRED_CHARTS: { id: number; name: string }[] = [
  { id: -1, name: 'Greenline 2026 — стандарт' },
  { id: -2, name: 'Greenline 2026 — RFI узко' },
  { id: -3, name: 'Greenline 2026 — RFI широко' },
]

/**
 * Attempts, drawings and the review queue of retired built-ins go to the own chart with the same name.
 * Safe to repeat; returns the charts whose progress changed. Every device does it on its own:
 * attempts already in the cloud keep the old id there and are moved when pulled.
 * Call inside a transaction with ownCharts, attempts, drawings, progress and meta.
 */
export async function adoptRetired(db: TrainerDb): Promise<ChartId[]> {
  const changed: ChartId[] = []
  const own = (await db.ownCharts.toArray()).filter((c) => !c.deleted).sort((a, b) => (a.id < b.id ? -1 : 1))
  for (const { id: oldId, name } of RETIRED_CHARTS) {
    const target = own.find((c) => c.name === name)?.id
    if (!target) continue
    await db.attempts.where('chartId').equals(oldId).modify({ chartId: target })
    await db.drawings.where('chartId').equals(oldId).modify({ chartId: target })
    const old = await db.progress.get(oldId)
    if (old) {
      if (!(await db.progress.get(target))) {
        await db.progress.put({ ...old, chartId: target })
        changed.push(target)
      }
      await db.progress.delete(oldId)
    }
    const active = await db.meta.get('activeChartId')
    if (active?.value === oldId) await db.meta.put({ key: 'activeChartId', value: target })
  }
  return changed
}
