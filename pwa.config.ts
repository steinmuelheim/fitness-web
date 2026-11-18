import type { ManifestOptions, VitePWAOptions } from 'vite-plugin-pwa'

export const DEFAULT_BASE = '/fitness-web/'

/** `VITE_BASE` from the environment; unset, empty or blank falls back to the default (never a relative base). */
export function resolveBase(env: string | undefined): string {
  const v = (env ?? '').trim()
  if (v === '') return DEFAULT_BASE
  return v.endsWith('/') ? v : v + '/'
}

/** Dark colours matching src/ui/theme.css (`--bg`). */
export const BACKGROUND_COLOR = '#121212'
export const THEME_COLOR = '#121212'

/** start_url/scope are relative to the manifest URL, which lives in the configured base. */
export const manifest: Partial<ManifestOptions> = {
  name: 'Fitness',
  short_name: 'Fitness',
  lang: 'de',
  display: 'standalone',
  orientation: 'portrait',
  background_color: BACKGROUND_COLOR,
  theme_color: THEME_COLOR,
  id: './', // stable install identity, resolved against the manifest URL
  start_url: './',
  scope: './',
  icons: [
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}

/**
 * Precache only: NO `runtimeCaching`. Sync requests to https://api.github.com must always hit the network, so the
 * service worker has no route for them. The navigation fallback is a same-origin relative document; Workbox applies
 * it to navigation requests of this scope only.
 */
export const workbox: Exclude<VitePWAOptions['workbox'], undefined> = {
  globPatterns: ['**/*.{js,css,html,png,webmanifest}'],
  navigateFallback: 'index.html',
  navigateFallbackDenylist: [/^\/api\//, /\/[^/?]+\.[^/]+$/],
  cleanupOutdatedCaches: true,
  clientsClaim: true,
}

export const pwaOptions: Partial<VitePWAOptions> = {
  registerType: 'prompt',
  injectRegister: false,
  manifest,
  workbox,
  devOptions: { enabled: false },
}
