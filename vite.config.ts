/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { pwaOptions, resolveBase } from './pwa.config.ts'

export default defineConfig(({ mode }) => ({
  base: resolveBase(process.env.VITE_BASE),
  plugins: [react(), ...(mode === 'test' ? [] : [VitePWA(pwaOptions)])],
  resolve: {
    // the virtual module only exists with the plugin; tests use a stub
    alias: mode === 'test'
      ? { 'virtual:pwa-register': fileURLToPath(new URL('./src/pwa/pwa-register.stub.ts', import.meta.url)) }
      : ({} as Record<string, string>),
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: false,
    // generous for loaded machines; passing tests do not get slower
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
}))
