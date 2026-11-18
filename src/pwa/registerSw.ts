import { registerSW } from 'virtual:pwa-register'

export interface SwHandlers {
  onNeedRefresh: () => void
  onOfflineReady: () => void
}
export type UpdateSw = (reloadPage?: boolean) => Promise<void>
export type RegisterFn = (handlers: SwHandlers) => UpdateSw | null

export interface RegisterDeps {
  /** Wraps `virtual:pwa-register` (tests inject a fake). */
  register?: (options: SwHandlers) => (reloadPage?: boolean) => Promise<void>
  supported?: boolean
}

function browserSupportsSw(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator
}

/**
 * Registers the service worker (registerType 'prompt': a new version only waits, `updateSW(true)` activates it and
 * reloads). Returns the updater, or null when service workers are unsupported or registration fails. Never throws.
 */
export function registerServiceWorker(handlers: SwHandlers, deps: RegisterDeps = {}): UpdateSw | null {
  const { register = registerSW, supported = browserSupportsSw() } = deps
  if (!supported) return null
  try {
    const update = register({ onNeedRefresh: handlers.onNeedRefresh, onOfflineReady: handlers.onOfflineReady })
    return async (reloadPage) => {
      try { await update(reloadPage) } catch { /* a failing update must not crash the UI */ }
    }
  } catch {
    return null
  }
}
