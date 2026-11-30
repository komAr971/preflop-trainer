import { create } from 'zustand'
import type { Action } from '../core/chart'
import {
  EXAM_NEED,
  buildPath,
  isPassed,
  passItem,
  setMissed,
  stepDeck,
  warmupDeck,
  type LessonCard,
  type PathItem,
  type Step,
} from '../core/lessons'
import { onAnswer } from '../core/review'
import { DEFAULT_THRESHOLD, correctActions, sizeMatches } from '../core/trainer'
import { cardQuestion, useTrainer, type AnswerResult, type Question } from './trainerStore'

export interface LessonAnswer {
  card: LessonCard
  answer: AnswerResult
}

/** The lesson on screen. Nothing of it is stored until an exam ends. */
export interface LessonSession {
  item: PathItem
  /** offer — a warm-up before a new lesson; look — the table; play — hands; result — after the exam. */
  phase: 'offer' | 'look' | 'play' | 'result'
  step: Step | 'warmup'
  /** Hands left, the current one first. */
  deck: LessonCard[]
  /** Hands of the step answered for good. */
  done: number
  total: number
  question: Question | null
  answer: AnswerResult | null
  /** Exam answers so far (shown only at the end). */
  results: LessonAnswer[]
  warmup: LessonCard[]
}

interface LessonState {
  session: LessonSession | null
  /** Opens a lesson; a new one first offers a warm-up when there is something to repeat. */
  start: (item: PathItem) => Promise<void>
  /** "Pass now": straight to the exam. */
  startExam: (item: PathItem) => void
  startWarmup: () => void
  /** To the table (or past the warm-up). */
  look: () => void
  play: (step: Step) => void
  submit: (action: Action, sizeBb?: number) => void
  next: () => void
  close: () => void
}

/** The steps after `step` that the item has. */
const FOLLOWING: Record<Step, Step | null> = { easy: 'borders', borders: 'exam', exam: null }

let questionId = 1

export const useLesson = create<LessonState>()((set, get) => {
  const patch = (p: Partial<LessonSession>) => {
    const { session } = get()
    if (session) set({ session: { ...session, ...p } })
  }

  const blank = (item: PathItem): LessonSession => ({
    item,
    phase: 'look',
    step: 'easy',
    deck: [],
    done: 0,
    total: 0,
    question: null,
    answer: null,
    results: [],
    warmup: [],
  })

  const question = (card: LessonCard): Question => {
    const { chart, rng } = useTrainer.getState()
    return cardQuestion(chart, card, questionId++, rng)
  }

  const deal = (step: LessonSession['step'], deck: LessonCard[]) =>
    patch({ phase: 'play', step, deck, done: 0, total: deck.length, question: question(deck[0]), answer: null, results: [] })

  const finishExam = (results: LessonAnswer[]) => {
    const { session } = get()
    if (!session) return
    const { item } = session
    const { lessons, setLessons } = useTrainer.getState()
    const wrong = results.filter((r) => !r.answer.correct)
    const passed = results.length - wrong.length >= EXAM_NEED[item.type]
    setLessons(passed ? passItem(lessons, item, Date.now()) : setMissed(lessons, item, wrong.map((r) => r.card)))
    patch({ phase: 'result', question: null, answer: null, results })
  }

  return {
    session: null,

    start: async (item) => {
      const { repo, chartId, chart, lessons, reviews, rng } = useTrainer.getState()
      let warmup: LessonCard[] = []
      if (!isPassed(lessons, item)) {
        const attempts = (await repo?.listAttempts(chartId).catch(() => [])) ?? []
        warmup = warmupDeck(chart, buildPath(chart), lessons, reviews, attempts, rng)
      }
      set({ session: { ...blank(item), warmup, phase: warmup.length ? 'offer' : 'look' } })
    },

    startExam: (item) => {
      set({ session: blank(item) })
      get().play('exam')
    },

    startWarmup: () => {
      const { session } = get()
      if (session?.warmup.length) deal('warmup', session.warmup)
    },

    look: () => patch({ phase: 'look', question: null, answer: null }),

    play: (first) => {
      const { session } = get()
      if (!session) return
      const { chart, lessons, rng } = useTrainer.getState()
      // A step without hands (a tiny table) is skipped.
      for (let step: Step | null = session.item.type === 'lesson' ? first : 'exam'; step; step = FOLLOWING[step]) {
        const deck = stepDeck(chart, session.item, step, lessons, rng)
        if (deck.length) return deal(step, deck)
      }
    },

    submit: (action, sizeBb) => {
      const { session } = get()
      if (!session?.question || session.answer || session.phase !== 'play') return
      const t = useTrainer.getState()
      const { question: q, step, item } = session
      // Mixed hands: every answer played at least a quarter of the time is right.
      const accepted = correctActions(q.freqs, DEFAULT_THRESHOLD)
      const rule = q.scenario.actions.find((o) => o.action === 'raise')?.rule
      const size =
        item.type === 'sizes' && step === 'exam' && rule && sizeBb !== undefined
          ? { entered: sizeBb, rule, ok: sizeMatches(sizeBb, rule.to, t.settings.sizeTolerance) }
          : undefined
      const answer: AnswerResult = { action, accepted, correct: accepted.includes(action) && (size?.ok ?? true), size }

      let { reviews, counter } = t
      if (step === 'warmup') {
        // Repeating mistakes moves the review queue along.
        counter += 1
        reviews = onAnswer(reviews, q, answer.correct, counter)
        useTrainer.setState({ reviews, counter })
      }
      t.repo
        ?.recordAttempt(
          { chartId: t.chartId, spotKey: q.spotKey, hand: q.hand, action, correct: answer.correct, ts: Date.now(), lesson: true },
          reviews,
          counter,
        )
        .catch((e) => console.error('Failed to save attempt', e))

      const card = session.deck[0]
      if (step !== 'exam') {
        patch({ answer })
        return
      }
      const results = [...session.results, { card, answer }]
      const deck = session.deck.slice(1)
      if (deck.length) patch({ deck, results, done: results.length, question: question(deck[0]) })
      else finishExam(results)
    },

    next: () => {
      const { session } = get()
      if (!session?.answer || session.step === 'exam') return
      const [card, ...rest] = session.deck
      // A mistake comes back at the end of the step (not in the warm-up).
      const again = !session.answer.correct && session.step !== 'warmup'
      const deck = again ? [...rest, card] : rest
      const done = session.done + (again ? 0 : 1)
      if (deck.length) {
        patch({ deck, done, question: question(deck[0]), answer: null })
        return
      }
      if (session.step === 'warmup') get().look()
      else get().play(FOLLOWING[session.step]!)
    },

    close: () => set({ session: null }),
  }
})

// Another chart: the lesson on screen no longer belongs to it.
useTrainer.subscribe((s, prev) => {
  if (s.chart !== prev.chart) useLesson.getState().close()
})
