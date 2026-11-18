import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FitnessDb } from '../data/db'
import { FitnessRepository } from '../data/repository'
import { RepoProvider, useRepo } from './RepoContext'
import { useExercises, useLiveData } from './useLiveData'

type Sub = { cb: (v: number) => void; err: (e: unknown) => void; unsub: ReturnType<typeof vi.fn> }

describe('useLiveData', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  function fake() {
    const subs: Sub[] = []
    const subscribe = (cb: (v: number) => void, err: (e: unknown) => void) => {
      const s: Sub = { cb, err, unsub: vi.fn() }
      subs.push(s)
      return s.unsub as unknown as () => void
    }
    return { subs, subscribe }
  }

  it('liveData_resubscribesAfterError_andReportsError', () => {
    const f = fake()
    const { result } = renderHook(() => useLiveData<number>(f.subscribe, { retryDelayMs: 1000 }))
    act(() => { f.subs[0].cb(1) })
    expect(result.current).toMatchObject({ data: 1, ready: true, error: null })
    act(() => { f.subs[0].err(new Error('boom')) })
    expect((result.current.error as Error).message).toBe('boom')
    expect(result.current.data).toBe(1)
    expect(f.subs).toHaveLength(1)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(f.subs).toHaveLength(2)
    expect(f.subs[0].unsub).toHaveBeenCalled()
    act(() => { f.subs[1].cb(2) })
    expect(result.current).toMatchObject({ data: 2, ready: true, error: null })
  })

  it('liveData_givesUpAfterMaxAttempts_staysInError', () => {
    const f = fake()
    const { result } = renderHook(() => useLiveData<number>(f.subscribe, { retryDelayMs: 10, maxAttempts: 5 }))
    for (let i = 0; i < 6; i++) {
      act(() => { f.subs[i].err(new Error('x' + i)) })
      act(() => { vi.advanceTimersByTime(10) })
    }
    expect(f.subs).toHaveLength(6) // 1 initial + 5 retries
    act(() => { vi.advanceTimersByTime(100_000) })
    expect(f.subs).toHaveLength(6)
    expect(result.current.error).toBeTruthy()
    expect(result.current.ready).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('liveData_unsubscribesOnUnmount', () => {
    const f = fake()
    const { unmount } = renderHook(() => useLiveData<number>(f.subscribe))
    act(() => { f.subs[0].err(new Error('e')) })
    unmount()
    expect(vi.getTimerCount()).toBe(0)
    const g = fake()
    const r2 = renderHook(() => useLiveData<number>(g.subscribe))
    r2.unmount()
    expect(g.subs[0].unsub).toHaveBeenCalledTimes(1)
  })

  it('useExercises_readsFromRepository', async () => {
    vi.useRealTimers()
    const db = new FitnessDb('live-' + Math.random())
    const repo = new FitnessRepository(db)
    const wrapper = ({ children }: { children: ReactNode }) => <RepoProvider repository={repo}>{children}</RepoProvider>
    const { result } = renderHook(() => useExercises(), { wrapper })
    await vi.waitFor(() => expect(result.current.ready).toBe(true))
    expect(result.current.data).toEqual([])
    db.close()
  })

  it('repoProvider_usesInjectedRepository', () => {
    const repo = new FitnessRepository(new FitnessDb('inj-' + Math.random()))
    const wrapper = ({ children }: { children: ReactNode }) => <RepoProvider repository={repo}>{children}</RepoProvider>
    const { result } = renderHook(() => useRepo(), { wrapper })
    expect(result.current).toBe(repo)
  })
})
