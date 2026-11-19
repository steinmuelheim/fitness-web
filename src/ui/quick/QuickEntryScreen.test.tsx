import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RepoProvider } from '../../app/RepoContext'
import { FitnessDb } from '../../data/db'
import { FitnessRepository } from '../../data/repository'
import { anyTrainingDays, trainedDays } from '../../domain/counting'
import { defaultSettings, type Exercise, type MuscleGroup, type Workout } from '../../domain/model'
import { bestsByWeight } from '../../domain/records'
import { weekCards } from '../../domain/weekStatus'
import HomeScreen from '../home/HomeScreen'
import QuickEntryScreen from './QuickEntryScreen'
import { QuickEntryController } from './quickEntry'

const T0 = '2026-11-05T10:00:00.000Z'
const NOW = () => new Date(2026, 10, 12, 12, 34, 56) // Thursday 2026-11-12
const NOON = (d: string) => { const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day, 12, 0).toISOString() }
const bench: Exercise = { id: 'bench', name: 'Bankdrücken', group: 'CHEST', kind: 'WEIGHT_REPS', archived: false, updatedAt: T0 }
const exMap = new Map([[bench.id, bench]])
const quickWk = (id: string, date: string, groups: MuscleGroup[], note: string | null = null, at = T0): Workout =>
  ({ id, date, startedAt: at, finishedAt: at, exerciseOrder: [], sets: [], quick: { groups, note }, updatedAt: T0 })
const normal = (id: string, finished: boolean, quick = false): Workout => ({
  id, date: '2026-11-10', startedAt: T0, finishedAt: finished ? '2026-11-10T11:00:00.000Z' : null, exerciseOrder: ['bench'],
  sets: [{ id: 's1', exerciseId: 'bench', weightKg: 80, reps: 5, done: true }],
  quick: quick ? { groups: ['CHEST'], note: null } : null, updatedAt: T0,
})

function Loc() { return <output data-testid="loc">{useLocation().pathname}</output> }
const newRepo = async (workouts: Workout[] = []) => {
  const repo = new FitnessRepository(new FitnessDb('quick-' + Math.random()))
  await repo.saveExercises([bench])
  for (const w of workouts) await repo.saveWorkout(w)
  return repo
}
async function show(repo: FitnessRepository, path = '/schnell', ids: string[] = ['n1', 'n2', 'n3']) {
  let n = 0
  render(
    <RepoProvider repository={repo}>
      <MemoryRouter initialEntries={['/', path]} initialIndex={1}>
        <Routes>
          <Route path="/schnell" element={<QuickEntryScreen now={NOW} newId={() => ids[n++]} />} />
          <Route path="/schnell/:id" element={<QuickEntryScreen now={NOW} newId={() => ids[n++]} />} />
          <Route path="/" element={<p>HOME</p>} />
        </Routes>
        <Loc />
      </MemoryRouter>
    </RepoProvider>,
  )
  await waitFor(() => expect(screen.queryByTestId('quick_not_found') !== null || !(screen.getByTestId('quick_date') as HTMLInputElement).disabled).toBe(true))
}
const all = async (repo: FitnessRepository) => repo.workoutsNow()
const chip = (g: string) => screen.getByTestId('chip_' + g)
const save = () => screen.getByTestId('btn_quick_save')
const setDate = (v: string) => fireEvent.change(screen.getByTestId('quick_date'), { target: { value: v } })
afterEach(() => { vi.restoreAllMocks() })

describe('QuickEntryScreen', () => {
  it('saveDisabled_withoutGroup', async () => {
    await show(await newRepo())
    expect(save()).toBeDisabled()
    await userEvent.click(chip('LEGS'))
    expect(save()).toBeEnabled()
    await userEvent.click(chip('LEGS'))
    expect(save()).toBeDisabled()
  })

  it('saveWithLegsAndAbs_countsBothGroupsForTheDay', async () => {
    const repo = await newRepo()
    await show(repo)
    await userEvent.click(chip('ABS'))
    await userEvent.click(chip('LEGS'))
    await userEvent.click(save())
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    const list = await all(repo)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id: 'n1', date: '2026-11-12', exerciseOrder: [], sets: [], quick: { groups: ['LEGS', 'ABS'], note: null } })
    const days = trainedDays(list, exMap, 3)
    expect(days.get('LEGS')).toEqual(new Set(['2026-11-12']))
    expect(days.get('ABS')).toEqual(new Set(['2026-11-12']))
    const cards = weekCards('2026-11-12', list, exMap, defaultSettings())
    expect(cards.find(c => c.group === 'LEGS')!.daysThisWeek).toBe(1)
    expect(cards.find(c => c.group === 'ABS')!.daysThisWeek).toBe(1)
    expect(anyTrainingDays(list)).toEqual(new Set(['2026-11-12']))
  })

  it('quickEntry_createsNoRecord', async () => {
    const repo = await newRepo()
    await show(repo)
    await userEvent.click(chip('CHEST'))
    await userEvent.click(save())
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    expect(bestsByWeight(bench, await all(repo))).toEqual([])
  })

  it('quickEntry_isFinished_soHomeShowsNoResumeButton', async () => {
    const repo = await newRepo()
    await show(repo)
    await userEvent.click(chip('CHEST'))
    await userEvent.click(save())
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    expect((await all(repo))[0].finishedAt).not.toBeNull()
    expect(await repo.runningWorkout()).toBeNull()
    render(<RepoProvider repository={repo}><MemoryRouter><HomeScreen nowFn={NOW} /></MemoryRouter></RepoProvider>)
    await screen.findAllByTestId('btn_start')
    expect(screen.queryByText(/Training fortsetzen/)).toBeNull()
  })

  it('noteBlank_savedAsNull', async () => {
    const repo = await newRepo()
    await show(repo)
    await userEvent.click(chip('CHEST'))
    await userEvent.type(screen.getByTestId('quick_note'), '   ')
    await userEvent.click(save())
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    expect((await all(repo))[0].quick!.note).toBeNull()
  })

  it('noteTrimmed', async () => {
    const repo = await newRepo()
    await show(repo)
    await userEvent.click(chip('CHEST'))
    await userEvent.type(screen.getByTestId('quick_note'), '  YouTube Beine  ')
    await userEvent.click(save())
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    expect((await all(repo))[0].quick!.note).toBe('YouTube Beine')
  })

  it('futureDate_isClampedToToday', async () => {
    const repo = await newRepo()
    await show(repo)
    expect(screen.getByTestId('quick_date')).toHaveAttribute('max', '2026-11-12')
    setDate('2026-12-24')
    expect(screen.getByTestId('quick_date')).toHaveValue('2026-11-12')
    await userEvent.click(chip('CHEST'))
    await userEvent.click(save())
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    expect((await all(repo))[0].date).toBe('2026-11-12')
  })

  it('dateToday_usesNowAsStartedAt', async () => {
    const repo = await newRepo()
    await show(repo)
    expect(screen.getByTestId('quick_date')).toHaveValue('2026-11-12')
    await userEvent.click(chip('CHEST'))
    await userEvent.click(save())
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    const [w] = await all(repo)
    expect(w.startedAt).toBe(NOW().toISOString())
    expect(w.finishedAt).toBe(w.startedAt)
  })

  it('pastDate_usesNoonLocal_andFinishedAtEqualsStartedAt', async () => {
    const repo = await newRepo()
    await show(repo)
    setDate('2026-11-10')
    await userEvent.click(chip('CHEST'))
    await userEvent.click(save())
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    const [w] = await all(repo)
    expect(w.date).toBe('2026-11-10')
    expect(w.startedAt).toBe(NOON('2026-11-10'))
    expect(w.finishedAt).toBe(NOON('2026-11-10'))
  })

  it('editMode_prefillsAndOverwritesSameId', async () => {
    const repo = await newRepo([quickWk('q1', '2026-11-10', ['LEGS', 'CHEST'], 'alt', NOON('2026-11-10'))])
    await show(repo, '/schnell/q1')
    expect(chip('CHEST')).toHaveAttribute('aria-pressed', 'true')
    expect(chip('LEGS')).toHaveAttribute('aria-pressed', 'true')
    expect(chip('ABS')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('quick_note')).toHaveValue('alt')
    expect(screen.getByTestId('quick_date')).toHaveValue('2026-11-10')
    await userEvent.click(chip('CHEST'))
    await userEvent.click(chip('ABS'))
    await userEvent.clear(screen.getByTestId('quick_note'))
    await userEvent.type(screen.getByTestId('quick_note'), 'neu')
    await userEvent.click(save())
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    const list = await all(repo)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id: 'q1', quick: { groups: ['LEGS', 'ABS'], note: 'neu' } })
  })

  it('editMode_unchangedDate_keepsStartedAt', async () => {
    const at = '2026-11-10T08:15:00.000Z'
    const repo = await newRepo([quickWk('q1', '2026-11-10', ['LEGS'], null, at)])
    await show(repo, '/schnell/q1')
    await userEvent.click(chip('ABS'))
    await userEvent.click(save())
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    const [w] = await all(repo)
    expect(w.startedAt).toBe(at)
    expect(w.finishedAt).toBe(at)
  })

  it('editMode_changedDate_recomputesStartedAt', async () => {
    const repo = await newRepo([quickWk('q1', '2026-11-10', ['LEGS'], null, '2026-11-10T08:15:00.000Z')])
    await show(repo, '/schnell/q1')
    setDate('2026-11-09')
    await userEvent.click(save())
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    let [w] = await all(repo)
    expect(w).toMatchObject({ date: '2026-11-09', startedAt: NOON('2026-11-09'), finishedAt: NOON('2026-11-09') })
    // and to today: now
    const repo2 = await newRepo([quickWk('q2', '2026-11-10', ['LEGS'], null, '2026-11-10T08:15:00.000Z')])
    const ctl = new QuickEntryController(repo2, { editId: 'q2', now: NOW })
    await ctl.init()
    ctl.setDate('2026-11-12')
    expect(await ctl.save()).toBe('saved');
    [w] = await all(repo2)
    expect(w).toMatchObject({ date: '2026-11-12', startedAt: NOW().toISOString(), finishedAt: NOW().toISOString() })
  })

  it('editNormalWorkout_neverOverwritten', async () => {
    const orig = normal('w1', true)
    const repo = await newRepo([orig])
    const before = await all(repo)
    await show(repo, '/schnell/w1')
    expect(await screen.findByText('Eintrag nicht gefunden')).toBeInTheDocument()
    expect(save()).toBeDisabled()
    const ctl = new QuickEntryController(repo, { editId: 'w1', now: NOW })
    await ctl.init()
    ctl.toggle('LEGS')
    expect(await ctl.save()).toBe('blocked')
    expect(await all(repo)).toEqual(before)
    expect(before[0].sets).toHaveLength(1)
  })

  it('editMissingId_savesNothing', async () => {
    const repo = await newRepo()
    await show(repo, '/schnell/nope')
    expect(await screen.findByText('Eintrag nicht gefunden')).toBeInTheDocument()
    expect(save()).toBeDisabled()
    const ctl = new QuickEntryController(repo, { editId: 'nope', now: NOW })
    await ctl.init()
    ctl.toggle('LEGS')
    expect(await ctl.save()).toBe('blocked')
    expect(await all(repo)).toEqual([])
  })

  it('editRunningWorkout_isNotFound', async () => {
    const run = normal('r1', false, true)
    const repo = await newRepo([run])
    await show(repo, '/schnell/r1')
    expect(await screen.findByText('Eintrag nicht gefunden')).toBeInTheDocument()
    expect(save()).toBeDisabled()
    expect((await all(repo))[0].finishedAt).toBeNull()
  })

  it('cancel_savesNothing', async () => {
    const repo = await newRepo()
    await show(repo)
    await userEvent.click(chip('CHEST'))
    await userEvent.click(screen.getByTestId('btn_quick_cancel'))
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    expect(await all(repo)).toEqual([])
  })

  it('doubleTapSave_createsOneEntry', async () => {
    const repo = await newRepo()
    await show(repo)
    await userEvent.click(chip('CHEST'))
    fireEvent.click(save())
    fireEvent.click(save())
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    expect(await all(repo)).toHaveLength(1)
    const ctl = new QuickEntryController(repo, { now: NOW, newId: () => 'x' + Math.random() })
    ctl.toggle('LEGS')
    const [a, b] = await Promise.all([ctl.save(), ctl.save()])
    expect([a, b].sort()).toEqual(['blocked', 'saved'])
    expect(await all(repo)).toHaveLength(2)
  })

  it('quickLegsYesterday_showsPauseAndNoRestDay', async () => {
    const repo = await newRepo()
    await show(repo)
    setDate('2026-11-11')
    await userEvent.click(chip('LEGS'))
    await userEvent.click(save())
    await waitFor(() => expect(screen.getByText('HOME')).toBeInTheDocument())
    const list = await all(repo)
    const card = weekCards('2026-11-12', list, exMap, defaultSettings()).find(c => c.group === 'LEGS')!
    expect(card.state).toEqual({ kind: 'pause', resumeOn: '2026-11-13' })
    expect(anyTrainingDays(list).has('2026-11-11')).toBe(true)
  })

  it('chipsAreGroupedUnderThreeHeadings', async () => {
    await show(await newRepo())
    expect(screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)).toEqual(['Push', 'Pull', 'Beine & Core'])
    expect(screen.getAllByTestId(/^chip_/)).toHaveLength(9)
    const legs = screen.getByRole('region', { name: 'Beine & Core' })
    expect(within(legs).getAllByRole('button').map(b => b.textContent)).toEqual(['Beine', 'Waden', 'Bauch'])
    expect(within(screen.getByRole('region', { name: 'Push' })).getByTestId('chip_TRICEPS')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Pull' })).getByTestId('chip_NECK')).toBeInTheDocument()
  })

  it('chipsAreAtLeast48px', () => {
    const css = readFileSync(resolve(__dirname, 'quick.css'), 'utf8')
    const m = /\.quick-chip\s*\{([^}]*)\}/.exec(css)!
    expect(Number(/min-height:\s*(\d+)px/.exec(m[1])![1])).toBeGreaterThanOrEqual(48)
    expect(Number(/min-width:\s*(\d+)px/.exec(m[1])![1])).toBeGreaterThanOrEqual(48)
  })

  it('labelsAndAriaPressed', async () => {
    await show(await newRepo())
    expect(screen.getByLabelText('Datum')).toBe(screen.getByTestId('quick_date'))
    expect(screen.getByLabelText('Name oder Notiz')).toBe(screen.getByTestId('quick_note'))
    expect(screen.getByTestId('quick_note')).toHaveAttribute('placeholder', 'Name oder Notiz, z. B. YouTube Beinprogramm')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Training als erledigt eintragen')
    expect(chip('BACK')).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(chip('BACK'))
    expect(chip('BACK')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Rücken' })).toBe(chip('BACK'))
  })

  it('entryDeletedWhileEditing_isNotResurrected', async () => {
    const repo = await newRepo([quickWk('q1', '2026-11-10', ['LEGS'])])
    await show(repo, '/schnell/q1')
    await repo.deleteWorkout('q1')
    await userEvent.click(chip('ABS'))
    await userEvent.click(save())
    expect(await screen.findByText('Eintrag nicht gefunden')).toBeInTheDocument()
    expect(await all(repo)).toEqual([])
    expect(screen.queryByText('HOME')).toBeNull()
    expect(save()).toBeDisabled()
  })

  it('quickEntryEdit_usesCas', async () => {
    const name = 'quick-' + Math.random()
    const repo = new FitnessRepository(new FitnessDb(name))
    await repo.saveWorkout(quickWk('q1', '2026-11-10', ['LEGS'], 'alt'))
    const loadedStamp = (await all(repo))[0].updatedAt
    await show(repo, '/schnell/q1')
    // after the form was opened another device's newer edit arrives via sync (own connection)
    const sync = new FitnessRepository(new FitnessDb(name))
    const snapshot = await sync.syncSnapshot()
    const newer = { ...quickWk('q1', '2026-11-10', ['BACK'], 'vom Handy'), updatedAt: '2099-01-01T00:00:00.000Z' } // newer than the local copy
    await sync.applySyncResult(snapshot, { ...snapshot, workouts: [newer] })
    const write = vi.spyOn(repo, 'writeOwnWorkout')
    await userEvent.click(chip('ABS'))
    await userEvent.click(save())
    expect(await screen.findByTestId('quick_conflict'))
      .toHaveTextContent('Dieser Eintrag wurde in einem anderen Tab oder durch den Abgleich geändert. Bitte neu öffnen.')
    expect(write).toHaveBeenCalledWith('q1', 'finished', expect.anything(), loadedStamp) // the stamp loaded by init()
    expect(await write.mock.results[0].value).toEqual({ status: 'mismatch', reason: 'stamp' })
    expect(await all(repo)).toEqual([newer])
    expect(screen.queryByText('HOME')).toBeNull()
    expect(save()).toBeDisabled()
  })

  it('quickEdit_noChange_writesNothing', async () => {
    const repo = await newRepo([quickWk('q1', '2026-11-10', ['LEGS', 'ABS'], 'Park')])
    const before = await all(repo)
    const write = vi.spyOn(repo, 'writeOwnWorkout')
    const save = vi.spyOn(repo, 'saveWorkout')
    const ctl = new QuickEntryController(repo, { editId: 'q1', now: NOW })
    await ctl.init()
    ctl.toggle('ABS'); ctl.toggle('ABS') // net zero
    ctl.setNote('Park  ') // trims to the same note
    ctl.setDate('2026-11-10')
    expect(await ctl.save()).toBe('saved')
    expect(write).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    expect(await all(repo)).toEqual(before)
    // a real change still writes
    const ctl2 = new QuickEntryController(repo, { editId: 'q1', now: NOW })
    await ctl2.init()
    ctl2.setNote('Wald')
    expect(await ctl2.save()).toBe('saved')
    expect(write).toHaveBeenCalledTimes(1)
    expect((await all(repo))[0].quick).toEqual({ groups: ['LEGS', 'ABS'], note: 'Wald' })
  })

  it('quickNote_isLimitedTo500', async () => {
    const repo = await newRepo()
    await show(repo)
    expect(screen.getByTestId('quick_note')).toHaveAttribute('maxlength', '500')
    const ctl = new QuickEntryController(repo, { now: NOW, newId: () => 'long' })
    ctl.toggle('LEGS')
    ctl.setNote('x'.repeat(600))
    expect(ctl.getState().note).toHaveLength(500)
    expect(await ctl.save()).toBe('saved')
    expect((await all(repo)).find((w) => w.id === 'long')!.quick!.note).toBe('x'.repeat(500))
  })
})
