import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inflateSync, deflateSync } from 'node:zlib'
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

  /** Parses a PNG: IHDR fields + the decompressed scanline data (independent of the zlib build that compressed it). */
  const parse = (buf: Buffer) => {
    const idat: Buffer[] = []
    for (let o = 8; o < buf.length;) {
      const len = buf.readUInt32BE(o)
      const type = buf.subarray(o + 4, o + 8).toString('ascii')
      if (type === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + len))
      o += 12 + len
    }
    return { ihdr: buf.subarray(16, 29), raster: inflateSync(Buffer.concat(idat)) }
  }

  it('icons_generationIsDeterministic', () => {
    // in-process: same code, same zlib -> identical bytes
    const a = generateIcons() as Map<string, Buffer>
    const b = generateIcons() as Map<string, Buffer>
    expect([...a.keys()].sort()).toEqual(Object.keys(EXPECTED).sort())
    for (const [name, bytes] of a) expect(bytes.equals(b.get(name)!)).toBe(true)
  })

  it('icons_pixelDataMatchesGenerator_independentOfCompression', () => {
    // Compressed bytes can differ between Node/zlib builds (local vs CI); IHDR and the raster must not.
    // The committed PNGs may be regenerated on any Node version without changing the raster.
    for (const [name, fresh] of generateIcons() as Map<string, Buffer>) {
      const committed = parse(readFileSync(resolve(root, 'public/icons', name)))
      const gen = parse(fresh)
      expect(committed.ihdr.equals(gen.ihdr)).toBe(true)
      expect(committed.raster.equals(gen.raster)).toBe(true)
    }
  })

  it('icons_recompressedWithOtherZlibLevel_stillMatches', () => {
    for (const name of Object.keys(EXPECTED)) {
      const committed = parse(readFileSync(resolve(root, 'public/icons', name)))
      const other = deflateSync(committed.raster, { level: 1 })
      expect(other.equals(deflateSync(committed.raster, { level: 9 }))).toBe(false) // really different bytes
      expect(inflateSync(other).equals(committed.raster)).toBe(true)
    }
  })
})
