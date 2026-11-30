import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Action } from '../core/chart'
import { ALL_SPOTS } from '../core/chartEdit'
import {
  EXAM,
  EXAM_NEED,
  buildPath,
  currentItem,
  isPassed,
  itemStatus,
  landmarks,
  pathItems,
  sizeExamples,
  weakLessons,
  type PathItem,
} from '../core/lessons'
import { buildScenario } from '../core/scenario'
import { useLesson, type LessonSession } from '../store/lessonStore'
import { useTrainer } from '../store/trainerStore'
import { navigate } from '../ui/useHashRoute'
import { LessonHand } from './LessonHand'
import { RangeGrid } from './RangeGrid'
import { useActionName } from './actionLabels'
import { useLessonTitle } from './lessonTitle'
import { useSizeRuleText } from './sizeRuleText'
import { useSpotLabel } from './spotLabel'

const spotOf = (key: string) => ALL_SPOTS.find((s) => s.key === key)!.spot

/** Lessons to repeat, from the training statistics. */
function useWeak(): Set<string> {
  const repo = useTrainer((s) => s.repo)
  const chartId = useTrainer((s) => s.chartId)
  const chart = useTrainer((s) => s.chart)
  const lessons = useTrainer((s) => s.lessons)
  const dataVersion = useTrainer((s) => s.dataVersion)
  const [weak, setWeak] = useState(new Set<string>())
  useEffect(() => {
    let live = true
    const load = async () => {
      const attempts = (await repo?.listAttempts(chartId)) ?? []
      if (live) setWeak(weakLessons(buildPath(chart), lessons, attempts))
    }
    load().catch((e) => console.error('Failed to load attempts', e))
    return () => {
      live = false
    }
  }, [repo, chartId, chart, lessons, dataVersion])
  return weak
}

function PathView() {
  const { t } = useTranslation()
  const title = useLessonTitle()
  const chart = useTrainer((s) => s.chart)
  const lessons = useTrainer((s) => s.lessons)
  const { start, startExam } = useLesson.getState()
  const path = useMemo(() => buildPath(chart), [chart])
  const weak = useWeak()
  const lessonItems = pathItems(path).filter((i) => i.type === 'lesson')
  const done = lessonItems.filter((i) => isPassed(lessons, i)).length
  const current = currentItem(path, lessons)

  return (
    <main className="learn">
      <div className="learn-top">
        <div>
          <p className="learn-chart">{chart.name}</p>
          <p className="learn-progress" data-testid="learn-progress">
            {t('learn.done', { done, total: lessonItems.length })}
          </p>
          <progress value={done} max={lessonItems.length} aria-label={t('learn.progress')} />
        </div>
        {current ? (
          <button type="button" className="primary-btn" onClick={() => void start(current)}>
            {t('learn.continue')}
            <small>{title(current)}</small>
          </button>
        ) : (
          <button type="button" className="primary-btn" onClick={() => navigate({ page: 'train' })}>
            {t('learn.allDone')}
          </button>
        )}
      </div>
      {path.map((section) => (
        <section key={section.kind} className="learn-section">
          <h2>{t(`spotKind.${section.kind}`)}</h2>
          <ol>
            {section.items.map((item) => {
              const status = itemStatus(path, lessons, item)
              return (
                <li key={item.id} className={`learn-item is-${status}`} data-testid={`item-${item.id}`} data-status={status}>
                  <button
                    type="button"
                    className="learn-open"
                    disabled={status === 'locked'}
                    onClick={() => void start(item)}
                  >
                    <span className="learn-mark" aria-hidden="true">
                      {status === 'passed' ? '✓' : status === 'open' ? '▶' : '🔒'}
                    </span>
                    <span className="learn-name">{title(item)}</span>
                    <span className="sr-only">{t(`learn.status.${status}`)}</span>
                  </button>
                  {weak.has(item.id) && <span className="tag tag-weak">{t('learn.repeat')}</span>}
                  {item.type === 'lesson' && status === 'open' && (
                    <button type="button" className="learn-exam" onClick={() => startExam(item)}>
                      {t('learn.passNow')}
                    </button>
                  )}
                </li>
              )
            })}
          </ol>
        </section>
      ))}
    </main>
  )
}

function LookView({ item }: { item: PathItem }) {
  const { t } = useTranslation()
  const title = useLessonTitle()
  const name = useActionName()
  const ruleText = useSizeRuleText()
  const spotLabel = useSpotLabel()
  const chart = useTrainer((s) => s.chart)
  const { play, startExam, close } = useLesson.getState()
  const spot = chart.spots.get(item.keys[0])!
  const pct = (n: number) => `${n.toFixed(n < 10 ? 1 : 0)}%`

  return (
    <main className="learn lesson-look">
      <button type="button" className="lesson-back" onClick={close}>
        ← {t('learn.toPath')}
      </button>
      <h2>{title(item)}</h2>
      {item.type === 'lesson' && (
        <>
          <ul className="landmarks" data-testid="landmarks">
            {landmarks(spot).map((l) => {
              switch (l.kind) {
                case 'width': {
                  const parts = (['raise', 'call'] as const)
                    .filter((a) => l[a] > 0)
                    .map((a) => `${name(spot.spot, a).toLowerCase()} ${pct(l[a])}`)
                  return <li key={l.kind}>{parts.length ? t('learn.landmark.width', { parts: parts.join(', ') }) : t('learn.landmark.nothing')}</li>
                }
                case 'pairs':
                  return <li key={l.kind}>{t('learn.landmark.pairs', { from: l.from })}</li>
                case 'aces':
                  return (
                    <li key={l.kind}>
                      {t('learn.landmark.aces', {
                        list: [
                          l.suited && t('learn.landmark.suited', { from: l.suited }),
                          l.offsuit && t('learn.landmark.offsuit', { from: l.offsuit }),
                        ]
                          .filter(Boolean)
                          .join(', '),
                      })}
                    </li>
                  )
                case 'list':
                  return <li key={l.action}>{t('learn.landmark.list', { action: name(spot.spot, l.action), range: l.range.replaceAll(',', ', ') })}</li>
              }
            })}
          </ul>
          <div className="look-chart">
            <RangeGrid spot={spot} />
          </div>
          <p className="legend">
            <span className="legend-raise">{name(spot.spot, 'raise')}</span>
            {[...spot.hands.values()].some((f) => f.call > 0) && <span className="legend-call">{name(spot.spot, 'call')}</span>}
            {[...spot.hands.values()].some((f) => f.fold > 0) && <span className="legend-fold">{name(spot.spot, 'fold')}</span>}
          </p>
        </>
      )}
      {item.type === 'sizes' && (
        <ul className="landmarks">
          {sizeExamples(chart, item).map(({ keys }) => {
            const s = buildScenario(chart.spots.get(keys[0])!, chart.sizings, () => 0)
            const rule = s.actions.find((a) => a.action === 'raise')!.rule!
            return (
              <li key={keys[0]}>
                <b>{ruleText(rule)}</b>
                <br />
                <span className="muted">{keys.map((k) => spotLabel(spotOf(k))).join('; ')}</span>
              </li>
            )
          })}
        </ul>
      )}
      <p className="muted">{t(`learn.about.${item.type}`, { count: EXAM[item.type], need: EXAM_NEED[item.type] })}</p>
      <div className="look-actions">
        <button type="button" className="primary-btn" onClick={() => play('easy')}>
          {t(item.type === 'lesson' ? 'learn.begin' : 'learn.beginExam')}
        </button>
        {item.type === 'lesson' && (
          <button type="button" className="secondary-btn" onClick={() => startExam(item)}>
            {t('learn.passNow')}
          </button>
        )}
      </div>
    </main>
  )
}

function ResultView({ session }: { session: LessonSession }) {
  const { t } = useTranslation()
  const title = useLessonTitle()
  const name = useActionName()
  const spotLabel = useSpotLabel()
  const ruleText = useSizeRuleText()
  const chart = useTrainer((s) => s.chart)
  const lessons = useTrainer((s) => s.lessons)
  const { startExam, start, close } = useLesson.getState()
  const { item, results } = session
  const wrong = results.filter((r) => !r.answer.correct)
  const right = results.length - wrong.length
  const passed = right >= EXAM_NEED[item.type]
  const nextItem = currentItem(buildPath(chart), lessons)

  return (
    <main className="learn lesson-result" data-testid="lesson-result" data-passed={passed}>
      <h2>{passed ? t('learn.passed') : t('learn.failed')}</h2>
      <p className="result-title">{title(item)}</p>
      <p className={`result-score ${passed ? 'ok' : 'bad'}`} data-testid="result-score">
        {t('learn.score', { right, total: results.length, need: EXAM_NEED[item.type] })}
      </p>
      <div className="look-actions">
        {passed && nextItem && (
          <button type="button" className="primary-btn" onClick={() => void start(nextItem)}>
            {t('learn.nextLesson')}
            <small>{title(nextItem)}</small>
          </button>
        )}
        {!passed && (
          <button type="button" className="primary-btn" onClick={() => startExam(item)}>
            {t('learn.again')}
          </button>
        )}
        <button type="button" className="secondary-btn" onClick={close}>
          {t('learn.toPath')}
        </button>
      </div>
      {wrong.length > 0 && (
        <>
          <h3>{t('learn.mistakes')}</h3>
          <ul className="mistakes">
            {wrong.map(({ card, answer }, i) => {
              const spot = chart.spots.get(card.spotKey)!
              const label = (a: Action) => name(spot.spot, a)
              return (
                <li key={i} data-testid="exam-mistake">
                  <details>
                    <summary>
                      <b>{card.hand}</b> · {spotLabel(spot.spot)}
                      <br />
                      {answer.size && answer.accepted.includes('raise') ? (
                        <span>
                          {t('size.wrong', { entered: answer.size.entered, to: answer.size.rule.to })} ({ruleText(answer.size.rule)})
                        </span>
                      ) : (
                        <span>
                          {t('learn.yours', { action: label(answer.action!), right: answer.accepted.map(label).join(t('why.or')) })}
                        </span>
                      )}
                    </summary>
                    <div className="look-chart">
                      <RangeGrid spot={spot} highlight={card.hand} />
                    </div>
                  </details>
                </li>
              )
            })}
          </ul>
          {item.type === 'lesson' && (
            <div className="look-chart">
              <RangeGrid spot={chart.spots.get(item.keys[0])!} />
            </div>
          )}
        </>
      )}
    </main>
  )
}

function OfferView({ session }: { session: LessonSession }) {
  const { t } = useTranslation()
  const { startWarmup, look, close } = useLesson.getState()
  return (
    <main className="learn lesson-look">
      <button type="button" className="lesson-back" onClick={close}>
        ← {t('learn.toPath')}
      </button>
      <h2>{t('learn.warmupTitle')}</h2>
      <p>{t('learn.warmupText', { count: session.warmup.length })}</p>
      <div className="look-actions">
        <button type="button" className="primary-btn" onClick={startWarmup}>
          {t('learn.warmupStart')}
        </button>
        <button type="button" className="secondary-btn" onClick={look}>
          {t('learn.warmupSkip')}
        </button>
      </div>
    </main>
  )
}

/** The main screen: the path of the active chart, or the lesson being taken. */
export function LearnPage() {
  const ready = useTrainer((s) => s.ready)
  const session = useLesson((s) => s.session)
  // Each stage starts from the top of the page.
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, and an effect's result must be a cleanup.
    window.scrollTo(0, 0)
  }, [session?.phase, session?.item])
  if (!ready) return null
  if (!session) return <PathView />
  if (session.phase === 'offer') return <OfferView session={session} />
  if (session.phase === 'look') return <LookView item={session.item} />
  if (session.phase === 'result') return <ResultView session={session} />
  return session.question && <LessonHand session={{ ...session, question: session.question }} />
}
