import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushAll, registerFlush } from '../app/flushRegistry'
import { RepoProvider } from '../app/RepoContext'
import { FitnessDb } from '../data/db'
import { FitnessRepository } from '../data/repository'
import type { Exercise, Workout } from '../domain/model'
import WorkoutScreen from '../ui/workout/WorkoutScreen'
import { WorkoutController } from '../ui/workout/workoutController'
import { UpdateBanner } from './UpdateBanner'
import type { SwHandlers } from './registerSw'

const T0 = '2026-11-12T10:00:00.000Z'
const bench: Exercise = { id: 'bench', name: 'Bankdrücken', group: 'CHEST', kind: 'WEIGHT_REPS', archived: false, updatedAt: T0 }
const running: Workout = {
  id: 'run', date: '2026-11-12', startedAt: T0, finishedAt: null, exerciseOrder: ['bench'],
  sets: [{ id: 's1', exerciseId: 'bench', weightKg: 80, reps: 12, done: true }], quick: null, updatedAt: T0,
}

afterEach(() => vi.restoreAllMocks())

async function setup(withScreen = true) {
  const repo = new FitnessRepository(new FitnessDb('uf-' + Math.random()))
  await repo.saveExercises([bench])
  await repo.saveWorkout(running)
  const made: WorkoutController[] = []
  const calls: string[] = []
  let handlers!: SwHandlers
  const updateSW = vi.fn(async () => { calls.push('updateSW') })
  const register = (h: SwHandlers) => { handlers = h; return updateSW }
  const ui = (screen: boolean) => (
    <RepoProvider repository={repo}>
      <UpdateBanner register={register as never} />
      {screen && (
        <MemoryRouter initialEntries={['/training']}>
          <Routes><Route path="/training" element={<WorkoutScreen now={() => new Date(2026, 10, 12, 12, 0)}
            controllerFactory={(r, o) => { const c = new WorkoutController(r, o); made.push(c); return c }} />} /></Routes>
        </MemoryRouter>
      )}
    </RepoProvider>
  )
  const r = render(ui(withScreen))
  if (withScreen) await waitFor(() => expect(screen.getByTestId('btn_finish')).toBeEnabled())
  return { repo, made, calls, updateSW, handlers: () => handlers, r, ui }
}

describe('UpdateBanner flush', () => {
  it('updateBanner_tap_flushesPendingEditsBeforeUpdateSW', async () => {
    const user = userEvent.setup()
    const t = await setup()
    const weight = screen.getByTestId('weight_s1') as HTMLInputElement
    await user.type(weight, '{Backspace}{Backspace}85') // typed, NOT blurred
    expect(weight).toHaveFocus()
    expect((await t.repo.workoutsNow())[0].sets[0].weightKg).toBe(80)
    act(() => t.handlers().onNeedRefresh())
    let storedAtUpdate: number | null | undefined
    t.updateSW.mockImplementation(async () => {
      storedAtUpdate = (await t.repo.workoutsNow()).find((w) => w.id === 'run')!.sets[0].weightKg
      t.calls.push('updateSW')
    })
    await user.click(screen.getByTestId('btn_update_reload'))
    await waitFor(() => expect(t.updateSW).toHaveBeenCalledWith(true))
    expect(storedAtUpdate).toBe(85) // already persisted when updateSW ran
  })

  it('updateBanner_tap_busyState_andDoubleTapUpdatesOnce', async () => {
    const t = await setup(false)
    act(() => t.handlers().onNeedRefresh())
    let release!: () => void
    const off = registerFlush(() => new Promise<void>((r) => { release = r }))
    const btn = screen.getByTestId('btn_update_reload')
    act(() => { btn.click(); btn.click() }) // synchronous double tap
    expect(btn).toBeDisabled()
    expect(btn).toHaveAttribute('aria-busy', 'true')
    expect(btn).toHaveTextContent('Aktualisiere …')
    expect(t.updateSW).not.toHaveBeenCalled() // still flushing
    await act(async () => { release() })
    await waitFor(() => expect(t.updateSW).toHaveBeenCalledTimes(1))
    off()
  })

  it('updateBanner_flushTimeout_stillUpdates', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const t = await setup(false)
      act(() => t.handlers().onNeedRefresh())
      const off = registerFlush(() => new Promise<void>(() => {}))
      act(() => { screen.getByTestId('btn_update_reload').click() })
      expect(t.updateSW).not.toHaveBeenCalled()
      await act(async () => { await vi.advanceTimersByTimeAsync(3001) })
      expect(t.updateSW).toHaveBeenCalledTimes(1)
      off()
    } finally { vi.useRealTimers() }
  })

  it('editorShell_registersAndUnregistersFlush', async () => {
    const t = await setup()
    const idle = vi.spyOn(t.made[0], 'idle')
    await flushAll()
    expect(idle).toHaveBeenCalled()
    idle.mockClear()
    t.r.rerender(t.ui(false)) // screen unmounts
    await flushAll()
    expect(idle).not.toHaveBeenCalled()
  })
})
