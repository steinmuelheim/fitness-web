import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (f: string) => readFileSync(resolve(__dirname, f), 'utf8')
const theme = read('../ui/theme.css')
const css = read('pwa.css')

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const hex = (src: string, name: string) => {
  const m = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(src)
  if (!m) throw new Error('missing ' + name)
  return m[1]
}
const block = (sel: string) => {
  const m = new RegExp(`${sel.replace('.', '\\.')}\\s*\\{([^}]*)\\}`).exec(css)
  if (!m) throw new Error('missing rule ' + sel)
  return m[1]
}

describe('pwa.css', () => {
  it('bannerAndStorageStatus_labelsTargetsContrast', () => {
    for (const sel of ['.pwa-btn']) {
      const d = block(sel)
      expect(Number(/min-height:\s*(\d+)px/.exec(d)![1])).toBeGreaterThanOrEqual(48)
      expect(Number(/min-width:\s*(\d+)px/.exec(d)![1])).toBeGreaterThanOrEqual(48)
      expect(d).toContain('touch-action: manipulation')
    }
    // banner text on banner background, button text on button background, status/hint text on the page background
    expect(ratio(hex(css, '--pwa-banner-text'), hex(css, '--pwa-banner-bg'))).toBeGreaterThanOrEqual(7)
    expect(ratio(hex(css, '--pwa-btn-text'), hex(css, '--pwa-btn-bg'))).toBeGreaterThanOrEqual(7)
    expect(ratio(hex(theme, '--text'), hex(theme, '--bg'))).toBeGreaterThanOrEqual(7)
    expect(ratio(hex(theme, '--text-muted'), hex(theme, '--bg'))).toBeGreaterThanOrEqual(4.5)
    expect(block('.storage-hint')).toContain('var(--text-muted)')
    expect(block('.storage-status')).toContain('var(--text)')
  })
})
