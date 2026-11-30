import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PRESET_MULTIPLIERS, presetSize } from '../core/betPresets'
import type { Action } from '../core/chart'
import type { LessonSession } from '../store/lessonStore'
import { useLesson } from '../store/lessonStore'
import { useTrainer } from '../store/trainerStore'
import { playSound, type SoundKind } from '../ui/sound'
import { ActionBar } from './ActionBar'
import { HOTKEYS } from './actionLabels'
import { BetSizer } from './BetSizer'
import { Feedback } from './Feedback'
import { RangeGrid } from './RangeGrid'
import { useSpotText } from './spotText'
import { Table } from './Table'
import { usePositionName } from './usePositionName'

const AUTO_NEXT_MS = 700

const sound = (kind: SoundKind) => {
  const { sound: on, soundKinds, volume } = useTrainer.getState().settings
  if (on && soundKinds[kind]) playSound(kind, volume)
}

/** One hand of a lesson. In the exam nothing tells whether the answer was right. */
export function LessonHand({ session }: { session: LessonSession & { question: NonNullable<LessonSession['question']> } }) {
  const { t } = useTranslation()
  const { question, answer, step, item, done, total } = session
  const chart = useTrainer((s) => s.chart)
  const submit = useLesson((s) => s.submit)
  const next = useLesson((s) => s.next)
  const close = useLesson((s) => s.close)
  const pos = usePositionName()
  const spotText = useSpotText(question.scenario)
  const compiled = chart.spots.get(question.spotKey)!

  const sizing = item.type === 'sizes' && step === 'exam'
  const options = question.scenario.actions.filter((o) => !sizing || o.action === 'raise')
  const [chosen, setChosen] = useState<{ id: number; bb: number } | null>(null)
  const raiseSize = chosen?.id === question.id ? chosen.bb : question.scenario.minRaiseBb
  // The hint belongs to its hand: the next one starts closed.
  const [hintId, setHintId] = useState<number | null>(null)
  const hint = step === 'easy' && hintId === question.id

  const act = useCallback(
    (action: Action) => submit(action, sizing ? raiseSize : undefined),
    [submit, sizing, raiseSize],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return
      const key = e.key.toLowerCase()
      if (answer) {
        if (key !== ' ' && key !== 'enter' && key !== 'escape') return
        e.preventDefault()
        next()
        return
      }
      const action = (Object.keys(HOTKEYS) as Action[]).find((a) => HOTKEYS[a] === key)
      if (action && options.some((o) => o.action === action)) act(action)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => sound('deal'), [question.id])
  useEffect(() => {
    if (answer) sound(answer.correct ? 'correct' : 'wrong')
  }, [answer])
  useEffect(() => {
    if (!answer?.correct) return
    const id = window.setTimeout(next, AUTO_NEXT_MS)
    return () => window.clearTimeout(id)
  }, [answer, next])

  const feedback = answer && (
    <Feedback
      answer={answer}
      hand={question.hand}
      freqs={question.freqs}
      spot={question.scenario.spot}
      compiled={compiled}
      onNext={next}
    />
  )

  return (
    <main className="main lesson-hand">
      <div className="lesson-head">
        <button type="button" className="lesson-exit" aria-label={t('learn.toPath')} onClick={close}>
          ✕
        </button>
        <span className="lesson-step">{t(`learn.step.${sizing || item.type === 'check' ? (step === 'warmup' ? 'warmup' : item.type) : step}`)}</span>
        <progress value={done} max={total} aria-label={t('learn.progress')} />
        <span className="lesson-count" data-testid="lesson-count">
          {done}/{total}
        </span>
        {step === 'easy' && (
          <button type="button" className="lesson-hint" aria-pressed={hint} onClick={() => setHintId(hint ? null : question.id)}>
            {t('learn.hint')}
          </button>
        )}
      </div>
      <p className="spot-text" data-testid="spot-text" data-spot={question.spotKey}>
        <b>{pos(question.scenario.spot.hero)}</b> · {spotText}
      </p>
      <Table scenario={question.scenario} cards={question.cards} questionId={question.id} timer={null} />
      {sizing && (
        <BetSizer
          min={question.scenario.minRaiseBb}
          max={100}
          value={raiseSize}
          onChange={(bb) => setChosen({ id: question.id, bb })}
          onSubmit={() => act('raise')}
          presets={PRESET_MULTIPLIERS.map((m) => ({ label: `x${m}`, value: presetSize(m, question.scenario) }))}
        />
      )}
      <ActionBar
        spot={question.scenario.spot}
        options={options}
        disabled={answer !== null}
        chosen={answer?.action ?? undefined}
        accepted={answer?.accepted}
        onAction={act}
        raiseSize={sizing ? raiseSize : undefined}
      />
      <div className="feedback-slot">{answer?.correct && feedback}</div>
      {answer && !answer.correct && (
        <div className="modal-backdrop" data-testid="mistake-modal">
          <div className="modal" role="dialog" aria-modal="true" aria-label={t('feedback.wrong')}>
            {feedback}
          </div>
        </div>
      )}
      {hint && !answer && (
        <div className="modal-backdrop" onClick={() => setHintId(null)}>
          <div className="modal hint-modal" role="dialog" aria-modal="true" aria-label={t('learn.hint')}>
            <RangeGrid spot={compiled} />
            <button type="button" className="primary-btn" autoFocus onClick={() => setHintId(null)}>
              {t('learn.hintClose')}
            </button>
          </div>
        </div>
      )}
    </main>
  )
}
