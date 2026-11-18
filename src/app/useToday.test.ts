import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useToday } from './useToday'

function setVisibility(v: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('useToday', () => {
  let now = new Date(2026, 10, 18, 23, 59, 0)
  beforeEach(() => {
    vi.useFakeTimers()
    now = new Date(2026, 10, 18, 23, 59, 0)
    setVisibility('visible')
  })
  afterEach(() => {
    vi.useRealTimers()
    setVisibility('visible')
  })

  it('useToday_recomputesAtMidnight_viaTickerAndVisibility', () => {
    const { result } = renderHook(() => useToday(() => now))
    expect(result.current).toBe('2026-11-18')

    now = new Date(2026, 10, 19, 0, 0, 30)
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(result.current).toBe('2026-11-19')

    // hidden tab does not tick
    setVisibility('hidden')
    now = new Date(2026, 10, 20, 0, 1, 0)
    act(() => { vi.advanceTimersByTime(5 * 60_000) })
    expect(result.current).toBe('2026-11-19')

    // becoming visible updates immediately
    act(() => { setVisibility('visible') })
    expect(result.current).toBe('2026-11-20')

    // focus updates immediately
    now = new Date(2026, 10, 21, 8, 0, 0)
    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(result.current).toBe('2026-11-21')

    // ticker resumes after becoming visible
    now = new Date(2026, 10, 22, 8, 0, 0)
    act(() => { vi.advanceTimersByTime(60_000) })
    expect(result.current).toBe('2026-11-22')
  })

  it('useToday_cleansUpTimers', () => {
    const { unmount } = renderHook(() => useToday(() => now))
    expect(vi.getTimerCount()).toBe(1)
    act(() => { setVisibility('hidden') })
    expect(vi.getTimerCount()).toBe(0)
    act(() => { setVisibility('visible') })
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
