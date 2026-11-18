import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RepoProvider } from '../../app/RepoContext'
import { FitnessDb } from '../../data/db'
import { FitnessRepository } from '../../data/repository'
import type { Exercise, LoggedSet, MuscleGroup, Tombstone, Workout } from '../../domain/model'
import WorkoutListScreen from './WorkoutListScreen'

const T0 = '2026-11-05T10:00:00.000Z'
const ex = (id: string, name: string, group: MuscleGroup): Exercise => ({ id, name, group, kind: 'WEIGHT_REPS', archived: false, updatedAt: T0 })
const exercises = [ex('bench', 'Bankdrücken', 'CHEST'), ex('squat', 'Kniebeuge', 'LEGS'), ex('row', 'Rudern', 'BACK'), ex('abs', 'Crunch', 'ABS')]
const set = (id: string, exerciseId: string, done = true): LoggedSet => ({ id, exerciseId, weightKg: 50, reps: 5, done })
const finished = (id: string, date: string, sets: LoggedSet[], startedAt = T0): Workout => ({
  id, date, startedAt, finishedAt: '2026-11-11T12:00:00.000Z', exerciseOrder: [...new Set(sets.map(s => s.exerciseId))], sets, quick: null, updatedAt: T0,
})
const quick = (id: string, date: string, groups: MuscleGroup[], note: string | null): Workout => ({
  id, date, startedAt: T0, finishedAt: T0, exerciseOrder: [], sets: [], quick: { groups, note }, updatedAt: T0,
})
const runningWk: Workout = { id: 'run', date: '2026-11-12', startedAt: T0, finishedAt: null, exerciseOrder: ['bench'], sets: [set('r1', 'bench')], quick: null, updatedAt: T0 }

function Loc() { return <output data-testid="loc">{useLocation().pathname}</output> }

async function show(workouts: Workout[] = []) {
  const repo = new FitnessRepository(new FitnessDb('list-' + Math.random()))
  await repo.saveExercises(exercises)
  for (const w of workouts) await repo.saveWorkout(w)
  render(
    <RepoProvider repository={repo}>
      <MemoryRouter initialEntries={['/', '/trainings']} initialIndex={1}>
        <Routes>
          <Route path="/trainings" element={<WorkoutListScreen />} />
          <Route path="/" element={<p>HOME</p>} />
          <Route path="*" element={<p>OTHER</p>} />
        </Routes>
        <Loc />
      </MemoryRouter>
    </RepoProvider>,
  )
  return repo
}
const tombstones = (repo: FitnessRepository) => new Promise<Tombstone[]>((res, rej) => { const off = repo.observeTombstones(t => { off(); res(t) }, rej) })
afterEach(() => { vi.restoreAllMocks() })

describe('WorkoutListScreen', () => {
  it('list_isSortedNewestFirst_andExcludesRunning', async () => {
    await show([
      finished('a', '2026-11-01', [set('1', 'bench')]),
      finished('b', '2026-11-10', [set('2', 'bench')], '2026-11-10T08:00:00.000Z'),
      finished('c', '2026-11-10', [set('3', 'bench')], '2026-11-10T18:00:00.000Z'),
      quick('q', '2026-11-05', ['LEGS'], null),
      runningWk,
    ])
    await screen.findByTestId('workout_row_a')
    expect(screen.getAllByTestId(/^workout_row_/).map(r => r.dataset.testid)).toEqual(
      ['workout_row_c', 'workout_row_b', 'workout_row_q', 'workout_row_a'])
    expect(screen.queryByTestId('workout_row_run')).toBeNull()
    expect(screen.getByTestId('row_date_b')).toHaveTextContent('Di 10.11.2026')
  })

  it('list_rowShowsGroupsAndSetCount', async () => {
    await show([
      finished('w', '2026-11-11', [set('1', 'row'), set('2', 'bench'), set('3', 'bench'), set('4', 'squat', false), set('5', 'ghost')]),
      finished('one', '2026-11-09', [set('6', 'abs')]),
    ])
    await screen.findByTestId('workout_row_w')
    expect(screen.getByTestId('row_date_w')).toHaveTextContent('Mi 11.11.2026')
    expect(screen.getByTestId('row_groups_w')).toHaveTextContent(/^Brust · Rücken$/) // MUSCLE_GROUPS order, no undone / unknown
    expect(screen.getByTestId('row_sets_w')).toHaveTextContent('4 Sätze')
    expect(screen.getByTestId('row_sets_one')).toHaveTextContent(/^1 Satz$/)
    expect(screen.getByTestId('row_groups_one')).toHaveTextContent('Bauch')
  })

  it('list_quickEntryRowShowsNoteAndGroups', async () => {
    await show([
      quick('n', '2026-11-11', ['ABS', 'LEGS'], 'YouTube Beinprogramm'),
      quick('e', '2026-11-10', ['CHEST'], null),
      quick('b', '2026-11-09', ['CHEST'], '   '),
    ])
    await screen.findByTestId('workout_row_n')
    expect(screen.getByTestId('row_note_n')).toHaveTextContent('YouTube Beinprogramm')
    expect(screen.getByTestId('row_groups_n')).toHaveTextContent(/^Beine · Bauch$/)
    expect(screen.queryByTestId('row_sets_n')).toBeNull()
    expect(screen.getByTestId('row_note_e')).toHaveTextContent('Training erledigt')
    expect(screen.getByTestId('row_note_b')).toHaveTextContent('Training erledigt')
  })

  it('list_tapNormalOpensDetail_tapQuickOpensEdit', async () => {
    const user = userEvent.setup()
    await show([finished('w', '2026-11-11', [set('1', 'bench')]), quick('q', '2026-11-10', ['LEGS'], null)])
    await user.click(await screen.findByTestId('workout_row_w'))
    await waitFor(() => expect(screen.getByTestId('loc')).toHaveTextContent('/trainings/w'))
  })

  it('list_tapQuickOpensEdit', async () => {
    const user = userEvent.setup()
    await show([finished('w', '2026-11-11', [set('1', 'bench')]), quick('q', '2026-11-10', ['LEGS'], null)])
    await user.click(await screen.findByTestId('workout_row_q'))
    await waitFor(() => expect(screen.getByTestId('loc')).toHaveTextContent('/schnell/q'))
  })

  it('list_deleteWithConfirmation_removesWorkout_andWritesTombstone', async () => {
    const user = userEvent.setup()
    const repo = await show([finished('w', '2026-11-11', [set('1', 'bench')]), quick('q', '2026-11-10', ['LEGS'], null)])
    await user.click(await screen.findByTestId('btn_delete_w'))
    const dialog = screen.getByRole('dialog', { name: 'Training löschen?' })
    expect(await repo.workoutsNow()).toHaveLength(2) // nothing yet
    await user.click(within(dialog).getByTestId('btn_confirm_delete'))
    await waitFor(() => expect(screen.queryByTestId('workout_row_w')).toBeNull())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect((await repo.workoutsNow()).map(w => w.id)).toEqual(['q'])
    expect((await tombstones(repo)).map(t => `${t.kind}:${t.id}`)).toEqual(['workout:w'])

    await user.click(screen.getByTestId('btn_delete_q')) // quick entries too
    await user.click(screen.getByTestId('btn_confirm_delete'))
    await screen.findByTestId('workouts_empty')
    expect((await tombstones(repo)).map(t => t.id).sort()).toEqual(['q', 'w'])
  })

  it('list_cancelDeleteKeepsWorkout', async () => {
    const user = userEvent.setup()
    const repo = await show([finished('w', '2026-11-11', [set('1', 'bench')])])
    await user.click(await screen.findByTestId('btn_delete_w'))
    await user.click(screen.getByRole('button', { name: 'Abbrechen' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByTestId('workout_row_w')).toBeInTheDocument()
    expect(await repo.workoutsNow()).toHaveLength(1)
    expect(await tombstones(repo)).toHaveLength(0)
  })

  it('list_emptyState', async () => {
    await show([runningWk])
    expect(await screen.findByTestId('workouts_empty')).toHaveTextContent('Noch keine Trainings')
  })

  it('list_deleteButtonName_includesDate', async () => {
    await show([finished('w', '2026-11-11', [set('1', 'bench')])])
    const btn = await screen.findByRole('button', { name: 'Training vom Mi 11.11.2026 löschen' })
    expect(btn).toBe(screen.getByTestId('btn_delete_w'))
  })

  it('list_rowsAreAtLeast48px', () => {
    const css = readFileSync(resolve(__dirname, 'history.css'), 'utf8')
    const px = (sel: string, prop: string) => {
      const m = new RegExp(`${sel.replace('.', '\\.')}\\s*\\{([^}]*)\\}`).exec(css)
      const v = m && new RegExp(`${prop}:\\s*(\\d+)px`).exec(m[1])
      return v ? Number(v[1]) : 0
    }
    expect(px('.history-row-main', 'min-height')).toBeGreaterThanOrEqual(48)
    expect(px('.history-delete', 'min-height')).toBeGreaterThanOrEqual(48)
    expect(px('.history-delete', 'min-width')).toBeGreaterThanOrEqual(48)
    expect(px('.history-back', 'min-height')).toBeGreaterThanOrEqual(48)
    expect(px('.history-back-inline', 'min-height')).toBeGreaterThanOrEqual(48)
  })

  it('list_backButton_navigatesBack', async () => {
    const user = userEvent.setup()
    await show()
    await user.click(await screen.findByTestId('btn_back'))
    expect(await screen.findByText('HOME')).toBeInTheDocument()
  })
})
