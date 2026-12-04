import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RepoProvider } from '../../app/RepoContext'
import { FitnessDb } from '../../data/db'
import { FitnessRepository } from '../../data/repository'
import type { Exercise, LoggedSet, MuscleGroup, Workout } from '../../domain/model'
import WorkoutScreen, { type WorkoutScreenProps } from './WorkoutScreen'
import { WorkoutController } from './workoutController'

const T0 = '2026-11-12T10:00:00.000Z'
const NOW = () => new Date(2026, 10, 12, 12, 0) // Thursday 2026-11-12
const ex = (id: string, name: string, group: MuscleGroup, kind: Exercise['kind'] = 'WEIGHT_REPS', archived = false): Exercise =>
  ({ id, name, group, kind, archived, updatedAt: T0 })
const bench = ex('bench', 'Bankdrücken', 'CHEST')
const dips = ex('dips', 'Dips', 'TRICEPS', 'REPS_ONLY')
const squat = ex('squat', 'Kniebeuge', 'LEGS')
const old = ex('old', 'Alte Übung', 'BACK', 'WEIGHT_REPS', true)
const set = (id: string, exerciseId: string, weightKg: number | null, reps: number, done = true): LoggedSet =>
  ({ id, exerciseId, weightKg, reps, done })
const workout = (id: string, date: string, sets: LoggedSet[], finished: boolean, order?: string[]): Workout => ({
  id, date, startedAt: T0, finishedAt: finished ? '2026-11-05T11:00:00.000Z' : null,
  exerciseOrder: order ?? [...new Set(sets.map((s) => s.exerciseId))], sets, quick: null, updatedAt: T0,
})
const running = (sets: LoggedSet[], date = '2026-11-12', order?: string[]) => workout('run', date, sets, false, order)

const made: WorkoutController[] = []
const settle = async () => { await made.at(-1)!.idle() }

function Back() { const nav = useNavigate(); return <button type="button" data-testid="nav_back" onClick={() => nav(-1)}>zurück</button> }

function Loc() { return <output data-testid="loc">{useLocation().pathname}</output> }

interface Data { strict?: boolean; exercises?: Exercise[]; workouts?: Workout[]; props?: WorkoutScreenProps; repo?: FitnessRepository }

async function show(data: Data = {}) {
  const repo = data.repo ?? new FitnessRepository(new FitnessDb('wk-' + Math.random()))
  await repo.saveExercises(data.exercises ?? [bench, dips, squat, old])
  for (const w of data.workouts ?? []) await repo.saveWorkout(w)
  let n = 0
  made.length = 0
  const props: WorkoutScreenProps = {
    now: NOW, newId: () => `n${n++}`,
    controllerFactory: (r, o) => { const c = new WorkoutController(r, o); made.push(c); return c },
    ...data.props,
  }
  const tree = (
    <RepoProvider repository={repo}>
      <MemoryRouter initialEntries={['/', '/training']} initialIndex={1}>
        <Routes>
          <Route path="/training" element={<WorkoutScreen {...props} />} />
          <Route path="/" element={<p>HOME</p>} />
        </Routes>
        <Loc /><Back />
      </MemoryRouter>
    </RepoProvider>
  )
  render(data.strict ? <StrictMode>{tree}</StrictMode> : tree)
  return repo
}
const showReady = async (data: Data = {}) => {
  const repo = await show(data)
  await waitFor(() => expect(screen.getByTestId('btn_finish')).toBeEnabled())
  return repo
}
const stored = async (repo: FitnessRepository) => (await repo.workoutsNow()).find((w) => w.id === 'run')
const input = (id: string) => screen.getByTestId(id) as HTMLInputElement
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

describe('WorkoutScreen', () => {
  it('repsOnlyExercise_hasNoWeightField', async () => {
    await showReady({ workouts: [running([set('s1', 'bench', 80, 5, false), set('d1', 'dips', null, 0, false)])] })
    expect(screen.queryByTestId('weight_d1')).toBeNull()
    expect(screen.getByTestId('reps_d1')).toBeInTheDocument()
    expect(screen.getByTestId('weight_s1')).toHaveAttribute('inputmode', 'decimal')
    expect(screen.getByTestId('reps_s1')).toHaveAttribute('inputmode', 'numeric')
    const card = screen.getByTestId('exercise_card_bench')
    expect(within(card).getByLabelText('Gewicht in kg, Satz 1')).toBe(screen.getByTestId('weight_s1'))
    expect(within(card).getByLabelText('Wiederholungen, Satz 1')).toBe(screen.getByTestId('reps_s1'))
  })

  it('recordLine_showsHeaviestDoneSetOfEarlierWorkouts', async () => {
    const hist = workout('old', '2026-11-05', [
      set('a', 'bench', 80, 5), set('b', 'bench', 80, 5), set('c', 'bench', 82.5, 4), set('d', 'bench', 90, 1, false),
      set('e', 'dips', null, 25), set('f', 'dips', null, 22), set('g', 'dips', null, 20),
    ], true)
    await showReady({ workouts: [hist, running([], '2026-11-12', ['bench', 'dips', 'squat'])] })
    expect(screen.getByTestId('record_bench')).toHaveTextContent('Rekord: 82,5 kg × 4')
    expect(screen.getByTestId('record_dips')).toHaveTextContent('Rekord: 25 Wdh.')
    expect(screen.getByTestId('record_squat')).toHaveTextContent('Noch kein Rekord')
    expect(screen.queryByText(/Letztes Mal/)).toBeNull()
  })

  it('addExerciseViaPicker_addsCardWithPrefilledFirstSet', async () => {
    const user = userEvent.setup()
    const hist = workout('old', '2026-11-05', [set('a', 'bench', 80, 5)], true)
    const repo = await showReady({ workouts: [hist, running([])] })
    await user.click(screen.getByTestId('btn_add_exercise'))
    await user.click(screen.getByTestId('pick_bench'))
    expect(screen.queryByRole('dialog')).toBeNull()
    const card = await screen.findByTestId('exercise_card_bench')
    expect(within(card).getByText('Bankdrücken')).toBeInTheDocument()
    expect(within(card).getByText('Brust')).toBeInTheDocument()
    const rows = within(card).getAllByTestId(/^set_row_/)
    expect(rows).toHaveLength(1)
    expect(within(rows[0]).getByLabelText('Gewicht in kg, Satz 1')).toHaveValue('80')
    expect(within(rows[0]).getByLabelText('Wiederholungen, Satz 1')).toHaveValue('5')
    await waitFor(async () => expect((await stored(repo))!.exerciseOrder).toEqual(['bench']))
  })

  it('picker_omitsExercisesAlreadyInWorkout_andArchived', async () => {
    const user = userEvent.setup()
    await showReady({ workouts: [running([set('s1', 'bench', 80, 5, false)])] })
    await user.click(screen.getByTestId('btn_add_exercise'))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).queryByTestId('pick_bench')).toBeNull()
    expect(within(dialog).queryByTestId('pick_old')).toBeNull()
    expect(within(dialog).getByTestId('pick_dips')).toBeInTheDocument()
    expect(within(dialog).getByTestId('pick_squat')).toBeInTheDocument()
    expect(within(dialog).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Trizeps', 'Beine'])
  })

  it('newExerciseDialog_blankNameDisablesSave', async () => {
    const user = userEvent.setup()
    await showReady({ workouts: [running([])] })
    await user.click(screen.getByTestId('btn_add_exercise'))
    await user.click(screen.getByTestId('btn_new_exercise'))
    expect(screen.getByRole('dialog', { name: 'Neue Übung' })).toBeInTheDocument()
    expect(screen.getByTestId('btn_create_exercise')).toBeDisabled()
    await user.type(screen.getByTestId('new_name'), '   ')
    expect(screen.getByTestId('btn_create_exercise')).toBeDisabled()
    await user.type(screen.getByTestId('new_name'), 'Klimmzug')
    expect(screen.getByTestId('btn_create_exercise')).toBeEnabled()
  })

  it('newExercise_isCreatedAndAdded', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([])] })
    await user.click(screen.getByTestId('btn_add_exercise'))
    await user.click(screen.getByTestId('btn_new_exercise'))
    await user.type(screen.getByTestId('new_name'), ' Klimmzug ')
    await user.selectOptions(screen.getByTestId('new_group'), 'BACK')
    await user.click(screen.getByTestId('new_kind_reps'))
    await user.click(screen.getByTestId('btn_create_exercise'))
    const card = await screen.findByText('Klimmzug')
    expect(card).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    const created = (await repo.exercisesNow()).find((e) => e.name === 'Klimmzug')!
    expect(created).toMatchObject({ group: 'BACK', kind: 'REPS_ONLY', archived: false })
    expect(screen.queryByTestId(`weight_${(await stored(repo))?.sets[0]?.id}`)).toBeNull()
    await waitFor(async () => expect((await stored(repo))!.exerciseOrder).toEqual([created.id]))
  })

  it('ticking_persistsAndShowsHintOnRecord', async () => {
    const user = userEvent.setup()
    const hist = workout('old', '2026-11-05', [set('a', 'bench', 80, 5)], true)
    const repo = await showReady({ workouts: [hist, running([set('s1', 'bench', 85, 5, false)])] })
    await user.click(screen.getByTestId('done_s1'))
    expect(screen.getByTestId('done_s1')).toHaveAttribute('aria-pressed', 'true')
    await waitFor(async () => expect((await stored(repo))!.sets[0].done).toBe(true))
    expect(screen.getByTestId('snackbar_host')).toHaveTextContent('Neuer Rekord: Bankdrücken 85 kg × 5')
    await user.click(screen.getByTestId('done_s1')) // untick
    expect(screen.getByTestId('done_s1')).toHaveAttribute('aria-pressed', 'false')
    await waitFor(async () => expect((await stored(repo))!.sets[0].done).toBe(false))
  })

  it('ticking_record_showsCelebrationAndVibrates_untickDoesNot', async () => {
    const user = userEvent.setup()
    const vibrate = vi.fn()
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
    try {
      const hist = workout('old', '2026-11-05', [set('a', 'bench', 80, 5)], true)
      await showReady({ workouts: [hist, running([set('s1', 'bench', 85, 5, false), set('s2', 'bench', 60, 5, false)])] })
      await user.click(screen.getByTestId('done_s2')) // no record
      expect(screen.queryByTestId('record_celebration')).toBeNull()
      expect(vibrate).not.toHaveBeenCalled()
      await user.click(screen.getByTestId('done_s1'))
      expect(screen.getByTestId('record_celebration')).toHaveTextContent('Neuer Rekord!85 kg × 5')
      expect(vibrate).toHaveBeenCalledWith([60, 40, 120])
      expect(screen.getAllByTestId('record_celebration')).toHaveLength(1)
    } finally { delete (navigator as { vibrate?: unknown }).vibrate }
  })

  it('focusByPointer_selectsAll_clickReselectsAfterIosClearsIt_laterTapKeepsCaret_typingOverwrites', async () => {
    const user = userEvent.setup()
    await showReady({ workouts: [running([set('s1', 'bench', 82.5, 5, false)])] })
    const w = input('weight_s1')
    fireEvent.pointerDown(w)
    act(() => { w.focus() })
    await waitFor(() => { expect(w.selectionStart).toBe(0); expect(w.selectionEnd).toBe(4) })
    w.setSelectionRange(4, 4) // iOS Safari turns the selection into a caret after focus
    fireEvent.click(w) // the click of the tap that focused the field selects again, however late it arrives
    expect([w.selectionStart, w.selectionEnd]).toEqual([0, 4])
    fireEvent.pointerDown(w) // second tap into the focused field positions the caret
    w.setSelectionRange(1, 1)
    fireEvent.click(w)
    await new Promise(r => setTimeout(r, 20))
    expect([w.selectionStart, w.selectionEnd]).toEqual([1, 1])
    w.blur(); act(() => { w.focus() }) // new focus session selects again
    await waitFor(() => expect([w.selectionStart, w.selectionEnd]).toEqual([0, 4]))
    await user.keyboard('9') // overwrites the prefill, no manual selection needed
    expect(w.value).toBe('9')
    const r = input('reps_s1')
    await user.click(r)
    await user.keyboard('8')
    expect(r.value).toBe('8')
  })

  it('recordLine_followsTicksLive', async () => {
    const user = userEvent.setup()
    const hist = workout('old', '2026-11-05', [set('a', 'bench', 80, 5)], true)
    await showReady({ workouts: [hist, running([set('s1', 'bench', 85, 5, false)])] })
    expect(screen.getByTestId('record_bench')).toHaveTextContent('Rekord: 80 kg × 5')
    await user.click(screen.getByTestId('done_s1'))
    expect(screen.getByTestId('record_bench')).toHaveTextContent('Rekord: 85 kg × 5')
    await user.click(screen.getByTestId('done_s1'))
    expect(screen.getByTestId('record_bench')).toHaveTextContent('Rekord: 80 kg × 5')
  })

  it('celebration_doesNotReplayWhenCardRemounts', async () => {
    const user = userEvent.setup()
    const hist = workout('old', '2026-11-05', [set('a', 'bench', 80, 5)], true)
    await showReady({ workouts: [hist, running([set('s1', 'bench', 85, 5, false)])] })
    await user.click(screen.getByTestId('done_s1'))
    expect(screen.getByTestId('record_celebration')).toBeInTheDocument()
    await user.click(screen.getByTestId('btn_remove_exercise_bench'))
    await user.click(screen.getByTestId('btn_remove_confirm'))
    expect(screen.queryByTestId('exercise_card_bench')).toBeNull()
    await user.click(screen.getByTestId('btn_add_exercise'))
    await user.click(screen.getByTestId('pick_bench'))
    expect(screen.getByTestId('exercise_card_bench')).toBeInTheDocument()
    expect(screen.queryByTestId('record_celebration')).toBeNull()
  })

  it('tickRejected_showsSnackbar', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', null, 0, false), set('d1', 'dips', null, 0, false)])] })
    await user.click(screen.getByTestId('done_s1'))
    expect(screen.getByTestId('snackbar_host')).toHaveTextContent('Gewicht und Wdh. eingeben')
    expect((await stored(repo))!.sets.every((s) => !s.done)).toBe(true)
  })

  it('tickRejected_repsOnlyAsksForRepsOnly', async () => {
    const user = userEvent.setup()
    await showReady({ workouts: [running([set('d1', 'dips', null, 0, false)])] })
    await user.click(screen.getByTestId('done_d1'))
    expect(screen.getByTestId('snackbar_host')).toHaveTextContent('Wdh. eingeben')
  })

  it('typingAndTicking_persistsValues_andFinishCloses', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', null, 0, false)])] })
    await user.type(screen.getByTestId('weight_s1'), '82,5')
    await user.type(screen.getByTestId('reps_s1'), '6')
    await user.click(screen.getByTestId('done_s1'))
    await waitFor(async () => expect((await stored(repo))!.sets[0]).toEqual(set('s1', 'bench', 82.5, 6, true)))
    await user.click(screen.getByTestId('btn_finish'))
    expect(await screen.findByText('HOME')).toBeInTheDocument()
    const w = (await repo.workoutsNow()).find((x) => x.id === 'run')!
    expect(w.finishedAt).not.toBeNull()
  })

  it('clearWeightOnDoneSet_keepsSetDone_andResyncsOnBlur', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 5)])] })
    await user.clear(input('weight_s1'))
    expect(input('weight_s1')).toHaveValue('')
    expect(screen.getByTestId('done_s1')).toHaveAttribute('aria-pressed', 'true')
    await user.tab()
    expect(input('weight_s1')).toHaveValue('80')
    expect((await stored(repo))!.sets[0]).toEqual(set('s1', 'bench', 80, 5, true))
  })

  it('typeNewWeightOnDoneSet_updatesModel', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 5)])] })
    await user.clear(input('weight_s1'))
    await user.type(input('weight_s1'), '82,5')
    await user.tab()
    await waitFor(async () => expect((await stored(repo))!.sets[0]).toEqual(set('s1', 'bench', 82.5, 5, true)))
    expect(input('weight_s1')).toHaveValue('82,5')
  })

  it('invalidWeightInput_isIgnored', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', null, 0, false)])] })
    await user.click(input('weight_s1'))
    await user.paste('1.2.3')
    expect(input('weight_s1')).toHaveValue('')
    await user.paste('.')
    expect(input('weight_s1')).toHaveValue('')
    await user.type(input('weight_s1'), '82,25')
    await waitFor(async () => expect((await stored(repo))!.sets[0].weightKg).toBe(82.25))
    await user.click(input('reps_s1'))
    await user.paste('12a')
    expect(input('reps_s1')).toHaveValue('')
  })

  it('undoneSet_emptyFieldPushesNull', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 5, false)])] })
    await user.clear(input('weight_s1'))
    await user.clear(input('reps_s1'))
    await waitFor(async () => expect((await stored(repo))!.sets[0]).toEqual(set('s1', 'bench', null, 0, false)))
  })

  it('deleteSet_showsUndoSnackbar_andUndoRestores', async () => {
    const user = userEvent.setup()
    const sets = [set('s1', 'bench', 80, 5), set('s2', 'bench', 85, 4), set('s3', 'bench', 90, 3, false)]
    const repo = await showReady({ workouts: [running(sets)] })
    await user.click(screen.getByTestId('btn_delete_set_s2'))
    expect(screen.queryByTestId('set_row_s2')).toBeNull()
    expect(screen.getByTestId('snackbar_host')).toHaveTextContent('Satz gelöscht')
    await waitFor(async () => expect((await stored(repo))!.sets.map((s) => s.id)).toEqual(['s1', 's3']))
    await user.click(screen.getByTestId('btn_undo'))
    expect(await screen.findByTestId('set_row_s2')).toBeInTheDocument()
    await waitFor(async () => expect((await stored(repo))!.sets).toEqual(sets))
    expect(screen.queryByTestId('btn_undo')).toBeNull()
  })

  it('deleteSet_undoSnackbarAutoHides', async () => {
    const user = userEvent.setup()
    await showReady({ workouts: [running([set('s1', 'bench', 80, 5)])], props: { snackbarMs: 30 } })
    await user.click(screen.getByTestId('btn_delete_set_s1'))
    expect(screen.getByTestId('btn_undo')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('btn_undo')).toBeNull())
  })

  it('removeExerciseWithDoneSets_asksConfirmation_cancelKeeps', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 5), set('s2', 'bench', 80, 5), set('s3', 'bench', 80, 5, false)])] })
    await user.click(screen.getByTestId('btn_remove_exercise_bench'))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Übung mit 2 Sätzen entfernen?')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Abbrechen' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByTestId('exercise_card_bench')).toBeInTheDocument()
    expect((await stored(repo))!.exerciseOrder).toEqual(['bench'])
    await user.click(screen.getByTestId('btn_remove_exercise_bench'))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Entfernen' }))
    await waitFor(() => expect(screen.queryByTestId('exercise_card_bench')).toBeNull())
    await waitFor(async () => expect((await stored(repo))!.exerciseOrder).toEqual([]))
  })

  it('removeExerciseWithoutDoneSets_isImmediate', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 5, false)])] })
    await user.click(screen.getByTestId('btn_remove_exercise_bench'))
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(screen.queryByTestId('exercise_card_bench')).toBeNull())
    await waitFor(async () => expect((await stored(repo))!.exerciseOrder).toEqual([]))
  })

  it('finish_navigatesHome_onceOnDoubleTap', async () => {
    const user = userEvent.setup()
    const spy = vi.spyOn(WorkoutController.prototype, 'finish')
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 5)])] })
    await user.dblClick(screen.getByTestId('btn_finish'))
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    expect(spy).toHaveBeenCalledTimes(1)
    expect((await repo.workoutsNow()).filter((w) => w.finishedAt !== null)).toHaveLength(1)
  })

  it('homeButton_leavesToHome_keepsWorkoutRunning_flushesEdit', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 5)])] })
    await user.clear(input('reps_s1'))
    await user.type(input('reps_s1'), '7') // pending edit of a done set, not blurred yet
    expect(screen.getByTestId('btn_home')).toHaveTextContent('Startseite')
    await user.dblClick(screen.getByTestId('btn_home'))
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    expect(screen.getByTestId('loc')).toHaveTextContent('/')
    await waitFor(async () => expect((await stored(repo))!.sets[0].reps).toBe(7))
    const w = (await stored(repo))!
    expect(w.finishedAt).toBeNull()
    expect(w.sets).toHaveLength(1)
  })

  it('home_replacesWorkoutEntry_backDoesNotReturnToWorkout', async () => {
    const user = userEvent.setup()
    await showReady({ workouts: [running([set('s1', 'bench', 80, 5)])] })
    await user.click(screen.getByTestId('btn_home'))
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    await user.click(screen.getByTestId('nav_back'))
    expect(screen.getByTestId('loc')).toHaveTextContent(/^\/$/) // the workout entry was replaced, not kept below Home
    expect(screen.queryByTestId('btn_home')).toBeNull()
  })

  it('finishDisabledWhileLoading', async () => {
    const repo = new FitnessRepository(new FitnessDb('wk-' + Math.random()))
    vi.spyOn(repo, 'runningOrCreate').mockReturnValue(new Promise(() => undefined))
    await show({ repo })
    expect(screen.getByText('Lädt …')).toBeInTheDocument()
    expect(screen.getByTestId('btn_finish')).toBeDisabled()
    expect(screen.getByTestId('btn_discard')).toBeDisabled()
  })

  it('initFailure_showsErrorWithoutCrash', async () => {
    const repo = new FitnessRepository(new FitnessDb('wk-' + Math.random()))
    vi.spyOn(repo, 'runningOrCreate').mockRejectedValue(new Error('boom'))
    await show({ repo })
    expect(await screen.findByText('Training konnte nicht geladen werden.')).toBeInTheDocument()
    expect(screen.getByTestId('btn_back')).toBeInTheDocument()
  })

  it('discard_confirmThenDeletes', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 50, 5)])] })
    await user.click(screen.getByTestId('btn_discard'))
    expect(screen.getByRole('dialog', { name: 'Training wirklich verwerfen?' })).toBeInTheDocument()
    expect(screen.queryByText('HOME')).toBeNull()
    await user.click(screen.getByTestId('btn_discard_confirm'))
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    expect(await repo.runningWorkout()).toBeNull()
    expect(await repo.workoutsNow()).toEqual([])
  })

  it('discard_cancelKeepsWorkout', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 50, 5)])] })
    await user.click(screen.getByTestId('btn_discard'))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Abbrechen' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await repo.runningWorkout()).not.toBeNull()
  })

  it('staleBanner_showsStartDate', async () => {
    await showReady({ workouts: [running([set('s1', 'bench', 80, 5)], '2026-11-09')] })
    expect(screen.getByTestId('stale_banner')).toHaveTextContent('Dieses Training läuft seit Mo 09.11.')
  })

  it('noStaleBanner_forTodaysWorkout', async () => {
    await showReady({ workouts: [running([set('s1', 'bench', 80, 5)])] })
    expect(screen.queryByTestId('stale_banner')).toBeNull()
  })

  it('saveErrorBanner_isShown', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 5, false)])] })
    vi.spyOn(repo, 'writeOwnWorkout').mockRejectedValue(new Error('disk'))
    await user.click(screen.getByTestId('done_s1'))
    expect(await screen.findByTestId('save_error')).toHaveTextContent('Speichern fehlgeschlagen')
  })

  it('notFound_text', async () => {
    const repo = new FitnessRepository(new FitnessDb('wk-' + Math.random()))
    await show({
      repo,
      props: { controllerFactory: (r, o) => new WorkoutController(r, { ...o, workoutId: 'missing' }) },
    })
    expect(await screen.findByText('Training nicht gefunden')).toBeInTheDocument()
    expect(screen.queryByTestId('btn_finish')).toBeNull()
  })

  it('externalClose_showsBannerAndLeaves', async () => {
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 5)])], props: { externalLeaveMs: 100 } })
    await repo.deleteWorkout('run')
    expect(await screen.findByText('Dieses Training wurde inzwischen an anderer Stelle beendet oder gelöscht.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
  })

  it('staleRunningWorkoutWithSets_keepsDate_andShowsHint', async () => {
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 5)], '2026-11-09')] })
    expect(screen.getByTestId('stale_banner')).toHaveTextContent('Dieses Training läuft seit Mo 09.11.')
    await settle()
    expect((await stored(repo))!).toMatchObject({ date: '2026-11-09', startedAt: T0 })
  })

  it('emptyStaleRunningWorkout_isRedatedToToday', async () => {
    const repo = await showReady({ workouts: [running([], '2026-11-09')] })
    expect(screen.queryByTestId('stale_banner')).toBeNull()
    expect(screen.getByTestId('elapsed')).toHaveTextContent('00:00 h')
    expect((await stored(repo))!).toMatchObject({ date: '2026-11-12', startedAt: NOW().toISOString() })
  })

  it('liveScreen_showsUnknownExerciseCard_forMissingExercise', async () => {
    const user = userEvent.setup()
    // 'ghost' was deleted on another device; its done sets must stay visible (finish() keeps them)
    const repo = await showReady({ workouts: [running([set('g1', 'ghost', 40, 8), set('s1', 'bench', 80, 5)])] })
    const card = screen.getByTestId('exercise_card_ghost')
    expect(within(card).getByText('Unbekannte Übung')).toBeInTheDocument()
    expect(within(card).getByTestId('reps_g1')).toHaveValue('8')
    await user.click(screen.getByTestId('btn_finish'))
    await screen.findByText('HOME')
    expect((await repo.workoutsNow())[0].sets.map((x) => x.id)).toEqual(['g1', 's1'])
  })

  it('staleTab_showsChangedBannerAndLeaves', async () => {
    const user = userEvent.setup()
    const name = 'wk-' + Math.random()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 5, false)])], repo: new FitnessRepository(new FitnessDb(name)), props: { externalLeaveMs: 100 } })
    // another tab writes the same running workout (its own connection)
    const otherTab = new FitnessRepository(new FitnessDb(name))
    const current = (await stored(otherTab))!
    await otherTab.writeOwnWorkout('run', 'running', { ...current, sets: [set('s1', 'bench', 100, 3)] }, current.updatedAt)
    const theirs = (await stored(otherTab))!
    await user.click(screen.getByTestId('btn_add_set_bench'))
    expect(await screen.findByTestId('save_error'))
      .toHaveTextContent('Dieses Training wurde in einem anderen Tab oder durch den Abgleich geändert. Bitte neu öffnen.')
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    await settle()
    expect(await stored(repo)).toEqual(theirs)
  })

  it('workoutNewExercise_duplicateName_showsErrorInDialog', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([])] })
    await user.click(screen.getByTestId('btn_add_exercise'))
    await user.click(screen.getByTestId('btn_new_exercise'))
    await user.type(screen.getByTestId('new_name'), '  bankdrücken ')
    await user.click(screen.getByTestId('btn_create_exercise'))
    expect(await screen.findByTestId('new_name_error')).toHaveTextContent('Name existiert bereits')
    expect(screen.getByRole('dialog', { name: 'Neue Übung' })).toBeInTheDocument()
    expect(screen.getByTestId('new_name')).toHaveAttribute('aria-invalid', 'true')
    expect((await repo.exercisesNow()).filter((e) => e.name.toLowerCase() === 'bankdrücken')).toHaveLength(1)
    await user.type(screen.getByTestId('new_name'), ' 2')
    expect(screen.queryByTestId('new_name_error')).toBeNull()
    await user.click(screen.getByTestId('btn_create_exercise'))
    expect(await screen.findByText('bankdrücken 2')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('elapsedHeader_updatesEvery30Seconds', async () => {
    let current = new Date('2026-11-12T10:05:00.000Z')
    const spy = vi.spyOn(globalThis, 'setInterval')
    await showReady({ workouts: [running([set('s1', 'bench', 80, 5)])], props: { now: () => current } })
    expect(screen.getByTestId('elapsed')).toHaveTextContent('00:05 h')
    const tick = spy.mock.calls.find((c) => c[1] === 30_000)![0] as () => void
    current = new Date('2026-11-12T11:10:00.000Z')
    act(() => tick())
    expect(screen.getByTestId('elapsed')).toHaveTextContent('01:10 h')
  })

  it('dialog_focusManagement_escCloses', async () => {
    const user = userEvent.setup()
    await showReady({ workouts: [running([])] })
    const opener = screen.getByTestId('btn_add_exercise')
    await user.click(opener)
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog.contains(document.activeElement)).toBe(true)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
    // backdrop click closes as well
    await user.click(opener)
    await user.click(screen.getByTestId('modal_backdrop'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
    // clicking inside does not close
    await user.click(opener)
    await user.click(screen.getByRole('heading', { name: 'Übung hinzufügen' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('snackbar_undoHasPriority', async () => {
    const user = userEvent.setup()
    await showReady({ workouts: [running([set('s1', 'bench', 80, 5), set('s2', 'bench', null, 0, false)])] })
    await user.click(screen.getByTestId('done_s2')) // rejected tick -> message
    expect(screen.getByTestId('snackbar_host')).toHaveTextContent('Gewicht und Wdh. eingeben')
    await user.click(screen.getByTestId('btn_delete_set_s1'))
    expect(screen.getByTestId('btn_undo')).toBeInTheDocument()
    expect(screen.getByTestId('snackbar_host')).not.toHaveTextContent('Gewicht und Wdh. eingeben')
    // a later message queues behind the undo option instead of replacing it
    await user.click(screen.getByTestId('done_s2'))
    expect(screen.getByTestId('btn_undo')).toBeInTheDocument()
  })

  it('scrollIntoView_calledOnFocus_whenAvailable', async () => {
    const user = userEvent.setup()
    await showReady({ workouts: [running([set('s1', 'bench', 80, 5)])] })
    await user.click(input('weight_s1')) // jsdom has no scrollIntoView: must not throw
    const fn = vi.fn()
    Element.prototype.scrollIntoView = fn
    try {
      await user.click(input('reps_s1'))
      expect(fn).toHaveBeenCalledWith({ block: 'center' })
      expect(fn.mock.instances[0]).toBe(input('reps_s1'))
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
    }
  })

  it('actionButtons_areButtons_withNames', async () => {
    await showReady({ workouts: [running([set('s1', 'bench', 80, 5)])] })
    expect(screen.getByRole('button', { name: 'Satz löschen' })).toBe(screen.getByTestId('btn_delete_set_s1'))
    expect(screen.getByRole('heading', { level: 1, name: 'Training' })).toBeInTheDocument()
  })

  // ---- done-set edits are committed, not pushed per keystroke ----

  it('doneSet_backspaceToEmpty_neverPushesPrefixes', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    const write = vi.spyOn(repo, 'writeOwnWorkout')
    await user.type(input('weight_s1'), '{Backspace}{Backspace}')
    expect(input('weight_s1')).toHaveValue('')
    await user.type(input('reps_s1'), '{Backspace}{Backspace}') // moving focus blurs weight: it re-syncs
    expect(input('weight_s1')).toHaveValue('80')
    expect(input('reps_s1')).toHaveValue('')
    await user.tab()
    await settle()
    expect(input('reps_s1')).toHaveValue('12')
    expect(screen.getByTestId('done_s1')).toHaveAttribute('aria-pressed', 'true')
    expect((await stored(repo))!.sets[0]).toEqual(set('s1', 'bench', 80, 12, true))
    expect(write).not.toHaveBeenCalled()
  })

  it('doneSet_typeNewValue_commitsOnBlur', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    await user.type(input('weight_s1'), '{Backspace}{Backspace}82,5')
    await settle()
    expect((await stored(repo))!.sets[0].weightKg).toBe(80) // not yet
    await user.tab()
    await waitFor(async () => expect((await stored(repo))!.sets[0]).toEqual(set('s1', 'bench', 82.5, 12, true)))
  })

  it('doneSet_typeNewValue_commitsOnEnter', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    await user.type(input('reps_s1'), '{Backspace}{Backspace}8{Enter}')
    await waitFor(async () => expect((await stored(repo))!.sets[0]).toEqual(set('s1', 'bench', 80, 8, true)))
    expect(input('reps_s1')).toHaveFocus()
  })

  it('doneSet_typeThenTapFinish_commitsBeforeFinish', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    await user.type(input('weight_s1'), '{Backspace}{Backspace}85') // no blur
    expect(input('weight_s1')).toHaveFocus()
    const finish = screen.getByTestId('btn_finish')
    fireEvent.pointerDown(finish) // iOS: tapping a button does not blur the input
    fireEvent.click(finish)
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    const w = (await repo.workoutsNow()).find((x) => x.id === 'run')!
    expect(w.finishedAt).not.toBeNull()
    expect(w.sets[0]).toEqual(set('s1', 'bench', 85, 12, true))
  })

  it('doneSet_typeThenToggleDone_commitsFirst', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    await user.type(input('weight_s1'), '{Backspace}{Backspace}85')
    const tick = screen.getByTestId('done_s1')
    fireEvent.pointerDown(tick)
    fireEvent.click(tick) // unticks
    await waitFor(async () => expect((await stored(repo))!.sets[0]).toEqual(set('s1', 'bench', 85, 12, false)))
  })

  it('doneSet_typeThenVisibilityHidden_commits', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    await user.type(input('weight_s1'), '{Backspace}{Backspace}90')
    const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    vis.mockRestore()
    await waitFor(async () => expect((await stored(repo))!.sets[0].weightKg).toBe(90))
  })

  it('doneSet_typeThenPagehide_commits', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    await user.type(input('reps_s1'), '{Backspace}{Backspace}7')
    act(() => { window.dispatchEvent(new Event('pagehide')) })
    await waitFor(async () => expect((await stored(repo))!.sets[0].reps).toBe(7))
  })

  it('doneSet_partialAtBlur_resyncsToModel', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    await user.type(input('weight_s1'), '{Backspace}{Backspace}')
    await user.type(input('reps_s1'), '{Backspace}{Backspace}0') // reps 0 is invalid for a done set
    await user.tab()
    await settle()
    expect(input('weight_s1')).toHaveValue('80')
    expect(input('reps_s1')).toHaveValue('12')
    expect((await stored(repo))!.sets[0]).toEqual(set('s1', 'bench', 80, 12, true))
  })

  it('undoneSet_stillPushesPerKeystroke', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12, false)])] })
    await user.type(input('weight_s1'), '8') // overwrites the selected prefill, still focused
    await waitFor(async () => expect((await stored(repo))!.sets[0].weightKg).toBe(8))
    await user.keyboard('5')
    await waitFor(async () => expect((await stored(repo))!.sets[0].weightKg).toBe(85))
    expect(input('weight_s1')).toHaveFocus()
  })

  it('doneSet_commitWhileAnotherFieldFocused_isIndependent', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12), set('s2', 'bench', 70, 10)])] })
    await user.type(input('weight_s1'), '{Backspace}{Backspace}82,5')
    await user.type(input('reps_s2'), '{Backspace}{Backspace}6') // moving focus committed weight_s1 only
    await waitFor(async () => expect((await stored(repo))!.sets[0].weightKg).toBe(82.5))
    expect((await stored(repo))!.sets[1].reps).toBe(10)
    await user.tab()
    await waitFor(async () => expect((await stored(repo))!.sets[1]).toEqual(set('s2', 'bench', 70, 6, true)))
  })

  it('modelChange_resyncsTextWhenNotFocused', async () => {
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    act(() => made.at(-1)!.updateSet('s1', { weightKg: 90 }))
    await waitFor(() => expect(input('weight_s1')).toHaveValue('90'))
    await settle()
    expect((await stored(repo))!.sets[0].weightKg).toBe(90)
  })

  it('modelChange_doesNotOverwriteFocusedField', async () => {
    const user = userEvent.setup()
    await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    await user.click(input('weight_s1'))
    act(() => made.at(-1)!.updateSet('s1', { weightKg: 90 }))
    expect(made.at(-1)!.getState().workout!.sets[0].weightKg).toBe(90)
    expect(input('weight_s1')).toHaveValue('80')
    await user.tab() // blur: the field catches up with the model
    expect(input('weight_s1')).toHaveValue('90')
  })

  // ---- undo stays available ----

  it('deleteTwice_undoRestoresBothInOrder', async () => {
    const user = userEvent.setup()
    let t = 0
    const sets = [set('s1', 'bench', 80, 5), set('s2', 'bench', 85, 4), set('s3', 'bench', 90, 3, false)]
    const repo = await showReady({ workouts: [running(sets)], props: { nowMs: () => t } })
    await user.click(screen.getByTestId('btn_delete_set_s1'))
    t = 1000
    await user.click(screen.getByTestId('btn_delete_set_s2'))
    await user.click(screen.getByTestId('btn_undo'))
    expect(await screen.findByTestId('set_row_s2')).toBeInTheDocument()
    expect(screen.getByTestId('btn_undo')).toBeInTheDocument() // s1 can still be restored
    await user.click(screen.getByTestId('btn_undo'))
    expect(await screen.findByTestId('set_row_s1')).toBeInTheDocument()
    await waitFor(async () => expect((await stored(repo))!.sets).toEqual(sets))
    expect(screen.queryByTestId('btn_undo')).toBeNull()
  })

  it('undoSnackbar_reappearsWhileCanUndo', async () => {
    const user = userEvent.setup()
    let t = 0
    await showReady({
      workouts: [running([set('s1', 'bench', 80, 5), set('s2', 'bench', 85, 4)])],
      props: { nowMs: () => t, snackbarMs: 40 },
    })
    await user.click(screen.getByTestId('btn_delete_set_s1'))
    await waitFor(() => expect(screen.queryByTestId('btn_undo')).toBeNull()) // timer expired
    t = 1000
    await user.click(screen.getByTestId('btn_delete_set_s2'))
    expect(screen.getByTestId('btn_undo')).toBeInTheDocument()
    await user.click(screen.getByTestId('btn_undo')) // restores s2, s1 still undoable: shown again
    expect(await screen.findByTestId('set_row_s2')).toBeInTheDocument()
    expect(screen.getByTestId('btn_undo')).toBeInTheDocument()
  })

  it('deleteTapWithin400ms_isIgnored', async () => {
    const user = userEvent.setup()
    let t = 5000
    await showReady({ workouts: [running([set('s1', 'bench', 80, 5), set('s2', 'bench', 85, 4)])], props: { nowMs: () => t } })
    await user.click(screen.getByTestId('btn_delete_set_s1'))
    t = 5399
    await user.click(screen.getByTestId('btn_delete_set_s2'))
    expect(screen.getByTestId('set_row_s2')).toBeInTheDocument()
    t = 5400
    await user.click(screen.getByTestId('btn_delete_set_s2'))
    expect(screen.queryByTestId('set_row_s2')).toBeNull()
  })

  it('undoSnackbar_hidesWhenExerciseRemovedAfterDelete', async () => {
    const user = userEvent.setup()
    await showReady({ workouts: [running([set('s1', 'bench', 80, 5, false), set('s2', 'bench', 85, 4, false)])] })
    await user.click(screen.getByTestId('btn_delete_set_s1'))
    expect(screen.getByTestId('btn_undo')).toBeInTheDocument()
    await user.click(screen.getByTestId('btn_remove_exercise_bench')) // controller drops its undo entries
    await waitFor(() => expect(screen.queryByTestId('btn_undo')).toBeNull())
  })

  // ---- unmount and pointerdown flush ----

  const typeDirty = async (user: ReturnType<typeof userEvent.setup>, id = 'weight_s1') => {
    await user.type(input(id), '{Backspace}{Backspace}85') // still focused, not committed
    expect(input(id)).toHaveFocus()
  }
  const back = () => fireEvent.click(screen.getByTestId('nav_back')) // no focus change, like a browser back

  it('doneSet_typeThenBrowserBack_commitsBeforeUnmount', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    await typeDirty(user)
    back()
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    await settle()
    expect((await stored(repo))!.sets[0]).toEqual(set('s1', 'bench', 85, 12, true))
  })

  it('doneSet_typeThenUnmount_commitsBeforeControllerDispose', async () => {
    const user = userEvent.setup()
    const order: string[] = []
    const realUpdate = WorkoutController.prototype.updateSet
    const realDispose = WorkoutController.prototype.dispose
    vi.spyOn(WorkoutController.prototype, 'updateSet').mockImplementation(function (this: WorkoutController, id, patch) { order.push('updateSet'); return realUpdate.call(this, id, patch) })
    vi.spyOn(WorkoutController.prototype, 'dispose').mockImplementation(function (this: WorkoutController) { order.push('dispose'); return realDispose.call(this) })
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    await typeDirty(user)
    order.length = 0
    back()
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    expect(order).toEqual(['updateSet', 'dispose'])
    await settle()
    expect((await stored(repo))!.sets[0].weightKg).toBe(85)
  })

  it('unmountWithNothingDirty_writesNothing', async () => {
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    const write = vi.spyOn(repo, 'writeOwnWorkout')
    back()
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    await settle()
    expect(write).not.toHaveBeenCalled()
  })

  it('unmountAfterSetDeleted_isNoop', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12), set('s2', 'bench', 70, 10)])] })
    await typeDirty(user)
    act(() => made.at(-1)!.deleteSet('s1')) // row disappears while its edit is pending
    back()
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    await settle()
    expect((await stored(repo))!.sets).toEqual([set('s2', 'bench', 70, 10, true)])
  })

  it('strictMode_unmountRemount_noSpuriousWrite', async () => {
    const repo = new FitnessRepository(new FitnessDb('wk-' + Math.random()))
    const write = vi.spyOn(repo, 'writeOwnWorkout')
    await showReady({ repo, strict: true, workouts: [running([set('s1', 'bench', 80, 12)])] })
    await settle()
    expect(write).not.toHaveBeenCalled()
    expect(input('weight_s1')).toHaveValue('80')
  })

  it('unmountAfterFinish_doesNotWrite', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    const write = vi.spyOn(repo, 'writeOwnWorkout')
    await typeDirty(user)
    const finish = screen.getByTestId('btn_finish')
    fireEvent.pointerDown(finish)
    fireEvent.click(finish)
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    await settle()
    const calls = write.mock.calls.length
    expect(write.mock.calls.at(-1)![2]!.finishedAt).not.toBeNull()
    expect((await stored(repo))!.sets[0].weightKg).toBe(85)
    await settle()
    expect(write.mock.calls.length).toBe(calls)
  })

  it('pointerdownOnNonInteractiveArea_doesNotFlush', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    await typeDirty(user)
    fireEvent.pointerDown(screen.getByRole('heading', { level: 1 }))
    fireEvent.pointerDown(screen.getByTestId('exercise_card_bench'))
    await settle()
    expect((await stored(repo))!.sets[0].weightKg).toBe(80)
  })

  it('pointerdownInsideFocusedInput_doesNotFlush', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    await typeDirty(user)
    fireEvent.pointerDown(input('weight_s1'))
    await settle()
    expect((await stored(repo))!.sets[0].weightKg).toBe(80)
  })

  it('pointerdownOnButton_flushes', async () => {
    const user = userEvent.setup()
    const repo = await showReady({ workouts: [running([set('s1', 'bench', 80, 12)])] })
    await typeDirty(user)
    fireEvent.pointerDown(screen.getByTestId('btn_add_exercise'))
    await waitFor(async () => expect((await stored(repo))!.sets[0].weightKg).toBe(85))
  })
})
