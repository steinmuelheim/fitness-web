import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RepoProvider } from '../../app/RepoContext'
import { FitnessDb } from '../../data/db'
import { FitnessRepository } from '../../data/repository'
import type { Exercise, LoggedSet, MuscleGroup, Workout } from '../../domain/model'
import { computeHomeState } from '../home/homeState'
import { AddExerciseDialog } from '../workout/parts'
import ExerciseManagerScreen from './ExerciseManagerScreen'

const T0 = '2026-11-05T10:00:00.000Z'
const ex = (id: string, name: string, group: MuscleGroup, kind: Exercise['kind'] = 'WEIGHT_REPS', archived = false): Exercise =>
  ({ id, name, group, kind, archived, updatedAt: T0 })
const bench = ex('bench', 'Bankdrücken', 'CHEST')
const dips = ex('dips', 'Dips', 'TRICEPS', 'REPS_ONLY')
const sets = (exerciseId: string, n = 3): LoggedSet[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${exerciseId}-${i}`, exerciseId, weightKg: 50, reps: 8, done: true }))
const workout = (id: string, exerciseId: string, finished: boolean, date = '2026-11-12'): Workout => ({
  id, date, startedAt: T0, finishedAt: finished ? T0 : null, exerciseOrder: [exerciseId], sets: sets(exerciseId), quick: null, updatedAt: T0,
})

function Loc() { return <output data-testid="loc">{useLocation().pathname}</output> }
const newRepo = async (exercises: Exercise[] = [], workouts: Workout[] = []) => {
  const repo = new FitnessRepository(new FitnessDb('mgr-' + Math.random()))
  await repo.saveExercises(exercises)
  for (const w of workouts) await repo.saveWorkout(w)
  return repo
}
async function show(repo: FitnessRepository, ids: string[] = ['n1', 'n2', 'n3']) {
  let n = 0
  const r = render(
    <RepoProvider repository={repo}>
      <MemoryRouter initialEntries={['/', '/uebungen']} initialIndex={1}>
        <Routes>
          <Route path="/uebungen" element={<ExerciseManagerScreen newId={() => ids[n++]} />} />
          <Route path="/" element={<p>HOME</p>} />
        </Routes>
        <Loc />
      </MemoryRouter>
    </RepoProvider>,
  )
  await screen.findByTestId('btn_new_exercise')
  await waitFor(() => expect(screen.queryByText('Lädt …')).toBeNull())
  return r
}
const stored = async (repo: FitnessRepository, id: string) => (await repo.exercisesNow()).find(e => e.id === id)!
const twoHandles = async (exercises: Exercise[] = [], workouts: Workout[] = []) => {
  const name = 'mgr2-' + Math.random()
  const a = new FitnessRepository(new FitnessDb(name)), b = new FitnessRepository(new FitnessDb(name))
  await a.saveExercises(exercises)
  for (const w of workouts) await a.saveWorkout(w)
  return [a, b] as const
}
const names = async (repo: FitnessRepository) => (await repo.exercisesNow()).map(e => e.name)
afterEach(() => { vi.restoreAllMocks() })

describe('ExerciseManagerScreen', () => {
  it('exercise_createRenameArchive_archivedHiddenFromPicker_dataKept', async () => {
    const user = userEvent.setup()
    const repo = await newRepo([bench, dips], [workout('old', 'bench', true)])
    await show(repo)

    await user.click(screen.getByTestId('btn_new_exercise'))
    expect(screen.getByTestId('btn_exercise_save')).toBeDisabled()
    await user.type(screen.getByTestId('exercise_name_field'), '  Seitheben  ')
    await user.selectOptions(screen.getByTestId('exercise_group'), 'SHOULDER')
    await user.click(screen.getByTestId('btn_exercise_save'))
    await screen.findByTestId('exercise_n1')
    expect(await stored(repo, 'n1')).toMatchObject({ name: 'Seitheben', group: 'SHOULDER', kind: 'WEIGHT_REPS', archived: false })
    expect(screen.queryByTestId('exercise_name_field')).toBeNull()

    await user.click(screen.getByTestId('exercise_n1'))
    const field = screen.getByTestId('exercise_name_field')
    await user.clear(field)
    await user.type(field, 'Seitheben (KH)')
    await user.click(screen.getByTestId('btn_exercise_save'))
    await waitFor(() => expect(screen.getByTestId('exercise_n1')).toHaveTextContent('Seitheben (KH)'))
    expect((await stored(repo, 'n1')).name).toBe('Seitheben (KH)')

    await user.click(screen.getByTestId('btn_archive_bench'))
    await user.click(screen.getByTestId('btn_archive_confirm'))
    await waitFor(() => expect(screen.queryByTestId('exercise_bench')).toBeNull())
    expect((await stored(repo, 'bench')).archived).toBe(true)
    expect(screen.queryByTestId('btn_restore_bench')).toBeNull() // collapsed
    await user.click(screen.getByTestId('archived_toggle'))
    expect(screen.getByTestId('btn_restore_bench')).toBeInTheDocument()

    // data kept
    const w = (await repo.workoutsNow()).find(x => x.id === 'old')!
    expect(w.sets).toHaveLength(3)

    // the picker hides the archived exercise, shows active ones
    render(<AddExerciseDialog exercises={await repo.exercisesNow()} inWorkout={[]} onPick={() => {}} onCreate={async () => true} onClose={() => {}} />)
    expect(screen.getByTestId('pick_dips')).toBeInTheDocument()
    expect(screen.getByTestId('pick_n1')).toBeInTheDocument()
    expect(screen.queryByTestId('pick_bench')).toBeNull()
  })

  it('exercise_restore_putsItBackInPicker', async () => {
    const user = userEvent.setup()
    const repo = await newRepo([ex('bench', 'Bankdrücken', 'CHEST', 'WEIGHT_REPS', true), dips])
    await show(repo)
    await user.click(screen.getByTestId('archived_toggle'))
    await user.click(screen.getByTestId('btn_restore_bench'))
    await screen.findByTestId('exercise_bench')
    expect((await stored(repo, 'bench')).archived).toBe(false)
    expect(screen.queryByTestId('btn_restore_bench')).toBeNull()
    render(<AddExerciseDialog exercises={await repo.exercisesNow()} inWorkout={[]} onPick={() => {}} onCreate={async () => true} onClose={() => {}} />)
    expect(screen.getByTestId('pick_bench')).toBeInTheDocument()
  })

  it('exercise_kindLockedWhenSetsExist', async () => {
    const user = userEvent.setup()
    // finished workout for bench, RUNNING workout for dips
    const repo = await newRepo([bench, dips, ex('free', 'Frei', 'ABS')], [workout('w1', 'bench', true), workout('w2', 'dips', false, '2026-11-13')])
    await show(repo)
    for (const [id, kindTestId] of [['bench', 'exercise_kind_reps'], ['dips', 'exercise_kind_weight']] as const) {
      await user.click(screen.getByTestId(`exercise_${id}`))
      expect(screen.getByTestId('exercise_kind_weight')).toBeDisabled()
      expect(screen.getByTestId('exercise_kind_reps')).toBeDisabled()
      expect(screen.getByTestId('kind_locked_reason')).toHaveTextContent('Art nicht änderbar: es gibt bereits Sätze')
      await user.click(screen.getByTestId(kindTestId)) // no effect
      await user.click(screen.getByTestId('btn_exercise_save'))
      await waitFor(() => expect(screen.queryByTestId('exercise_name_field')).toBeNull())
    }
    expect((await stored(repo, 'bench')).kind).toBe('WEIGHT_REPS')
    expect((await stored(repo, 'dips')).kind).toBe('REPS_ONLY')
    await user.click(screen.getByTestId('exercise_free'))
    expect(screen.queryByTestId('kind_locked_reason')).toBeNull()

    // the controller enforces the lock itself (a stale form cannot change the kind)
    const { ExerciseController } = await import('./useExerciseManager')
    const c = new ExerciseController(repo, () => 'x')
    expect(await c.update('bench', { name: 'Bank', group: 'CHEST', kind: 'REPS_ONLY' })).toEqual({ ok: false, error: 'kind_locked' })
    expect(await stored(repo, 'bench')).toMatchObject({ name: 'Bankdrücken', kind: 'WEIGHT_REPS' }) // whole save refused
    expect(await c.update('free', { name: 'Frei', group: 'ABS', kind: 'REPS_ONLY' })).toEqual({ ok: true })
    expect((await stored(repo, 'free')).kind).toBe('REPS_ONLY')
  })

  it('exercise_kindEditableWhenNoSets', async () => {
    const user = userEvent.setup()
    const repo = await newRepo([bench])
    await show(repo)
    await user.click(screen.getByTestId('exercise_bench'))
    expect(screen.getByTestId('exercise_kind_reps')).toBeEnabled()
    expect(screen.queryByTestId('kind_locked_reason')).toBeNull()
    await user.click(screen.getByTestId('exercise_kind_reps'))
    await user.click(screen.getByTestId('btn_exercise_save'))
    await waitFor(async () => expect((await stored(repo, 'bench')).kind).toBe('REPS_ONLY'))
  })

  it('exercise_groupChange_movesHomeCardsRetroactively', async () => {
    const user = userEvent.setup()
    const repo = await newRepo([bench], [workout('w1', 'bench', true, '2026-11-12')])
    const home = async () => computeHomeState('2026-11-12', await repo.workoutsNow(), await repo.exercisesNow(), await repo.settingsNow())
    const card = (s: Awaited<ReturnType<typeof home>>, g: MuscleGroup) => s.cards.find(c => c.group === g)!
    expect(card(await home(), 'CHEST').daysThisWeek).toBe(1)
    expect(card(await home(), 'SHOULDER').daysThisWeek).toBe(0)
    await show(repo)
    await user.click(screen.getByTestId('exercise_bench'))
    expect(screen.getByText('Wirkt rückwirkend auf alle bisherigen Trainings')).toBeInTheDocument()
    await user.selectOptions(screen.getByTestId('exercise_group'), 'SHOULDER')
    await user.click(screen.getByTestId('btn_exercise_save'))
    await waitFor(async () => expect((await stored(repo, 'bench')).group).toBe('SHOULDER'))
    const after = await home()
    expect(card(after, 'CHEST').daysThisWeek).toBe(0)
    expect(card(after, 'SHOULDER').daysThisWeek).toBe(1)
  })

  it('exercise_blankName_rejected', async () => {
    const user = userEvent.setup()
    const repo = await newRepo([bench])
    await show(repo)
    await user.click(screen.getByTestId('btn_new_exercise'))
    await user.type(screen.getByTestId('exercise_name_field'), '   ')
    expect(screen.getByTestId('btn_exercise_save')).toBeDisabled()
    expect(screen.getByTestId('name_error')).toHaveTextContent('Name darf nicht leer sein')
    fireEvent.submit(screen.getByTestId('exercise_name_field').closest('form')!) // bypass the disabled button
    await new Promise(r => setTimeout(r, 30))
    expect(await names(repo)).toEqual(['Bankdrücken'])

    const { ExerciseController } = await import('./useExerciseManager')
    const c = new ExerciseController(repo, () => 'x')
    expect(await c.create('  ', 'ABS', 'REPS_ONLY')).toEqual({ ok: false, error: 'blank' })
    expect(await c.update('bench', { name: ' ', group: 'CHEST', kind: 'WEIGHT_REPS' })).toEqual({ ok: false, error: 'blank' })
    expect(await names(repo)).toEqual(['Bankdrücken'])
  })

  it('exercise_duplicateNameCaseInsensitive_rejected_amongNonArchived', async () => {
    const user = userEvent.setup()
    const repo = await newRepo([bench, ex('old', 'Kniebeuge', 'LEGS', 'WEIGHT_REPS', true)])
    await show(repo)
    await user.click(screen.getByTestId('btn_new_exercise'))
    await user.type(screen.getByTestId('exercise_name_field'), ' BANKDRÜCKEN ')
    expect(screen.getByTestId('name_error')).toHaveTextContent('Name existiert bereits')
    expect(screen.getByTestId('btn_exercise_save')).toBeDisabled()

    const { ExerciseController } = await import('./useExerciseManager')
    const c = new ExerciseController(repo, () => 'x')
    expect(await c.create('bankdrücken', 'CHEST', 'WEIGHT_REPS')).toEqual({ ok: false, error: 'duplicate' })
    expect(await c.update('old', { name: 'bankdrücken', group: 'LEGS', kind: 'WEIGHT_REPS' })).toEqual({ ok: false, error: 'duplicate' })
    // renaming to its own name (other case) is fine; an archived duplicate is allowed
    expect(await c.update('bench', { name: 'BANKDRÜCKEN', group: 'CHEST', kind: 'WEIGHT_REPS' })).toEqual({ ok: true })
    expect(await c.create('kniebeuge', 'LEGS', 'WEIGHT_REPS')).toEqual({ ok: true })
    // restoring would create a duplicate among the non-archived
    expect(await c.restore('old')).toEqual({ ok: false, error: 'duplicate' })
    expect((await stored(repo, 'old')).archived).toBe(true)

  })

  it('exercise_trimsName', async () => {
    const user = userEvent.setup()
    const repo = await newRepo([bench])
    await show(repo)
    await user.click(screen.getByTestId('exercise_bench'))
    const field = screen.getByTestId('exercise_name_field')
    await user.clear(field)
    await user.type(field, '   Schrägbank  ')
    await user.click(screen.getByTestId('btn_exercise_save'))
    await waitFor(async () => expect((await stored(repo, 'bench')).name).toBe('Schrägbank'))
  })

  it('exercise_doubleTapSave_createsOne', async () => {
    const user = userEvent.setup()
    const repo = await newRepo()
    await show(repo)
    await user.click(screen.getByTestId('btn_new_exercise'))
    await user.type(screen.getByTestId('exercise_name_field'), 'Dips')
    await user.dblClick(screen.getByTestId('btn_exercise_save'))
    await screen.findByTestId('exercise_n1')
    await new Promise(r => setTimeout(r, 30))
    expect(await names(repo)).toEqual(['Dips'])

    const { ExerciseController } = await import('./useExerciseManager')
    const c = new ExerciseController(repo, (() => { let i = 0; return () => 'd' + i++ })())
    const [a, b] = await Promise.all([c.create('Rudern', 'BACK', 'WEIGHT_REPS'), c.create('Rudern', 'BACK', 'WEIGHT_REPS')])
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1)
    expect((await names(repo)).filter(n => n === 'Rudern')).toHaveLength(1)
  })

  it('exercise_archiveConfirm_cancelKeeps', async () => {
    const user = userEvent.setup()
    const repo = await newRepo([bench])
    await show(repo)
    await user.click(screen.getByTestId('btn_archive_bench'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.click(screen.getByTestId('btn_archive_cancel'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect((await stored(repo, 'bench')).archived).toBe(false)
    expect(screen.getByTestId('exercise_bench')).toBeInTheDocument()
  })

  it('archivedSection_collapsedByDefault_andExpands', async () => {
    const user = userEvent.setup()
    const repo = await newRepo([bench, ex('old', 'Alt', 'LEGS', 'WEIGHT_REPS', true)])
    await show(repo)
    const toggle = screen.getByTestId('archived_toggle')
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveTextContent('Archiviert (1)')
    expect(screen.queryByTestId('btn_restore_old')).toBeNull()
    expect(screen.queryByText('Alt')).toBeNull()
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTestId('archived_old')).toHaveTextContent('Alt')
    expect(screen.getByTestId('btn_restore_old')).toHaveTextContent('Wiederherstellen')
    await user.click(toggle)
    expect(screen.queryByTestId('btn_restore_old')).toBeNull()
  })

  it('exerciseRows_groupedAndSortedByName', async () => {
    const repo = await newRepo([
      ex('c', 'Crunch', 'ABS'), ex('b2', 'Zug', 'BACK'), ex('b1', 'Rudern', 'BACK'), ex('b3', 'Aufzug', 'BACK'),
      ex('ch', 'Fliegende', 'CHEST'),
    ])
    await show(repo)
    expect(screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)).toEqual(['Brust', 'Rücken', 'Bauch'])
    const back = screen.getByRole('region', { name: 'Rücken' })
    expect(within(back).getAllByTestId(/^exercise_/).map(r => r.dataset.testid)).toEqual(['exercise_b3', 'exercise_b1', 'exercise_b2'])
  })

  it('manager_backButton_navigates', async () => {
    const user = userEvent.setup()
    await show(await newRepo())
    await user.click(screen.getByRole('button', { name: '‹ Zurück' }))
    expect(await screen.findByText('HOME')).toBeInTheDocument()
  })

  it('manager_labelsAndTargets', async () => {
    const user = userEvent.setup()
    const repo = await newRepo([bench, ex('old', 'Alt', 'LEGS', 'WEIGHT_REPS', true)])
    await show(repo)
    expect(screen.getByTestId('btn_archive_bench')).toHaveAccessibleName('Bankdrücken archivieren')
    await user.click(screen.getByTestId('archived_toggle'))
    expect(screen.getByTestId('btn_restore_old')).toHaveAccessibleName('Alt wiederherstellen')
    await user.click(screen.getByTestId('btn_new_exercise'))
    expect(screen.getByLabelText('Name')).toBe(screen.getByTestId('exercise_name_field'))
    expect(screen.getByLabelText('Gruppe')).toBe(screen.getByTestId('exercise_group'))
    expect(screen.getByRole('radio', { name: 'Gewicht + Wdh.' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Nur Wdh.' })).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Neue Übung' })).toBeInTheDocument()

    const css = readFileSync(resolve(__dirname, 'settings.css'), 'utf8')
    for (const sel of ['exercises-back', 'exercises-new', 'exercise-edit', 'exercise-action', 'archived-toggle']) {
      const rule = new RegExp(`\\.${sel}\\s*\\{([^}]*)\\}`).exec(css)
      expect(rule, sel).not.toBeNull()
      expect(Number(/min-height:\s*(\d+)px/.exec(rule![1])?.[1]), sel).toBeGreaterThanOrEqual(48)
    }
  })

  it('exercise_update_isAtomicWithKindLockCheck', async () => {
    const { ExerciseController } = await import('./useExerciseManager')
    const [a, b] = await twoHandles([bench])
    const c = new ExerciseController(a, () => 'x')
    await b.saveWorkout(workout('late', 'bench', false)) // a set appears after the form was opened
    expect(await c.update('bench', { kind: 'REPS_ONLY' })).toEqual({ ok: false, error: 'kind_locked' })
    expect((await stored(a, 'bench')).kind).toBe('WEIGHT_REPS')
    // two handles updating different fields at the same time: neither update is lost
    await Promise.all([a.updateExercise('bench', e => ({ ...e, name: 'Neu' })), b.updateExercise('bench', e => ({ ...e, group: 'ABS' }))])
    expect(await stored(a, 'bench')).toMatchObject({ name: 'Neu', group: 'ABS' })
    // concurrent: set insert and kind change race; either the kind change wins before any set exists, or it is refused
    const [c2] = [new ExerciseController(a, () => 'y')]
    const [r] = await Promise.all([c2.update('bench', { kind: 'WEIGHT_REPS' }), b.saveWorkout(workout('late2', 'bench', true))])
    expect(r.ok).toBe(true)
  })

  it('exercise_duplicateName_checkedInsideTransaction', async () => {
    const { ExerciseController } = await import('./useExerciseManager')
    const [a, b] = await twoHandles()
    let i = 0
    const ca = new ExerciseController(a, () => 'a' + i++), cb = new ExerciseController(b, () => 'b' + i++)
    const res = await Promise.all([ca.create('Dips', 'TRICEPS', 'REPS_ONLY'), cb.create('dips', 'TRICEPS', 'REPS_ONLY')])
    expect(res.filter(r => r.ok)).toHaveLength(1)
    expect(res.filter(r => !r.ok)).toEqual([{ ok: false, error: 'duplicate' }])
    expect(await a.exercisesNow()).toHaveLength(1)
  })

  it('exercise_update_notFound', async () => {
    const { ExerciseController } = await import('./useExerciseManager')
    const repo = await newRepo()
    expect(await repo.updateExercise('nope', e => e)).toEqual({ ok: false, error: 'not_found' })
    expect(await new ExerciseController(repo, () => 'x').update('nope', { name: 'A' })).toEqual({ ok: false, error: 'missing' })
    expect(await repo.exercisesNow()).toEqual([])
  })

  it('exercise_update_doesNotOverwriteConcurrentRename_ofOtherField', async () => {
    const user = userEvent.setup()
    const repo = await newRepo([bench])
    const other = new FitnessRepository(new FitnessDb((repo as unknown as { db: { name: string } }).db.name))
    await show(repo)
    await user.click(screen.getByTestId('exercise_bench'))
    await other.updateExercise('bench', e => ({ ...e, name: 'Flachbank' })) // renamed elsewhere while the form is open
    await user.selectOptions(screen.getByTestId('exercise_group'), 'SHOULDER')
    await user.click(screen.getByTestId('btn_exercise_save'))
    await waitFor(async () => expect((await stored(repo, 'bench')).group).toBe('SHOULDER'))
    expect((await stored(repo, 'bench')).name).toBe('Flachbank')
  })

  it('exercise_kindLockedAtSave_showsNotice_andKeepsOtherChanges', async () => {
    const user = userEvent.setup()
    const repo = await newRepo([bench])
    const other = new FitnessRepository(new FitnessDb((repo as unknown as { db: { name: string } }).db.name))
    await show(repo)
    await user.click(screen.getByTestId('exercise_bench'))
    await user.click(screen.getByTestId('exercise_kind_reps'))
    const field = screen.getByTestId('exercise_name_field')
    await user.clear(field); await user.type(field, 'Flachbank')
    await other.saveWorkout(workout('late', 'bench', false))
    await user.click(screen.getByTestId('btn_exercise_save'))
    // The notice alone is not a signal that the save was refused: the live query may lock the form (and show the same
    // text) as soon as the other handle's set arrives. The kind reset is applied only together with the refusal.
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Gewicht + Wdh.' })).toBeChecked())
    expect(screen.getByTestId('kind_locked_reason')).toHaveTextContent('Art nicht änderbar: es gibt bereits Sätze')
    expect(screen.getByTestId('exercise_name_field')).toBeInTheDocument() // form stays open
    expect(await stored(repo, 'bench')).toMatchObject({ name: 'Bankdrücken', kind: 'WEIGHT_REPS' }) // whole save refused
    await user.click(screen.getByTestId('btn_exercise_save')) // resubmit keeps the rename
    await waitFor(async () => expect(await stored(repo, 'bench')).toMatchObject({ name: 'Flachbank', kind: 'WEIGHT_REPS' }))
  })

  it('name_nfcAndWhitespaceCollapsed_forDuplicateCheck', async () => {
    const { ExerciseController } = await import('./useExerciseManager')
    const repo = await newRepo([ex('b', 'Bank drücken', 'CHEST')])
    const c = new ExerciseController(repo, () => 'n1')
    expect(await c.create('Bank   dru\u0308cken', 'CHEST', 'WEIGHT_REPS')).toEqual({ ok: false, error: 'duplicate' })
    expect(await c.create('BANK  DRÜCKEN', 'CHEST', 'WEIGHT_REPS')).toEqual({ ok: false, error: 'duplicate' })
    expect(await c.create('  Schräg \t bank\u0308 ', 'CHEST', 'WEIGHT_REPS')).toEqual({ ok: true })
    expect((await stored(repo, 'n1')).name).toBe('Schräg bank\u0308') // single spaces, NFC (k + U+0308 has no composed form)
  })
})
