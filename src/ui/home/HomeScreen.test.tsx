import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FitnessDb } from '../../data/db'
import { FitnessRepository } from '../../data/repository'
import { RepoProvider } from '../../app/RepoContext'
import type { Exercise, LoggedSet, MuscleGroup, Settings, Workout } from '../../domain/model'
import HomeScreen from './HomeScreen'

const T0 = '2026-11-11T10:00:00.000Z'
const NOW = () => new Date(2026, 10, 12, 12, 0) // Thursday 2026-11-12
const ex = (id: string, name: string, group: MuscleGroup, kind: Exercise['kind'] = 'WEIGHT_REPS'): Exercise =>
  ({ id, name, group, kind, archived: false, updatedAt: T0 })
const set = (e: string, w: number | null, reps: number, n = 1): LoggedSet[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${e}-${w}-${reps}-${i}`, exerciseId: e, weightKg: w, reps, done: true }))
const wk = (id: string, date: string, sets: LoggedSet[], finished = true): Workout => ({
  id, date, startedAt: T0, finishedAt: finished ? T0 : null, exerciseOrder: [...new Set(sets.map((s) => s.exerciseId))],
  sets: sets.map((s) => ({ ...s, id: id + s.id })), quick: null, updatedAt: T0,
})
const quick = (id: string, date: string, ...groups: MuscleGroup[]): Workout =>
  ({ id, date, startedAt: T0, finishedAt: T0, exerciseOrder: [], sets: [], quick: { groups, note: null }, updatedAt: T0 })

function Loc() { return <output data-testid="loc">{useLocation().pathname}</output> }

async function show(data: { exercises?: Exercise[]; workouts?: Workout[]; settings?: Settings } = {}) {
  const repo = new FitnessRepository(new FitnessDb('home-' + Math.random()))
  if (data.exercises) await repo.saveExercises(data.exercises)
  for (const w of data.workouts ?? []) await repo.saveWorkout(w)
  if (data.settings) await repo.saveSettings(data.settings)
  render(
    <RepoProvider repository={repo}>
      <MemoryRouter><HomeScreen nowFn={NOW} /><Loc /></MemoryRouter>
    </RepoProvider>,
  )
  await screen.findByTestId('btn_start')
  return repo
}
afterEach(() => { vi.restoreAllMocks() })
const headings = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)

describe('HomeScreen', () => {
  it('groupsCardsUnderThreeSections', async () => {
    await show()
    expect(headings()).toEqual(['Push', 'Pull', 'Beine & Core', 'Rekorde'])
    const push = screen.getByRole('region', { name: 'Push' })
    expect(within(push).getByTestId('card_CHEST')).toBeInTheDocument()
    expect(within(push).getByTestId('card_TRICEPS')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Pull' })).getByTestId('card_NECK')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Beine & Core' })).getByTestId('card_ABS')).toBeInTheDocument()
    expect(screen.getAllByTestId(/^card_/)).toHaveLength(9)
    expect(screen.getByText('Diese Woche')).toBeInTheDocument()
    expect(screen.getByText('Mo–So')).toBeInTheDocument()
  })

  it('doneCard_showsCheck', async () => {
    await show({ workouts: [quick('a', '2026-11-09', 'CHEST'), quick('b', '2026-11-10', 'CHEST')] })
    expect(within(screen.getByTestId('card_CHEST')).getByText('2/2 ✓')).toBeInTheDocument()
    expect(within(screen.getByTestId('card_CHEST')).getByText('●●')).toBeInTheDocument()
    expect(within(screen.getByTestId('card_LEGS')).getByText('0/2 offen')).toBeInTheDocument()
    expect(within(screen.getByTestId('card_LEGS')).getByText('○○')).toBeInTheDocument()
  })

  it('openCard_showsPartialDots', async () => {
    await show({ workouts: [quick('a', '2026-11-09', 'LEGS')] })
    // LEGS trained Monday, pause 1 day -> open again by Thursday
    expect(within(screen.getByTestId('card_LEGS')).getByText('1/2 offen')).toBeInTheDocument()
    expect(within(screen.getByTestId('card_LEGS')).getByText('●○')).toBeInTheDocument()
  })

  it('restLine_showsZeroOfOne', async () => {
    await show({ workouts: [quick('a', '2026-11-09', 'ABS'), quick('b', '2026-11-10', 'ABS'), quick('c', '2026-11-11', 'ABS')] })
    expect(screen.getByText('Ruhetag: 0/1')).toBeInTheDocument()
    expect(screen.queryByText('Ruhetag bald nötig')).toBeNull()
  })

  it('restLine_showsCheckWhenReached', async () => {
    await show()
    expect(screen.getByText('Ruhetag: 3/1 ✓')).toBeInTheDocument()
  })

  it('restLine_showsAtRiskHint', async () => {
    // Sunday, Mon-Sat all trained and Sunday still untrained: the last chance for the required rest day
    const all = ['09', '10', '11', '12', '13', '14'].map((d) => quick('q' + d, `2026-11-${d}`, 'ABS'))
    const repo = new FitnessRepository(new FitnessDb('home-' + Math.random()))
    for (const w of all) await repo.saveWorkout(w)
    render(
      <RepoProvider repository={repo}>
        <MemoryRouter><HomeScreen nowFn={() => new Date(2026, 10, 15, 9, 0)} /></MemoryRouter>
      </RepoProvider>,
    )
    expect(await screen.findByText('Ruhetag bald nötig')).toBeInTheDocument()
    expect(screen.getByText('Ruhetag: 0/1')).toBeInTheDocument()
  })

  it('recordRow_expandsAndShowsAllWeights', async () => {
    const user = userEvent.setup()
    await show({
      exercises: [ex('bench', 'Bankdrücken', 'CHEST')],
      workouts: [wk('w', '2026-11-11', [...set('bench', 80, 8), ...set('bench', 85, 5)])],
    })
    const row = await screen.findByTestId('record_bench')
    expect(within(row).getByText('Bankdrücken')).toBeInTheDocument()
    expect(within(row).getByText('11.11.')).toBeInTheDocument()
    expect(within(row).getByText('85 kg × 5')).toBeInTheDocument()
    expect(row).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('80 kg × 8')).toBeNull()
    await user.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('80 kg × 8')).toBeInTheDocument()
    expect(screen.getByTestId('history_bench')).toHaveTextContent('Verlauf')
    await user.click(screen.getByTestId('history_bench'))
    expect(screen.getByTestId('loc')).toHaveTextContent('/verlauf/bench')
    await user.click(row)
    expect(screen.queryByText('80 kg × 8')).toBeNull()
  })

  it('repsOnlyRecord_formattedAsWdh', async () => {
    await show({
      exercises: [ex('dips', 'Dips', 'TRICEPS', 'REPS_ONLY')],
      workouts: [wk('w', '2026-11-11', set('dips', null, 25))],
    })
    expect(within(await screen.findByTestId('record_dips')).getByText('25 Wdh.')).toBeInTheDocument()
  })

  it('decimalWeights_useComma', async () => {
    await show({ exercises: [ex('b', 'Bank', 'CHEST')], workouts: [wk('w', '2026-11-11', set('b', 82.5, 5))] })
    expect(within(await screen.findByTestId('record_b')).getByText('82,5 kg × 5')).toBeInTheDocument()
  })

  it('startButton_switchesToResume', async () => {
    await show()
    expect(screen.getByTestId('btn_start')).toHaveTextContent('+ Training starten')
    document.body.innerHTML = ''
    await show({ exercises: [ex('b', 'Bank', 'CHEST')], workouts: [wk('r', '2026-11-12', set('b', 50, 5), false)] })
    await waitFor(() => expect(screen.getByTestId('btn_start')).toHaveTextContent(/^Training fortsetzen$/))
  })

  it('startButton_showsDateWhenRunningWorkoutIsOld', async () => {
    await show({ exercises: [ex('b', 'Bank', 'CHEST')], workouts: [wk('r', '2026-11-09', set('b', 50, 5), false)] })
    await waitFor(() => expect(screen.getByTestId('btn_start')).toHaveTextContent('Training fortsetzen (vom Mo 09.11.)'))
  })

  it('buttons_navigateToRoutes', async () => {
    const user = userEvent.setup()
    const cases: [string, string][] = [
      ['btn_start', '/training'], ['btn_quick', '/schnell'], ['btn_workouts', '/trainings'], ['btn_settings', '/einstellungen'],
    ]
    for (const [id, path] of cases) {
      document.body.innerHTML = ''
      await show()
      expect(screen.getByTestId('loc')).toHaveTextContent(/^\/$/)
      await user.click(screen.getByTestId(id))
      expect(screen.getByTestId('loc')).toHaveTextContent(path)
    }
    expect(screen.getByRole('button', { name: 'Einstellungen' })).toBe(screen.getByTestId('btn_settings'))
    expect(screen.getByTestId('btn_quick')).toHaveTextContent('Training als erledigt eintragen')
    expect(screen.getByTestId('btn_workouts')).toHaveTextContent('Trainings')
  })

  it('pauseCard_text', async () => {
    await show({ workouts: [quick('a', '2026-11-12', 'LEGS')] })
    // trained today, pause 1 day -> resume Saturday
    expect(within(screen.getByTestId('card_LEGS')).getByText('Pause, ab Sa wieder')).toBeInTheDocument()
  })

  it('inProgressCard_text', async () => {
    await show({
      exercises: [ex('dips', 'Dips', 'TRICEPS', 'REPS_ONLY')],
      workouts: [wk('w', '2026-11-12', set('dips', null, 10, 2), false)],
    })
    expect(within(await screen.findByTestId('card_TRICEPS')).getByText('heute 2/3 Sätze')).toBeInTheDocument()
  })

  it('loadingState_showsNoStaleNumbers', async () => {
    const repo = new FitnessRepository(new FitnessDb('home-' + Math.random()))
    vi.spyOn(repo, 'observeWorkouts').mockImplementation(() => () => {})
    render(
      <RepoProvider repository={repo}><MemoryRouter><HomeScreen nowFn={NOW} /></MemoryRouter></RepoProvider>,
    )
    expect(await screen.findByText('Lädt …')).toBeInTheDocument()
    expect(screen.queryByText(/Ruhetag/)).toBeNull()
    expect(screen.queryAllByTestId(/^card_/)).toHaveLength(0)
  })

  it('recordsList_hasFixedHeightAndScrolls', async () => {
    await show()
    const list = screen.getByTestId('records_list')
    expect(list.style.overflowY).toBe('auto')
    expect(list.style.height).toBe('210px')
    expect(screen.getByText('Noch keine Rekorde')).toBeInTheDocument()
  })

  it('cardAccessibleNames_includeState', async () => {
    await show({ workouts: [quick('a', '2026-11-09', 'CHEST'), quick('b', '2026-11-10', 'CHEST')] })
    expect(screen.getByRole('group', { name: 'Brust, 2/2 ✓' })).toBe(screen.getByTestId('card_CHEST'))
    expect(screen.getByRole('group', { name: 'Beine, 0/2 offen' })).toBeInTheDocument()
  })
})
