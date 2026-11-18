import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { generateIcons } from '../../scripts/generate-icons.mjs'

const root = resolve(__dirname, '../..')
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const EXPECTED: Record<string, number> = {
  'icon-192.png': 192, 'icon-512.png': 512, 'icon-maskable-512.png': 512, 'apple-touch-icon.png': 180,
}

describe('static assets', () => {
  it('indexHtml_hasIosMetaAndViewportInteractiveWidget_andNoExternalUrls', () => {
    const html = readFileSync(resolve(root, 'index.html'), 'utf8')
    expect(html).toMatch(/<html lang="de"/)
    const viewport = /<meta name="viewport" content="([^"]*)"/.exec(html)![1]
    expect(viewport).toContain('interactive-widget=resizes-content')
    expect(viewport).toContain('viewport-fit=cover')
    expect(html).toMatch(/<meta name="theme-color" content="#121212"/)
    expect(html).toMatch(/<meta name="apple-mobile-web-app-capable" content="yes"/)
    expect(html).toMatch(/<meta name="apple-mobile-web-app-title" content="Fitness"/)
    expect(html).toMatch(/<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"/)
    expect(html).toMatch(/<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png"/)
    expect(html).not.toMatch(/https?:\/\//i)
    expect(html).not.toMatch(/(src|href)="\/\//)
  })

  it('icons_existAndAreValidPngs_withExpectedSizes', () => {
    for (const [name, size] of Object.entries(EXPECTED)) {
      const buf = readFileSync(resolve(root, 'public/icons', name))
      expect(buf.subarray(0, 8).equals(SIGNATURE)).toBe(true)
      expect(buf.subarray(12, 16).toString('ascii')).toBe('IHDR')
      expect(buf.readUInt32BE(16)).toBe(size)
      expect(buf.readUInt32BE(20)).toBe(size)
      expect(buf.subarray(buf.length - 8, buf.length - 4).toString('ascii')).toBe('IEND')
    }
  })

  it('icons_generationIsDeterministic', () => {
    const a = generateIcons() as Map<string, Buffer>
    const b = generateIcons() as Map<string, Buffer>
    expect([...a.keys()].sort()).toEqual(Object.keys(EXPECTED).sort())
    for (const [name, bytes] of a) {
      expect(bytes.equals(b.get(name)!)).toBe(true)
      // the committed files are exactly what the script produces
      expect(bytes.equals(readFileSync(resolve(root, 'public/icons', name)))).toBe(true)
    }
  })
})
