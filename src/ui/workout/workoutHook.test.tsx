import { render, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RepoProvider } from '../../app/RepoContext'
import { FitnessDb } from '../../data/db'
import { FitnessRepository } from '../../data/repository'
import type { Exercise, LoggedSet, Workout } from '../../domain/model'
import { useWorkoutController } from './useWorkoutController'
import { WorkoutController } from './workoutController'

const T0 = '2026-11-12T10:00:00.000Z'
const ex = (id: string): Exercise => ({ id, name: id, group: 'CHEST', kind: 'WEIGHT_REPS', archived: false, updatedAt: T0 })
const set = (id: string, e: string, done: boolean): LoggedSet => ({ id, exerciseId: e, weightKg: 50, reps: 5, done })
const finished: Workout = {
  id: 'fin', date: '2026-11-05', startedAt: T0, finishedAt: '2026-11-05T11:00:00.000Z', quick: null, updatedAt: T0,
  exerciseOrder: ['a', 'b'], sets: [set('s1', 'a', true), set('s2', 'a', false), set('s3', 'b', false)],
}

function Probe({ workoutId, made }: { workoutId?: string; made: WorkoutController[] }) {
  const { state } = useWorkoutController({
    workoutId, now: () => new Date(2026, 10, 12, 12, 0),
    controllerFactory: (repo, o) => { const c = new WorkoutController(repo, o); made.push(c); return c },
  })
  return <p data-testid="status">{state.status}</p>
}

async function mount(workoutId: string | undefined, strict: boolean) {
  const repo = new FitnessRepository(new FitnessDb('hook-' + Math.random()))
  await repo.saveExercises([ex('a'), ex('b')])
  await repo.saveWorkout(finished)
  const made: WorkoutController[] = []
  const tree = (
    <RepoProvider repository={repo}>
      <MemoryRouter><Probe workoutId={workoutId} made={made} /></MemoryRouter>
    </RepoProvider>
  )
  const view = render(strict ? <StrictMode>{tree}</StrictMode> : tree)
  await waitFor(() => expect(screen.getByTestId('status')).toHaveTextContent('ready'))
  return { repo, made, ...view }
}
afterEach(() => { vi.restoreAllMocks() })

describe('useWorkoutController', () => {
  it('strictMode_doubleMount_createsOneRunningWorkout_andNoEditCleanup', async () => {
    const live = await mount(undefined, true)
    expect(live.made).toHaveLength(2)
    expect(live.made[0].getState().closedReason).toBe('disposed')
    expect(live.made[1].getState().status).toBe('ready')
    await live.made[1].idle()
    const running = (await live.repo.workoutsNow()).filter((w) => w.finishedAt === null)
    expect(running).toHaveLength(1)
    live.unmount()
    expect(live.made[1].getState().closedReason).toBe('disposed')
    expect(await live.repo.runningWorkout()).not.toBeNull() // dispose keeps the running workout
    document.body.innerHTML = ''

    const edit = await mount('fin', true)
    expect(edit.made).toHaveLength(2)
    await edit.made[1].idle()
    edit.unmount()
    await edit.made[1].idle()
    const after = (await edit.repo.workoutsNow()).find((w) => w.id === 'fin')!
    expect(after.sets.map((s) => s.id)).toEqual(['s1', 's2', 's3']) // no leave() cleanup on dispose
    expect(after.exerciseOrder).toEqual(['a', 'b'])
  })

  it('editMode_pagehide_callsLeaveOnce', async () => {
    const leave = vi.spyOn(WorkoutController.prototype, 'leave')
    const { repo, made } = await mount('fin', false)
    expect(leave).not.toHaveBeenCalled()
    made[0].toggleDone('s2'); made[0].toggleDone('s2') // touched, so the cleanup is due
    window.dispatchEvent(new Event('pagehide'))
    expect(leave).toHaveBeenCalledTimes(1)
    await made[0].idle()
    const w = (await repo.workoutsNow()).find((x) => x.id === 'fin')!
    expect(w.sets.map((s) => s.id)).toEqual(['s1'])
    expect(w.exerciseOrder).toEqual(['a'])
  })

  it('livePagehide_doesNotCallLeave', async () => {
    const leave = vi.spyOn(WorkoutController.prototype, 'leave')
    await mount(undefined, false)
    window.dispatchEvent(new Event('pagehide'))
    expect(leave).not.toHaveBeenCalled()
  })

  it('pagehideListener_isRemovedOnUnmount', async () => {
    const leave = vi.spyOn(WorkoutController.prototype, 'leave')
    const { unmount } = await mount('fin', false)
    unmount()
    window.dispatchEvent(new Event('pagehide'))
    expect(leave).not.toHaveBeenCalled()
  })
})
