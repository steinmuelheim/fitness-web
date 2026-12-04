import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecordCelebration } from './RecordCelebration'

function mockMotion(reduce: boolean) {
  window.matchMedia = ((q: string) => ({ matches: reduce && q.includes('reduce'), media: q,
    addEventListener: () => undefined, removeEventListener: () => undefined })) as unknown as typeof window.matchMedia
}

describe('RecordCelebration', () => {
  beforeEach(() => { vi.useFakeTimers(); mockMotion(false) })
  afterEach(() => { vi.useRealTimers(); delete (window as { matchMedia?: unknown }).matchMedia })

  it('null_rendersOnlyEmptyHiddenContainer_textIsAriaHidden', () => {
    const { unmount } = render(<RecordCelebration celebration={null} />)
    expect(screen.getByTestId('record_celebration_live')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.queryByTestId('record_celebration')).toBeNull()
    unmount()
  })

  it('shows text and particles, then disappears after 2s', () => {
    render(<RecordCelebration celebration={{ seq: 1, text: '80 kg × 6' }} />)
    expect(screen.getByTestId('record_celebration_live')).toHaveTextContent('Neuer Rekord!80 kg × 6')
    expect(screen.getByTestId('celebration_particles').children.length).toBeGreaterThan(0)
    act(() => { vi.advanceTimersByTime(1999) })
    expect(screen.getByTestId('record_celebration')).toBeInTheDocument()
    act(() => { vi.advanceTimersByTime(1) })
    expect(screen.queryByTestId('record_celebration')).toBeNull()
  })

  it('reducedMotion_rendersTextWithoutParticles', () => {
    mockMotion(true)
    render(<RecordCelebration celebration={{ seq: 1, text: '25 Wdh.' }} />)
    expect(screen.getByTestId('record_celebration_live')).toHaveTextContent('25 Wdh.')
    expect(screen.queryByTestId('celebration_particles')).toBeNull()
  })

  it('newSeq_restartsTimer', () => {
    const { rerender } = render(<RecordCelebration celebration={{ seq: 1, text: 'a' }} />)
    act(() => { vi.advanceTimersByTime(1500) })
    rerender(<RecordCelebration celebration={{ seq: 2, text: 'b' }} />)
    act(() => { vi.advanceTimersByTime(1500) })
    expect(screen.getByTestId('record_celebration_live')).toHaveTextContent('b')
    expect(screen.getAllByTestId('record_celebration')).toHaveLength(1)
    act(() => { vi.advanceTimersByTime(500) })
    expect(screen.queryByTestId('record_celebration')).toBeNull()
  })

  it('unmount_clearsTimer', () => {
    const { unmount } = render(<RecordCelebration celebration={{ seq: 1, text: 'a' }} />)
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
