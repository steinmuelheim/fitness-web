import { describe, expect, it } from 'vitest'
import { defaultSettings, type Exercise, type LoggedSet, type MuscleGroup, type Workout } from '../../domain/model'
import { computeHomeState } from './homeState'

const today = '2026-11-12' // Thursday
const T0 = '2026-11-11T10:00:00.000Z'
const ex = (id: string, name: string, group: MuscleGroup, kind: Exercise['kind'] = 'WEIGHT_REPS', archived = false): Exercise =>
  ({ id, name, group, kind, archived, updatedAt: T0 })
const bench = ex('bench', 'Bankdruecken', 'CHEST')
const dips = ex('dips', 'Dips', 'TRICEPS', 'REPS_ONLY')
const unused = ex('unused', 'Arnold', 'SHOULDER')

const sets = (e: string, w: number | null, reps: number, n: number, done = true): LoggedSet[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${e}-${w}-${reps}-${i + 1}-${done}`, exerciseId: e, weightKg: w, reps, done }))
const workout = (id: string, date: string, s: LoggedSet[], finished = true): Workout => ({
  id, date, startedAt: T0, finishedAt: finished ? '2026-11-11T11:00:00.000Z' : null,
  exerciseOrder: [...new Set(s.map((x) => x.exerciseId))], sets: s.map((x) => ({ ...x, id: `${id}-${x.id}` })), quick: null, updatedAt: T0,
})
const quick = (id: string, date: string, ...groups: MuscleGroup[]): Workout => ({
  id, date, startedAt: T0, finishedAt: T0, exerciseOrder: [], sets: [], quick: { groups, note: null }, updatedAt: T0,
})
const settings = defaultSettings()
const mon = '2026-11-09', tue = '2026-11-10', wed = '2026-11-11'
const state = (ws: Workout[], es: Exercise[] = [bench, dips], day = today) => computeHomeState(day, ws, es, settings)
const chest = (s: ReturnType<typeof state>) => s.cards.find((c) => c.group === 'CHEST')!

describe('computeHomeState', () => {
  it('recordsOnlyDoneSetsHeaviestWeightSortedByName', () => {
    const old = ex('old', 'Aaa Archiviert', 'BACK', 'WEIGHT_REPS', true)
    const s = state([
      workout('w1', wed, [...sets('bench', 80, 8, 1), ...sets('bench', 85, 5, 1), ...sets('bench', 90, 3, 1, false),
        ...sets('dips', null, 25, 1), ...sets('unused', 20, 5, 1, false), ...sets('old', 50, 10, 3)]),
      quick('q1', tue, 'LEGS'),
    ], [dips, unused, old, bench])
    expect(s.records.map((r) => r.exercise.id)).toEqual(['bench', 'dips'])
    const b = s.records[0]
    expect(b.top.weightKg).toBe(85)
    expect(b.allWeights.map((w) => w.weightKg)).toEqual([85, 80])
    expect(s.records[1].top.reps).toBe(25)
  })

  it('records_excludeArchivedExercises', () => {
    const s = state([workout('w', wed, sets('bench', 80, 8, 1))], [{ ...bench, archived: true }])
    expect(s.records).toEqual([])
  })
  it('records_excludeExercisesWithoutDoneSets', () => {
    const s = state([workout('w', wed, sets('bench', 80, 8, 3, false))])
    expect(s.records).toEqual([])
  })
  it('records_sortedByName_notById', () => {
    const a = ex('z-id', 'Anton', 'BACK'), b = ex('a-id', 'Zeta', 'BACK')
    const s = state([workout('w', wed, [...sets('a-id', 10, 5, 1), ...sets('z-id', 10, 5, 1)])], [b, a])
    expect(s.records.map((r) => r.exercise.name)).toEqual(['Anton', 'Zeta'])
  })
  it('records_quickEntryProducesNone', () => {
    expect(state([quick('q', wed, 'CHEST')]).records).toEqual([])
  })
  it('records_includeRunningWorkoutSets', () => {
    const s = state([workout('r', today, sets('bench', 70, 5, 1), false)])
    expect(s.records.map((r) => r.exercise.id)).toEqual(['bench'])
  })

  it('noRunningWorkoutWhenAllFinished', () => {
    expect(state([workout('w1', wed, sets('bench', 80, 8, 3))]).hasRunningWorkout).toBe(false)
  })
  it('hasRunningWorkout_falseWhenAllFinished', () => {
    const s = state([workout('w1', wed, sets('bench', 80, 8, 3))])
    expect(s.hasRunningWorkout).toBe(false)
    expect(s.runningSince).toBeNull()
  })

  it('cardsPauseRestAndRunning', () => {
    const s = state([workout('w1', wed, sets('bench', 80, 8, 3)), workout('w2', today, sets('dips', null, 10, 2), false)])
    expect(chest(s).state.kind).toBe('pause')
    expect(s.cards.find((c) => c.group === 'TRICEPS')!.state).toEqual({ kind: 'inProgress', setsToday: 2, needed: 3 })
    expect(s.cards).toHaveLength(9)
    expect(s.rest.required).toBe(1)
    expect(s.rest.atRisk).toBe(false)
    expect(s.hasRunningWorkout).toBe(true)
  })

  it('restDays_dayWithTwoSetsOfTwoGroupsIsNotARestDay', () => {
    const s = state([mon, tue, wed].map((d, i) => workout('w' + i, d, [...sets('bench', 80, 8, 2), ...sets('dips', null, 10, 2)])))
    expect(s.rest.restDays).toBe(0)
    expect(s.rest.required).toBe(1)
  })
  it('restDays_dayWithOnlyUntickedSetIsARestDay', () => {
    const s = state([workout('w1', mon, sets('bench', 80, 8, 1)), workout('w2', tue, sets('bench', 80, 8, 3, false)), workout('w3', wed, sets('bench', 80, 8, 1))])
    expect(s.rest.restDays).toBe(1)
  })
  it('restDays_quickEntryDayIsNotARestDay', () => {
    const s = state([quick('q1', mon, 'CHEST'), quick('q2', tue, 'LEGS'), quick('q3', wed, 'BACK', 'ABS')])
    expect(s.rest.restDays).toBe(0)
  })
  it('restDays_unknownExerciseWithDoneSetStillCountsAsTraining', () => {
    const s = state([mon, tue, wed].map((d, i) => workout('w' + i, d, sets('ghost', 50, 5, 1))))
    expect(s.rest.restDays).toBe(0)
  })
  it('restDays_runningWorkoutWithDoneSetCounts', () => {
    const s = state([workout('w1', mon, sets('bench', 80, 8, 1)), workout('w2', tue, sets('bench', 80, 8, 1), false)])
    expect(s.rest.restDays).toBe(1)
  })
  it('restDays_countAnyDoneSetOrQuickEntry', () => {
    const s = state([workout('w1', mon, sets('bench', 80, 8, 1)), quick('q', tue, 'ABS')])
    expect(s.rest.restDays).toBe(1) // only Wednesday free
  })

  it('dateChange_recomputesCards (pure)', () => {
    const ws = [quick('q1', '2026-11-14', 'CHEST'), quick('q2', '2026-11-15', 'CHEST')]
    const sun = state(ws, [], '2026-11-15')
    expect(chest(sun).state.kind).toBe('done')
    expect(chest(sun).daysThisWeek).toBe(2)
    expect(chest(state(ws, [], '2026-11-16')).daysThisWeek).toBe(0)
    expect(chest(state(ws, [], '2026-11-17')).state.kind).toBe('open')
  })

  it('runningSince_onlyForOlderRunningWorkout', () => {
    const ws = [workout('old', mon, sets('bench', 80, 8, 1), false)]
    expect(state(ws).runningSince).toBe(mon)
    expect(state(ws, [bench], mon).runningSince).toBeNull()
  })
  it('runningSince_usesNewestRunningWorkout', () => {
    const run = (id: string, date: string, startedAt: string): Workout => ({ ...workout(id, date, [], false), startedAt })
    // workoutsNow() delivers them sorted by start ascending: the OLD one comes first
    const older = run('a-old', mon, '2026-11-09T10:00:00.000Z')
    const newer = run('z-new', today, '2026-11-12T08:00:00.000Z')
    expect(state([older, newer]).runningSince).toBeNull() // /training resumes the newer one (today)
    expect(state([newer, older]).runningSince).toBeNull()
    const newerButOld = run('z-new', tue, '2026-11-10T08:00:00.000Z')
    expect(state([older, newerButOld]).runningSince).toBe(tue)
    // same start: the smaller id wins (same rule as the repository)
    const twin = run('b', mon, '2026-11-09T10:00:00.000Z')
    expect(state([twin, { ...older, date: wed }]).runningSince).toBe(wed)
  })

  it('runningSince_onlyWhenOlderThanToday', () => {
    const ws = [workout('r', today, sets('bench', 80, 8, 1), false)]
    expect(state(ws).runningSince).toBeNull()
    expect(state(ws).hasRunningWorkout).toBe(true)
  })

  it('changingExerciseGroup_movesCountsRetroactively', () => {
    const ws = [workout('w1', wed, sets('bench', 80, 8, 3))]
    const before = state(ws)
    expect(chest(before).daysThisWeek).toBe(1)
    const after = state(ws, [{ ...bench, group: 'BACK' }])
    expect(after.cards.find((c) => c.group === 'BACK')!.daysThisWeek).toBe(1)
    expect(chest(after).daysThisWeek).toBe(0)
  })
  it('quickEntry_affectsPauseAndRestDay', () => {
    const s = state([quick('q1', mon, 'CHEST'), quick('q2', tue, 'CHEST'), quick('q3', wed, 'LEGS')], [])
    expect(s.cards.find((c) => c.group === 'LEGS')!.state).toEqual({ kind: 'pause', resumeOn: '2026-11-13' })
    expect(s.rest.restDays).toBe(0)
  })
})
