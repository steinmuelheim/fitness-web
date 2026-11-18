/**
 * Global registry of "persist everything pending now" callbacks. Screens with unsaved/queued input register one;
 * actions that leave the page (the update reload) call `flushAll()` first.
 */
type Flush = () => Promise<void> | void

const flushes = new Set<Flush>()

/** @returns an unregister function */
export function registerFlush(fn: Flush): () => void {
  // wrap so the same function registered twice is two entries
  const entry: Flush = () => fn()
  flushes.add(entry)
  return () => { flushes.delete(entry) }
}

/** Runs all registered flushes concurrently; resolves when all are done or after `timeoutMs` (default 3000). Never rejects. */
export async function flushAll(opts: { timeoutMs?: number } = {}): Promise<void> {
  const { timeoutMs = 3000 } = opts
  const all = Promise.all([...flushes].map(async (f) => { try { await f() } catch { /* a failing flush must not block */ } }))
  let timer: ReturnType<typeof setTimeout> | undefined
  const cap = new Promise<void>((resolve) => { timer = setTimeout(resolve, timeoutMs) })
  try { await Promise.race([all, cap]) } finally { clearTimeout(timer) }
}
