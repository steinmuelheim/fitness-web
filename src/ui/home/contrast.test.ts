import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (f: string) => readFileSync(resolve(__dirname, f), 'utf8')
const theme = read('../theme.css')
const home = read('home.css')

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const variable = (css: string, name: string) => {
  const m = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css)
  if (!m) throw new Error('missing ' + name)
  return m[1]
}

describe('home colours', () => {
  it('stateTextColors_meetWcagAA', () => {
    const bg = variable(theme, '--surface')
    expect(home).not.toMatch(/\.tone-grey\s*\{[^}]*opacity/)
    for (const c of [variable(theme, '--text-muted'), variable(home, '--home-green'), variable(home, '--home-orange')]) {
      expect(ratio(c, bg)).toBeGreaterThanOrEqual(4.5)
    }
  })
})
