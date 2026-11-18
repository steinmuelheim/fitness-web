import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushAll, registerFlush } from './flushRegistry'

afterEach(() => vi.useRealTimers())

describe('flushRegistry', () => {
  it('flushRegistry_runsAllFlushes_andUnregisters', async () => {
    const a = vi.fn(async () => {})
    const b = vi.fn()
    const offA = registerFlush(a)
    const offB = registerFlush(b)
    await flushAll()
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
    offA()
    await flushAll()
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(2)
    offB()
    await flushAll()
    expect(b).toHaveBeenCalledTimes(2)
  })

  it('flushAll_runsConcurrently', async () => {
    const order: string[] = []
    let release!: () => void
    const off1 = registerFlush(() => new Promise<void>((r) => { order.push('start1'); release = () => { order.push('end1'); r() } }))
    const off2 = registerFlush(async () => { order.push('start2') })
    const p = flushAll()
    await Promise.resolve()
    expect(order).toEqual(['start1', 'start2']) // second did not wait for the first
    release()
    await p
    off1(); off2()
  })

  it('flushAll_capsWaitAtTimeout_neverRejects', async () => {
    vi.useFakeTimers()
    const off = registerFlush(() => new Promise<void>(() => {})) // never settles
    let done = false
    const p = flushAll({ timeoutMs: 500 }).then(() => { done = true })
    await vi.advanceTimersByTimeAsync(499)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(2)
    await p
    expect(done).toBe(true)
    off()
    vi.useRealTimers()
    const off2 = registerFlush(() => new Promise<void>(() => {}))
    vi.useFakeTimers()
    const q = flushAll() // default cap 3000
    await vi.advanceTimersByTimeAsync(2999)
    let d2 = false; void q.then(() => { d2 = true })
    await vi.advanceTimersByTimeAsync(0)
    expect(d2).toBe(false)
    await vi.advanceTimersByTimeAsync(2)
    await q
    off2()
  })

  it('flushAll_swallowsFlushErrors', async () => {
    const ok = vi.fn()
    const off1 = registerFlush(() => { throw new Error('sync') })
    const off2 = registerFlush(async () => { throw new Error('async') })
    const off3 = registerFlush(ok)
    await expect(flushAll()).resolves.toBeUndefined()
    expect(ok).toHaveBeenCalled()
    off1(); off2(); off3()
  })
})
