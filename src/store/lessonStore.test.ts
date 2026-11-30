import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_LESSONS, buildPath, isPassed, pathItems, type PathItem } from '../core/lessons'
import { correctActions } from '../core/trainer'
import { starterChart } from '../data/starterChart'
import { STARTER_ID, TrainerDb, createDexieRepo, type Repo } from '../db/repo'
import { useLesson } from './lessonStore'
import { useTrainer } from './trainerStore'

const lesson = () => useLesson.getState()
const session = () => useLesson.getState().session!
const trainer = () => useTrainer.getState()
const item = (id: string): PathItem => pathItems(buildPath(trainer().chart)).find((i) => i.id === id)!

let repo: Repo
let n = 0
beforeEach(async () => {
  repo = createDexieRepo(new TrainerDb(`lesson-${n++}`))
  await trainer().init(repo)
  lesson().close()
})

const right = () => correctActions(session().question!.freqs)[0]
const wrong = () => session().question!.scenario.actions.find((o) => !correctActions(session().question!.freqs).includes(o.action))!.action
/** Right size of the raise on the table. */
const size = () => session().question!.scenario.actions.find((o) => o.action === 'raise')!.rule!.to
function answerAll(mistakes = 0) {
  for (let i = 0; session().phase === 'play'; i++) lesson().submit(i < mistakes ? wrong() : right())
}

describe('a lesson', () => {
  it('goes look → easy → borders → exam → result and opens the next one', async () => {
    const utg = item('rfi:UTG')
    await lesson().start(utg)
    expect(session().phase).toBe('look')
    lesson().play('easy')
    for (const step of ['easy', 'borders']) {
      expect(session().step).toBe(step)
      while (session().step === step) {
        lesson().submit(right())
        lesson().next()
      }
    }
    expect(session().step).toBe('exam')
    answerAll()
    expect(session().phase).toBe('result')
    expect(session().results).toHaveLength(20)
    expect(isPassed(trainer().lessons, utg)).toBe(true)
    await expect.poll(async () => isPassed((await repo.loadProgress(STARTER_ID)).lessons, utg)).toBe(true)
    // Training now deals the passed spot only.
    for (let i = 0; i < 20; i++) {
      trainer().next()
      expect(trainer().tables[0].question.spotKey).toBe('rfi:UTG')
    }
  })

  it('a mistake in practice comes back at the end of the step', async () => {
    await lesson().start(item('rfi:UTG'))
    lesson().play('easy')
    const first = session().deck[0]
    lesson().submit(wrong())
    expect(session().answer?.correct).toBe(false)
    lesson().next()
    expect(session().deck.at(-1)).toEqual(first)
    expect(session().done).toBe(0)
  })

  it('the exam runs to the end without feedback; one mistake fails it and comes back next time', async () => {
    const utg = item('rfi:UTG')
    lesson().startExam(utg)
    const missed = session().deck[0]
    lesson().submit(wrong())
    expect(session().answer).toBeNull()
    answerAll()
    expect(session().phase).toBe('result')
    expect(isPassed(trainer().lessons, utg)).toBe(false)
    lesson().startExam(utg)
    expect(session().deck).toContainEqual(missed)
  })

  it('hands count for the day but not for accuracy', async () => {
    lesson().startExam(item('rfi:UTG'))
    answerAll()
    await expect.poll(async () => (await repo.attemptTimestamps()).length).toBe(20)
    expect(await repo.listAttempts(STARTER_ID)).toEqual([])
  })
})

describe('sizes', () => {
  it('asks the raise size: 10 of 10', () => {
    const sizes = item('sizes:vsOpen')
    lesson().startExam(sizes)
    while (session().phase === 'play') lesson().submit('raise', size())
    expect(session().results).toHaveLength(10)
    expect(isPassed(trainer().lessons, sizes)).toBe(true)
  })
  it('a wrong size fails', () => {
    const sizes = item('sizes:vsOpen')
    lesson().startExam(sizes)
    lesson().submit('raise', size() + 1)
    while (session().phase === 'play') lesson().submit('raise', size())
    expect(isPassed(trainer().lessons, sizes)).toBe(false)
  })
})

describe('a section check', () => {
  it('27 of 30 pass, 26 do not', () => {
    const check = item('check:rfi')
    lesson().startExam(check)
    answerAll(4)
    expect(session().results).toHaveLength(30)
    expect(isPassed(trainer().lessons, check)).toBe(false)
    lesson().startExam(check)
    answerAll(3)
    expect(isPassed(trainer().lessons, check)).toBe(true)
  })
})

describe('warm-up', () => {
  it('is offered before a new lesson when there are mistakes; repeating moves the queue', async () => {
    trainer().setLessons({ ...EMPTY_LESSONS, passed: { 'rfi:UTG': 1 } })
    useTrainer.setState({ reviews: [{ spotKey: 'rfi:UTG', hand: 'AA', box: 0, due: 1 }] })
    await lesson().start(item('rfi:HJ'))
    expect(session().phase).toBe('offer')
    lesson().startWarmup()
    expect(session().deck).toHaveLength(10)
    while (session().step === 'warmup' && session().phase === 'play') {
      lesson().submit(right())
      lesson().next()
    }
    expect(session().phase).toBe('look')
    expect(trainer().reviews.find((r) => r.hand === 'AA')?.box).toBe(1)
  })
})

it('another chart closes the lesson and has its own progress', async () => {
  lesson().startExam(item('rfi:UTG'))
  answerAll()
  const id = await repo.saveChart({ ...starterChart, name: 'Другой' })
  await trainer().selectChart(id)
  expect(useLesson.getState().session).toBeNull()
  expect(trainer().lessons.passed).toEqual({})
})
