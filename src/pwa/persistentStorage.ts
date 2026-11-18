export type PersistenceStatus = 'granted' | 'denied' | 'unsupported'

/** The subset of `StorageManager` used here (all optional: old browsers lack them). */
export interface StorageLike {
  persist?: () => Promise<boolean>
  persisted?: () => Promise<boolean>
}

function defaultStorage(): StorageLike | undefined {
  try {
    return typeof navigator === 'undefined' ? undefined : navigator.storage
  } catch {
    return undefined
  }
}

const requests = new WeakMap<object, Promise<PersistenceStatus>>()

async function ask(storage: StorageLike): Promise<PersistenceStatus> {
  try {
    if (typeof storage.persist !== 'function') return 'unsupported'
    if (typeof storage.persisted === 'function') {
      try {
        if (await storage.persisted()) return 'granted'
      } catch { /* fall through to persist() */ }
    }
    return (await storage.persist()) ? 'granted' : 'denied'
  } catch {
    return 'denied'
  }
}

/**
 * Asks the browser to keep our data (IndexedDB) from being evicted. Checks `persisted()` first and only calls
 * `persist()` when needed, at most once per storage object (concurrent/repeated calls share one result, so the user is
 * never prompted twice). Never throws.
 */
export function requestPersistentStorage(storage: StorageLike | undefined = defaultStorage()): Promise<PersistenceStatus> {
  try {
    if (!storage || typeof storage.persist !== 'function') return Promise.resolve('unsupported')
    let p = requests.get(storage)
    if (!p) {
      p = ask(storage)
      requests.set(storage, p)
    }
    return p
  } catch {
    return Promise.resolve('unsupported')
  }
}

/** Read-only status for display (never prompts). */
export async function getPersistenceStatus(storage: StorageLike | undefined = defaultStorage()): Promise<PersistenceStatus> {
  try {
    if (!storage || typeof storage.persisted !== 'function') return 'unsupported'
    return (await storage.persisted()) ? 'granted' : 'denied'
  } catch {
    return 'unsupported'
  }
}
