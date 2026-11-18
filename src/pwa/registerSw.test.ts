import { describe, expect, it, vi } from 'vitest'
import { registerServiceWorker, type SwHandlers } from './registerSw'

const handlers = { onNeedRefresh: vi.fn(), onOfflineReady: vi.fn() }

describe('registerSw', () => {
  it('registerSw_unsupportedBrowser_noCrash', () => {
    const register = vi.fn()
    expect(registerServiceWorker(handlers, { register, supported: false })).toBeNull()
    expect(register).not.toHaveBeenCalled()
    // jsdom has no service worker support: the default path must not throw either
    expect(() => registerServiceWorker(handlers)).not.toThrow()
    expect(registerServiceWorker(handlers)).toBeNull()
  })

  it('registerSw_registrationThrows_returnsNull', () => {
    const register = vi.fn(() => { throw new Error('insecure context') })
    expect(registerServiceWorker(handlers, { register, supported: true })).toBeNull()
  })

  it('registerSw_passesHandlers_andReturnsSafeUpdater', async () => {
    const reload = vi.fn(async () => { throw new Error('reload failed') })
    const register = vi.fn((_o: SwHandlers) => reload)
    const update = registerServiceWorker(handlers, { register, supported: true })!
    expect(register.mock.calls[0][0].onNeedRefresh).toBe(handlers.onNeedRefresh)
    expect(register.mock.calls[0][0].onOfflineReady).toBe(handlers.onOfflineReady)
    await expect(update(true)).resolves.toBeUndefined() // a failing update never rejects into the UI
    expect(reload).toHaveBeenCalledWith(true)
  })
})
