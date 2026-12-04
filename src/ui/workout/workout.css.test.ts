import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (f: string) => readFileSync(resolve(__dirname, f), 'utf8')
const theme = read('../theme.css')
const css = read('workout.css')

const rule = (selector: string) => {
  const esc = selector.replace(/[.]/g, '\\.')
  const all = [...css.matchAll(new RegExp(`(?:^|\\n|,\\s*)${esc}[^{]*\\{([^}]*)\\}`, 'g'))]
  if (all.length === 0) throw new Error('missing rule ' + selector)
  return all.map((m) => m[1]).join(';')
}
const px = (decls: string, prop: string) => {
  const m = new RegExp(`(?:^|[;\\s])${prop}:\\s*(\\d+)px`).exec(decls)
  return m ? Number(m[1]) : 0
}

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}
const variable = (src: string, name: string) => {
  const m = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(src)
  if (!m) throw new Error('missing ' + name)
  return m[1]
}

describe('workout.css', () => {
  it('touchTargets_haveMin48pxInCss', () => {
    for (const sel of ['.set-done', '.set-delete', '.home-btn']) {
      const d = rule(sel)
      expect(px(d, 'min-width')).toBeGreaterThanOrEqual(48)
      expect(px(d, 'min-height')).toBeGreaterThanOrEqual(48)
    }
    expect(px(rule('.set-input'), 'min-height')).toBeGreaterThanOrEqual(48)
    expect(px(rule('.set-actions'), 'gap')).toBeGreaterThanOrEqual(12)
  })

  it('touchAction_manipulationOnButtons', () => {
    const m = /([^{}]*)\{[^}]*touch-action:\s*manipulation[^}]*\}/.exec(css)
    expect(m).not.toBeNull()
    for (const sel of ['.set-done', '.set-delete', '.workout-actions button']) expect(m![1]).toContain(sel)
  })

  it('pickerDialog_hasOwnBoundedScrollContainer', () => {
    const modal = rule('.modal')
    expect(modal).toMatch(/display:\s*flex/)
    expect(modal).toMatch(/flex-direction:\s*column/)
    expect(modal).toMatch(/max-height:\s*90dvh/)
    expect(modal).toMatch(/overscroll-behavior:\s*contain/)
    const body = rule('.modal-body')
    expect(body).toMatch(/display:\s*flex/)
    expect(body).toMatch(/flex-direction:\s*column/)
    expect(body).toMatch(/min-height:\s*0/)
    const picker = rule('.picker')
    expect(picker).toMatch(/overflow-y:\s*auto/)
    expect(picker).toMatch(/min-height:\s*0/)
    expect(picker).toMatch(/overscroll-behavior:\s*contain/)
    expect(picker).toMatch(/-webkit-overflow-scrolling:\s*touch/)
    expect(picker).toMatch(/touch-action:\s*pan-y/)
    expect(rule('.modal-actions')).toMatch(/flex:\s*none/) // actions stay visible below the list
  })

  it('modalButtons_neverDisableTouchPanning', () => {
    expect(css).not.toMatch(/touch-action:\s*none/)
    const m = /([^{}]*)\{[^}]*touch-action:\s*manipulation[^}]*\}/.exec(css)
    expect(m![1]).toContain('.picker-item')
    expect(m![1]).toContain('.modal button')
  })

  it('contrast_newColors', () => {
    const t = (n: string) => variable(theme, n)
    const w = (n: string) => variable(css, n)
    const pairs: [string, string][] = [
      [w('--wk-warn-text'), w('--wk-warn-bg')],
      [w('--wk-error-text'), w('--wk-error-bg')],
      [w('--wk-done-text'), w('--wk-done-bg')],
      [w('--wk-snack-text'), w('--wk-snack-bg')],
      [w('--wk-snack-action'), w('--wk-snack-bg')],
      [t('--text-muted'), w('--wk-input-bg')],  // dimmed (undone) values
      [t('--text-muted'), t('--surface')],      // group label, record-line line, done glyph
      [t('--text'), w('--wk-input-bg')],
      [t('--accent'), t('--surface')],          // text buttons
      ['#ffb4b4', t('--surface')],              // danger button in dialogs
      ['#0b1a26', t('--accent')],               // primary buttons
    ]
    for (const [fg, bg] of pairs) expect(ratio(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
  })
})
