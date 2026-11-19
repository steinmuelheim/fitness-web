import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RepoProvider } from '../../app/RepoContext'
import { FitnessDb } from '../../data/db'
import { FitnessRepository } from '../../data/repository'
import { defaultSettings, type Exercise, type LoggedSet, type MuscleGroup, type Tombstone, type Workout } from '../../domain/model'
import { computeHomeState } from '../home/homeState'
import { WorkoutController } from '../workout/workoutController'
import WorkoutDetailScreen from './WorkoutDetailScreen'

const T0 = '2026-11-05T10:00:00.000Z'
const FIN = '2026-11-05T11:00:00.000Z'
const NOW = () => new Date(2026, 10, 12, 12, 0)
const ex = (id: string, name: string, group: MuscleGroup, kind: Exercise['kind'] = 'WEIGHT_REPS'): Exercise =>
  ({ id, name, group, kind, archived: false, updatedAt: T0 })
const exercises = [ex('bench', 'Bankdrücken', 'CHEST'), ex('squat', 'Kniebeuge', 'LEGS'), ex('dips', 'Dips', 'TRICEPS', 'REPS_ONLY')]
const set = (id: string, exerciseId: string, weightKg: number | null, reps: number, done = true): LoggedSet =>
  ({ id, exerciseId, weightKg, reps, done })
const wk = (id: string, date: string, sets: LoggedSet[], over: Partial<Workout> = {}): Workout => ({
  id, date, startedAt: T0, finishedAt: FIN, exerciseOrder: [...new Set(sets.map(s => s.exerciseId))], sets, quick: null, updatedAt: T0, ...over,
})

const made: WorkoutController[] = []
function Loc() { return <output data-testid="loc">{useLocation().pathname}</output> }
function BrowserBack() { const nav = useNavigate(); return <button type="button" data-testid="nav_back" onClick={() => nav(-1)}>zurück</button> }

interface Data { strict?: boolean; workouts?: Workout[]; path?: string; repo?: FitnessRepository; exercises?: Exercise[] }
async function show(data: Data = {}) {
  const repo = data.repo ?? new FitnessRepository(new FitnessDb('detail-' + Math.random()))
  await repo.saveExercises(data.exercises ?? exercises)
  for (const w of data.workouts ?? []) await repo.saveWorkout(w)
  made.length = 0
  const tree = (
    <RepoProvider repository={repo}>
      <MemoryRouter initialEntries={['/trainings', data.path ?? '/trainings/w1']} initialIndex={1}>
        <Routes>
          <Route path="/trainings/:id" element={<WorkoutDetailScreen now={NOW} newId={(() => { let n = 0; return () => `n${n++}` })()}
            controllerFactory={(r, o) => { const c = new WorkoutController(r, o); made.push(c); return c }} />} />
          <Route path="/trainings" element={<p>LIST</p>} />
        </Routes>
        <Loc /><BrowserBack />
      </MemoryRouter>
    </RepoProvider>
  )
  render(data.strict ? <StrictMode>{tree}</StrictMode> : tree)
  return repo
}
const showReady = async (data: Data = {}) => {
  const repo = await show(data)
  await waitFor(() => expect(screen.getByTestId('btn_delete_workout')).toBeEnabled())
  return repo
}
const stored = async (repo: FitnessRepository, id = 'w1') => (await repo.workoutsNow()).find(w => w.id === id)
const tombstones = (repo: FitnessRepository) => new Promise<Tombstone[]>((res, rej) => { const off = repo.observeTombstones(t => { off(); res(t) }, rej) })
const input = (id: string) => screen.getByTestId(id) as HTMLInputElement
const idle = async () => { await made.at(-1)!.idle() }
const loc = () => screen.getByTestId('loc')
afterEach(() => { vi.restoreAllMocks() })

describe('WorkoutDetailScreen', () => {
  it('detail_headerShowsDate_noTimer', async () => {
    await showReady({ workouts: [wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5)])] })
    expect(screen.getByRole('heading', { level: 1, name: 'Training bearbeiten' })).toBeInTheDocument()
    expect(screen.getByTestId('detail_date')).toHaveTextContent('Do 05.11.2026')
    expect(screen.queryByTestId('elapsed')).toBeNull()
    expect(screen.queryByTestId('stale_banner')).toBeNull()
    expect(screen.queryByTestId('btn_finish')).toBeNull()
    expect(screen.getByTestId('btn_back')).toHaveTextContent('‹ Zurück')
  })

  it('detail_editSet_isPersistedImmediately', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5), set('s2', 'bench', 80, 5, false)])] })
    await user.clear(input('weight_s2'))
    await user.type(input('weight_s2'), '85')
    await waitFor(async () => expect((await stored(repo))!.sets.find(s => s.id === 's2')!.weightKg).toBe(85))
    await user.clear(input('reps_s1'))
    await user.type(input('reps_s1'), '7')
    await user.tab() // blur commits a done set
    await waitFor(async () => expect((await stored(repo))!.sets.find(s => s.id === 's1')!.reps).toBe(7))
    await user.click(screen.getByTestId('done_s2'))
    await waitFor(async () => expect((await stored(repo))!.sets.find(s => s.id === 's2')!.done).toBe(true))
    expect(loc()).toHaveTextContent('/trainings/w1') // still here
  })

  it('detail_doneSetEdit_commitsOnBackButton', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5)])] })
    await user.clear(input('reps_s1'))
    await user.type(input('reps_s1'), '9') // no blur
    expect(input('reps_s1')).toHaveFocus()
    const back = screen.getByTestId('btn_back')
    fireEvent.pointerDown(back) // iOS: tapping a button does not blur the field
    fireEvent.click(back)
    await waitFor(() => expect(loc()).toHaveTextContent(/^\/trainings$/))
    expect((await stored(repo))!.sets[0].reps).toBe(9)
  })

  it('detail_pointerDownOnControl_flushesDoneSetEdit', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5)])] })
    await user.clear(input('reps_s1'))
    await user.type(input('reps_s1'), '6')
    fireEvent.pointerDown(screen.getByTestId('btn_delete_workout')) // a control that has no flush of its own
    await waitFor(async () => expect((await stored(repo))!.sets[0].reps).toBe(6))
  })

  it('detail_doneSetEdit_commitsOnBrowserBack', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5)])] })
    await user.clear(input('reps_s1'))
    await user.type(input('reps_s1'), '8')
    fireEvent.click(screen.getByTestId('nav_back')) // no blur, route unmounts the screen
    await screen.findByText('LIST')
    await waitFor(async () => expect((await stored(repo))!.sets[0].reps).toBe(8))
  })

  it('detail_deleteRecordSet_homeRecordFallsBack', async () => {
    const user = userEvent.setup()
    const earlier = wk('w0', '2026-10-01', [set('e1', 'bench', 80, 5)])
    const repo = await showReady({ workouts: [earlier, wk('w1', '2026-11-05', [set('s1', 'bench', 100, 5), set('s2', 'squat', 100, 5)])] })
    const top = async () => computeHomeState('2026-11-12', await repo.workoutsNow(), await repo.exercisesNow(), defaultSettings())
      .records.find(r => r.exercise.id === 'bench')!.top
    expect(await top()).toMatchObject({ weightKg: 100 })
    await user.click(screen.getByTestId('btn_delete_set_s1'))
    await waitFor(async () => expect((await stored(repo))!.sets.map(s => s.id)).toEqual(['s2']))
    await user.click(screen.getByTestId('btn_back'))
    await waitFor(() => expect(loc()).toHaveTextContent(/^\/trainings$/))
    expect(await top()).toMatchObject({ weightKg: 80 })
  })

  it('detail_unknownExercise_showsPlaceholder_noCrash', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [wk('w1', '2026-11-05', [set('g1', 'ghost', 30, 10)])] })
    const card = screen.getByTestId('exercise_card_ghost')
    expect(within(card).getByText('Unbekannte Übung')).toBeInTheDocument()
    await user.click(within(card).getByTestId('btn_add_set_ghost'))
    await waitFor(async () => expect((await stored(repo))!.sets).toHaveLength(2))
    await user.clear(input('reps_g1'))
    await user.type(input('reps_g1'), '12')
    await user.tab()
    await waitFor(async () => expect((await stored(repo))!.sets[0].reps).toBe(12))
  })

  it('detail_missingWorkout_showsNotFound_writesNothing', async () => {
    const user = userEvent.setup()
    const repo = new FitnessRepository(new FitnessDb('detail-' + Math.random()))
    const write = vi.spyOn(repo, 'writeOwnWorkout')
    const del = vi.spyOn(repo, 'deleteWorkout')
    await show({ repo, path: '/trainings/nope' })
    expect(await screen.findByText('Training nicht gefunden')).toBeInTheDocument()
    expect(screen.queryByTestId('btn_add_exercise')).toBeNull()
    expect(screen.queryByTestId('btn_delete_workout')).toBeNull()
    await user.click(screen.getByTestId('btn_back'))
    await waitFor(() => expect(loc()).toHaveTextContent(/^\/trainings$/))
    await idle()
    expect(write).not.toHaveBeenCalled()
    expect(del).not.toHaveBeenCalled()
    expect(await repo.workoutsNow()).toEqual([])
    expect(await tombstones(repo)).toEqual([])
  })

  it('detail_runningWorkoutId_isNotFound', async () => {
    const running = wk('run', '2026-11-12', [set('r1', 'bench', 80, 5), set('r2', 'bench', 80, 5, false)], { finishedAt: null })
    const repo = await show({ workouts: [running], path: '/trainings/run' })
    const before = await stored(repo, 'run')
    expect(await screen.findByText('Training nicht gefunden')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('nav_back'))
    await screen.findByText('LIST')
    await idle()
    expect(await stored(repo, 'run')).toEqual(before)
  })

  it('detail_quickId_isNotFound', async () => {
    const q = wk('q1', '2026-11-05', [], { quick: { groups: ['LEGS'], note: null } })
    const repo = await show({ workouts: [q], path: '/trainings/q1' })
    const before = await stored(repo, 'q1')
    expect(await screen.findByText('Training nicht gefunden')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('nav_back'))
    await screen.findByText('LIST')
    await idle()
    expect(await stored(repo, 'q1')).toEqual(before)
    expect(await tombstones(repo)).toEqual([])
  })

  it('detail_leaving_dropsUndoneSetsAndEmptyExercises', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5), set('s2', 'bench', 80, 5, false), set('s3', 'squat', null, 0, false)])] })
    await user.click(screen.getByTestId('done_s2')); await user.click(screen.getByTestId('done_s2')) // touched (net zero)
    await user.click(screen.getByTestId('btn_back'))
    await waitFor(() => expect(loc()).toHaveTextContent(/^\/trainings$/))
    const w = (await stored(repo))!
    expect(w.sets.map(s => s.id)).toEqual(['s1'])
    expect(w.exerciseOrder).toEqual(['bench'])
  })

  it('detail_leavingWithNoDoneSets_deletesWorkout_withTombstone', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5, false)])] })
    await user.click(screen.getByTestId('done_s1')); await user.click(screen.getByTestId('done_s1')) // touched
    await user.click(screen.getByTestId('btn_back'))
    await waitFor(() => expect(loc()).toHaveTextContent(/^\/trainings$/))
    expect(await stored(repo)).toBeUndefined()
    expect((await tombstones(repo)).map(t => t.id)).toEqual(['w1'])
  })

  it('detail_leaveWithoutChanges_writesNothing_updatedAtUnchanged', async () => {
    const user = userEvent.setup()
    const original = wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5)])
    const repo = new FitnessRepository(new FitnessDb('detail-' + Math.random()))
    await repo.saveExercises(exercises)
    await repo.saveWorkout(original)
    const before = (await stored(repo))!
    const write = vi.spyOn(repo, 'writeOwnWorkout')
    await showReady({ repo })
    await user.click(screen.getByTestId('btn_back'))
    await waitFor(() => expect(loc()).toHaveTextContent(/^\/trainings$/))
    expect(write).not.toHaveBeenCalled()
    expect(await stored(repo)).toEqual(before)
  })

  it('detail_browserBack_runsCleanupOnce', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5), set('s2', 'bench', 80, 5, false)])] })
    const write = vi.spyOn(repo, 'writeOwnWorkout')
    await user.click(screen.getByTestId('done_s2')); await user.click(screen.getByTestId('done_s2')) // touched
    await idle(); write.mockClear() // count only the exit's writes
    fireEvent.click(screen.getByTestId('nav_back'))
    await screen.findByText('LIST')
    await idle()
    await waitFor(async () => expect((await stored(repo))!.sets.map(s => s.id)).toEqual(['s1']))
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('detail_backButtonThenUnmount_cleansUpOnce', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5), set('s2', 'bench', 80, 5, false)])] })
    const write = vi.spyOn(repo, 'writeOwnWorkout')
    await user.click(screen.getByTestId('done_s2')); await user.click(screen.getByTestId('done_s2')) // touched
    await idle(); write.mockClear() // count only the exit's writes
    await user.click(screen.getByTestId('btn_back'))
    await screen.findByText('LIST')
    await idle()
    expect(write).toHaveBeenCalledTimes(1)
  })

  const touchAndFailNextWrite = async (repo: FitnessRepository, user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByTestId('done_s2')); await user.click(screen.getByTestId('done_s2')) // touched
    await idle()
    return vi.spyOn(repo, 'writeOwnWorkout').mockRejectedValueOnce(new Error('disk full'))
  }
  const untidyData = () => ({ workouts: [wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5), set('s2', 'bench', 80, 5, false)])] })

  it('detail_backAfterFailedSave_staysAndShowsBanner', async () => {
    const user = userEvent.setup()
    const repo = await showReady(untidyData())
    await touchAndFailNextWrite(repo, user)
    await user.click(screen.getByTestId('btn_back'))
    expect(await screen.findByTestId('save_error')).toHaveTextContent('Speichern fehlgeschlagen')
    expect(loc()).toHaveTextContent('/trainings/w1')
    expect(screen.getByTestId('btn_back')).toBeEnabled()
  })

  it('detail_backAfterFailedSave_doesNotPop', async () => {
    const user = userEvent.setup()
    const repo = await showReady(untidyData())
    await touchAndFailNextWrite(repo, user)
    await user.click(screen.getByTestId('btn_back'))
    await screen.findByTestId('save_error')
    await idle()
    expect(screen.queryByText('LIST')).toBeNull()
    expect(screen.getByTestId('exercise_card_bench')).toBeInTheDocument() // edits still on screen
    expect((await stored(repo))!.sets.map(s => s.id)).toEqual(['s1', 's2']) // nothing silently dropped or written
  })

  it('detail_backRetry_afterFailure_savesAndLeaves', async () => {
    const user = userEvent.setup()
    const repo = await showReady(untidyData())
    await touchAndFailNextWrite(repo, user)
    await user.click(screen.getByTestId('btn_back'))
    await screen.findByTestId('save_error')
    await user.click(screen.getByTestId('btn_back'))
    await waitFor(() => expect(loc()).toHaveTextContent(/^\/trainings$/))
    expect((await stored(repo))!.sets.map(s => s.id)).toEqual(['s1'])
  })

  it('detail_leaveWithoutSaving_asksFirst_thenLeaves', async () => {
    const user = userEvent.setup()
    const repo = await showReady(untidyData())
    await touchAndFailNextWrite(repo, user)
    await user.click(screen.getByTestId('btn_back'))
    await screen.findByTestId('save_error')
    await user.click(screen.getByTestId('btn_leave_without_saving'))
    await user.click(screen.getByRole('button', { name: 'Abbrechen' }))
    expect(loc()).toHaveTextContent('/trainings/w1')
    await user.click(screen.getByTestId('btn_leave_without_saving'))
    await user.click(screen.getByTestId('btn_confirm_leave'))
    await waitFor(() => expect(loc()).toHaveTextContent(/^\/trainings$/))
    await idle()
    expect((await stored(repo))!.sets.map(s => s.id)).toEqual(['s1', 's2'])
  })

  it('leaveWithoutSaving_dropsPendingSave', async () => {
    const user = userEvent.setup()
    const repo = await showReady(untidyData())
    const before = (await stored(repo))!
    const write = vi.spyOn(repo, 'writeOwnWorkout').mockRejectedValueOnce(new Error('disk full'))
    await user.click(screen.getByTestId('done_s2')) // a real change whose save fails: it stays unsaved in memory
    expect(await screen.findByTestId('save_error')).toHaveTextContent('Speichern fehlgeschlagen')
    await idle()
    expect(write).toHaveBeenCalledTimes(1)
    await user.click(screen.getByTestId('btn_leave_without_saving'))
    expect(screen.getByRole('dialog')).toHaveTextContent('Nicht gespeicherte Änderungen gehen verloren.')
    await user.click(screen.getByTestId('btn_confirm_leave'))
    await waitFor(() => expect(loc()).toHaveTextContent(/^\/trainings$/))
    await idle()
    expect(write).toHaveBeenCalledTimes(1) // no save on unmount/dispose, no cleanup
    expect(await stored(repo)).toEqual(before)
  })

  it('detail_changedBySyncWhileOpen_nextEditRefused_bannerThenLeaves', async () => {
    const user = userEvent.setup()
    const name = 'detail-' + Math.random()
    const repo = await showReady({ ...untidyData(), repo: new FitnessRepository(new FitnessDb(name)) })
    // a sync (own connection) stores a newer copy from another device while the screen is open
    const sync = new FitnessRepository(new FitnessDb(name))
    const snapshot = await sync.syncSnapshot()
    const newer = wk('w1', '2026-11-05', [set('s1', 'bench', 90, 5)], { updatedAt: '2026-11-12T09:00:00.000Z' })
    await sync.applySyncResult(snapshot, { ...snapshot, workouts: [newer] })
    await user.click(screen.getByTestId('btn_add_set_bench'))
    expect(await screen.findByTestId('save_error'))
      .toHaveTextContent('Dieses Training wurde in einem anderen Tab oder durch den Abgleich geändert. Bitte neu öffnen.')
    await waitFor(() => expect(loc()).toHaveTextContent(/^\/trainings$/), { timeout: 6000 })
    await idle()
    expect(await stored(repo)).toEqual(newer)
  })

  it('detail_strictMode_noSpuriousWrite', async () => {
    const repo = new FitnessRepository(new FitnessDb('detail-' + Math.random()))
    await repo.saveExercises(exercises)
    await repo.saveWorkout(wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5), set('s2', 'bench', 80, 5, false)]))
    const before = (await stored(repo))!
    const write = vi.spyOn(repo, 'writeOwnWorkout')
    await showReady({ repo, strict: true })
    expect(made).toHaveLength(2)
    await idle()
    expect(write).not.toHaveBeenCalled() // the simulated unmount did not clean up
    expect(await stored(repo)).toEqual(before)
    fireEvent.click(screen.getByTestId('nav_back')) // viewing an untidy workout never writes, not even on exit
    await screen.findByText('LIST')
    await idle()
    expect(write).not.toHaveBeenCalled()
    expect(await stored(repo)).toEqual(before)
  })

  it('detail_deleteWorkout_confirmThenNavigatesBack_tombstone', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5), set('s2', 'bench', 80, 5, false)])] })
    await user.click(screen.getByTestId('btn_delete_workout'))
    expect(screen.getByRole('dialog', { name: 'Training löschen?' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Abbrechen' }))
    expect(await stored(repo)).toBeDefined()
    await user.click(screen.getByTestId('btn_delete_workout'))
    await user.click(screen.getByTestId('btn_confirm_delete'))
    await screen.findByText('LIST')
    expect(await stored(repo)).toBeUndefined()
    expect((await tombstones(repo)).map(t => t.id)).toEqual(['w1'])
  })

  it('detail_deleteWorkout_pendingSaves_doNotResurrect', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5), set('s2', 'bench', 80, 5, false)])] })
    const real = repo.writeOwnWorkout.bind(repo)
    let release!: () => void
    const gate = new Promise<void>(r => { release = r })
    vi.spyOn(repo, 'writeOwnWorkout').mockImplementation(async (...a) => { await gate; return real(...a) })
    await user.clear(input('weight_s2'))
    await user.type(input('weight_s2'), '90') // queued save, blocked
    await user.click(screen.getByTestId('btn_delete_workout'))
    await user.click(screen.getByTestId('btn_confirm_delete'))
    release()
    await screen.findByText('LIST')
    await idle()
    expect(await stored(repo)).toBeUndefined()
    expect((await tombstones(repo)).map(t => t.id)).toEqual(['w1'])
  })

  it('detail_workoutDeletedElsewhere_queuedSaveIsRefused', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5), set('s2', 'bench', 80, 5, false)])] })
    const real = repo.writeOwnWorkout.bind(repo)
    let release!: () => void
    const gate = new Promise<void>(r => { release = r })
    vi.spyOn(repo, 'writeOwnWorkout').mockImplementation(async (...a) => { await gate; return real(...a) })
    await user.clear(input('weight_s2'))
    await user.type(input('weight_s2'), '90')
    await repo.deleteWorkout('w1') // e.g. sync / other tab
    release()
    await idle()
    expect(await stored(repo)).toBeUndefined()
    expect(await screen.findByTestId('save_error')).toBeInTheDocument()
  })

  it('detail_lastTimeAndRecordHint_onlyEarlierWorkouts', async () => {
    const user = userEvent.setup()
    await showReady({
      workouts: [
        wk('w0', '2026-10-01', [set('e1', 'bench', 60, 5)]),
        wk('w1', '2026-10-20', [set('s2', 'bench', 50, 5, false), set('s3', 'bench', 70, 5, false), set('s4', 'squat', 100, 5)]),
        wk('w2', '2026-11-05', [set('l1', 'bench', 200, 5)]),
      ],
    })
    expect(screen.getByTestId('last_time_bench')).toHaveTextContent('Letztes Mal: 60 kg × 5')
    await user.click(screen.getByTestId('done_s2')) // 50: no record against 60 (the later 200 does not count)
    await idle()
    expect(screen.queryByText(/Neuer Rekord/)).toBeNull()
    await user.click(screen.getByTestId('done_s3')) // 70 beats the earlier 60
    expect(await screen.findByText(/Neuer Rekord: Bankdrücken 70 kg × 5/)).toBeInTheDocument()
  })

  it('detail_undoAndConfirmDialogs_workLikeLiveScreen', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5), set('s2', 'bench', 80, 5), set('q1', 'squat', 100, 5)])] })
    await user.click(screen.getByTestId('btn_delete_set_s1'))
    expect(await screen.findByText('Satz gelöscht')).toBeInTheDocument()
    await user.click(screen.getByTestId('btn_undo'))
    await waitFor(() => expect(screen.getByTestId('set_row_s1')).toBeInTheDocument())
    await waitFor(async () => expect((await stored(repo))!.sets.map(s => s.id).sort()).toEqual(['q1', 's1', 's2']))

    await user.click(screen.getByTestId('btn_remove_exercise_bench'))
    const dialog = screen.getByRole('dialog', { name: 'Übung mit 2 Sätzen entfernen?' })
    await user.click(within(dialog).getByTestId('btn_remove_cancel'))
    expect(screen.getByTestId('exercise_card_bench')).toBeInTheDocument()
    await user.click(screen.getByTestId('btn_remove_exercise_bench'))
    await user.click(screen.getByTestId('btn_remove_confirm'))
    await waitFor(() => expect(screen.queryByTestId('exercise_card_bench')).toBeNull())
    await waitFor(async () => expect((await stored(repo))!.sets.map(s => s.id)).toEqual(['q1']))
  })

  it('detail_timestampsNeverChange', async () => {
    const user = userEvent.setup()
    const original = wk('w1', '2026-11-05', [set('s1', 'bench', 80, 5), set('s2', 'bench', 80, 5, false)])
    const repo = await showReady({ workouts: [original] })
    await user.click(screen.getByTestId('btn_add_set_bench'))
    await user.click(screen.getByTestId('done_s2'))
    await user.click(screen.getByTestId('btn_delete_set_s1'))
    await user.click(screen.getByTestId('btn_add_exercise'))
    await user.click(await screen.findByTestId('pick_dips'))
    await idle()
    await user.click(screen.getByTestId('btn_back'))
    await waitFor(() => expect(loc()).toHaveTextContent(/^\/trainings$/))
    const w = (await stored(repo))!
    expect([w.date, w.startedAt, w.finishedAt]).toEqual(['2026-11-05', T0, FIN])
    expect(w.sets.some(s => s.id === 's1')).toBe(false) // the edits did happen
  })
})

