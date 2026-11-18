import { describe, expect, it, vi } from 'vitest'
import { getPersistenceStatus, requestPersistentStorage } from './persistentStorage'

const fake = (persisted: boolean | 'throw' | undefined, persist: boolean | 'throw' | undefined) => ({
  persisted: persisted === undefined ? undefined : vi.fn(async () => { if (persisted === 'throw') throw new Error('x'); return persisted }),
  persist: persist === undefined ? undefined : vi.fn(async () => { if (persist === 'throw') throw new Error('x'); return persist }),
})

describe('persistentStorage', () => {
  it('requestPersistentStorage_mapsResults', async () => {
    const already = fake(true, true)
    expect(await requestPersistentStorage(already)).toBe('granted')
    expect(already.persist).not.toHaveBeenCalled() // no prompt when already persistent

    const yes = fake(false, true)
    expect(await requestPersistentStorage(yes)).toBe('granted')
    expect(yes.persist).toHaveBeenCalledTimes(1)

    const no = fake(false, false)
    expect(await requestPersistentStorage(no)).toBe('denied')
    expect(no.persist).toHaveBeenCalledTimes(1)

    const noPersisted = fake(undefined, true) // persisted() missing: still asks once
    expect(await requestPersistentStorage(noPersisted)).toBe('granted')

    expect(await requestPersistentStorage(undefined)).toBe('unsupported')
    expect(await requestPersistentStorage({})).toBe('unsupported')

    expect(await requestPersistentStorage(fake('throw', true))).toBe('granted') // persisted() failing is not fatal
    expect(await requestPersistentStorage(fake(false, 'throw'))).toBe('denied')
    const hostile = { get persist(): never { throw new Error('boom') } }
    expect(await requestPersistentStorage(hostile as never)).toBe('unsupported')
  })

  it('requestPersistentStorage_callsPersistAtMostOnce_perStorage', async () => {
    const s = fake(false, false)
    const [a, b] = await Promise.all([requestPersistentStorage(s), requestPersistentStorage(s)])
    expect([a, b]).toEqual(['denied', 'denied'])
    await requestPersistentStorage(s)
    expect(s.persist).toHaveBeenCalledTimes(1)
  })

  it('getPersistenceStatus_readsWithoutPrompting', async () => {
    const on = fake(true, false)
    expect(await getPersistenceStatus(on)).toBe('granted')
    expect(await getPersistenceStatus(fake(false, true))).toBe('denied')
    expect(await getPersistenceStatus(undefined)).toBe('unsupported')
    expect(await getPersistenceStatus({ persist: async () => true })).toBe('unsupported')
    expect(await getPersistenceStatus(fake('throw', true))).toBe('unsupported')
    expect(on.persist).not.toHaveBeenCalled()
  })
})
