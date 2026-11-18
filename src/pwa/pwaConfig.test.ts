import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BASE, manifest, pwaOptions, resolveBase, workbox } from '../../pwa.config'

const root = resolve(__dirname, '../..')
const theme = readFileSync(resolve(root, 'src/ui/theme.css'), 'utf8')
const themeVar = (name: string) => new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(theme)![1].toLowerCase()

describe('pwa config', () => {
  it('pwaConfig_manifestFields', () => {
    expect(manifest.name).toBe('Fitness')
    expect(manifest.short_name).toBe('Fitness')
    expect(manifest.lang).toBe('de')
    expect(manifest.display).toBe('standalone')
    expect(manifest.orientation).toBe('portrait')
    expect(manifest.background_color!.toLowerCase()).toBe(themeVar('--bg'))
    expect(manifest.theme_color!.toLowerCase()).toBe(themeVar('--bg'))
    for (const url of [manifest.start_url!, manifest.scope!]) {
      expect(url).not.toMatch(/^([a-z]+:)?\/\//i)
      expect(url.startsWith('/')).toBe(false) // relative to the manifest, i.e. to the configured base
    }
    const icons = manifest.icons!
    const find = (sizes: string, purpose: string) => icons.find((i) => i.sizes === sizes && i.purpose === purpose)
    expect(find('192x192', 'any')?.type).toBe('image/png')
    expect(find('512x512', 'any')?.type).toBe('image/png')
    expect(find('512x512', 'maskable')?.src).toContain('maskable')
    for (const i of icons) {
      expect(readFileSync(resolve(root, 'public', i.src))).toBeInstanceOf(Buffer) // every icon file exists
      expect(i.src.startsWith('/')).toBe(false)
    }
    expect(manifest.id).toBe('./')
    expect(workbox.globPatterns).toEqual(expect.arrayContaining([expect.stringContaining('png')])) // icons incl. apple-touch-icon are precached via glob
    expect(pwaOptions.includeAssets).toBeUndefined()
  })

  it('pwaConfig_registerTypePrompt_andNoRuntimeCaching', () => {
    expect(pwaOptions.registerType).toBe('prompt')
    expect(pwaOptions.strategies ?? 'generateSW').toBe('generateSW')
    expect(workbox).not.toHaveProperty('runtimeCaching')
    expect(pwaOptions.workbox).not.toHaveProperty('runtimeCaching')
    expect(workbox).not.toHaveProperty('skipWaiting') // a new version waits until the user taps
    expect(workbox).not.toHaveProperty('importScripts')
    expect(JSON.stringify(pwaOptions)).not.toMatch(/github/i)
  })

  it('pwaConfig_navigateFallback_doesNotCoverCrossOrigin', () => {
    expect(workbox.navigateFallback).toBe('index.html') // same-origin, relative; only used for navigations
    expect(workbox).not.toHaveProperty('runtimeCaching')
    expect(workbox).not.toHaveProperty('additionalManifestEntries')
    for (const entry of workbox.globPatterns ?? []) expect(entry).not.toMatch(/^[a-z]+:/i)
    const deny = workbox.navigateFallbackDenylist ?? []
    expect(deny.length).toBeGreaterThan(0)
    expect(deny.some((r) => r.test('/api/anything'))).toBe(true)
    expect(deny.some((r) => r.test('/fitness-web/assets/missing.js'))).toBe(true) // missing files are no app routes
    expect(deny.some((r) => r.test('/fitness-web/'))).toBe(false) // the app itself is not denied
    expect(deny.some((r) => r.test('/fitness-web/index.html'))).toBe(true)
  })

  it('viteBase_emptyEnv_fallsBackToDefault', () => {
    expect(resolveBase(undefined)).toBe(DEFAULT_BASE)
    expect(resolveBase('')).toBe(DEFAULT_BASE)
    expect(resolveBase('   ')).toBe(DEFAULT_BASE)
    expect(DEFAULT_BASE).toBe('/fitness-web/')
    expect(resolveBase('/my-repo/')).toBe('/my-repo/')
    expect(resolveBase('/my-repo')).toBe('/my-repo/')
    expect(readFileSync(resolve(root, 'vite.config.ts'), 'utf8')).toContain('resolveBase(process.env.VITE_BASE)')
  })
})
