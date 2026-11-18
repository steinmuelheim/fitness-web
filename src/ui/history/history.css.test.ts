import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const theme = readFileSync(resolve(__dirname, '../theme.css'), 'utf8')
const css = readFileSync(resolve(__dirname, 'history.css'), 'utf8')
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a: string, b: string) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }
const themeVar = (n: string) => new RegExp(`${n}:\\s*(#[0-9a-fA-F]{6})`).exec(theme)![1]

describe('history.css', () => {
  it('contrast_textColorsOnSurface', () => {
    const delete_ = /\.history-delete\s*\{[^}]*color:\s*(#[0-9a-fA-F]{6})/.exec(css)![1]
    const surface = themeVar('--surface')
    for (const fg of [delete_, themeVar('--text'), themeVar('--text-muted')]) {
      expect(ratio(fg, surface), `${fg} on ${surface}`).toBeGreaterThanOrEqual(4.5)
    }
    expect(ratio(themeVar('--text-muted'), themeVar('--bg'))).toBeGreaterThanOrEqual(4.5) // empty state, detail date
  })

  it('focusRing_isNotClippedByRow', () => {
    const rule = /\.history-row-main:focus-visible,\s*\.history-delete:focus-visible\s*\{([^}]*)\}/.exec(css)
    expect(rule, 'focus rule for both buttons').not.toBeNull()
    expect(Number(/outline-offset:\s*(-\d+)px/.exec(rule![1])?.[1])).toBeLessThanOrEqual(-2)
    expect(/\.history-row\s*\{[^}]*overflow:\s*hidden/.test(css)).toBe(true) // the clip is intended, so the ring must sit inside
  })
})
