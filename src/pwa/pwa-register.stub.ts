/** Test-only stand-in for the `virtual:pwa-register` module (aliased in vite.config.ts when mode === 'test'). */
export function registerSW(): (reloadPage?: boolean) => Promise<void> {
  return async () => {}
}
