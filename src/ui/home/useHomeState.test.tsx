import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { FitnessDb } from '../../data/db'
import { FitnessRepository } from '../../data/repository'
import { RepoProvider } from '../../app/RepoContext'
import { useHomeState } from './useHomeState'

const T0 = '2026-11-14T10:00:00.000Z'
const quick = (id: string, date: string) => ({
  id, date, startedAt: T0, finishedAt: T0, exerciseOrder: [], sets: [], quick: { groups: ['CHEST' as const], note: null }, updatedAt: T0,
})

describe('useHomeState', () => {
  it('dateChange_recomputesCardsWithoutDbWrite', async () => {
    const repo = new FitnessRepository(new FitnessDb('hs-' + Math.random()))
    await repo.saveWorkout(quick('q1', '2026-11-14'))
    await repo.saveWorkout(quick('q2', '2026-11-15'))
    let now = new Date(2026, 10, 15, 12, 0) // Sunday
    const wrapper = ({ children }: { children: ReactNode }) => <RepoProvider repository={repo}>{children}</RepoProvider>
    const { result } = renderHook(() => useHomeState(() => now), { wrapper })
    expect(result.current).toBeNull()
    await waitFor(() => expect(result.current).not.toBeNull())
    const chest = () => result.current!.cards.find((c) => c.group === 'CHEST')!
    expect(chest().state.kind).toBe('done')
    expect(chest().daysThisWeek).toBe(2)

    const write = vi.spyOn(repo, 'saveWorkout')
    now = new Date(2026, 10, 16, 0, 5) // Monday
    act(() => { window.dispatchEvent(new Event('focus')) })
    await waitFor(() => expect(chest().daysThisWeek).toBe(0))
    expect(chest().state.kind).not.toBe('done')
    expect(write).not.toHaveBeenCalled()
  })
})
