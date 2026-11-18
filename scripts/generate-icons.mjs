// Deterministic icon generator (no external tools): draws a dumbbell on the dark theme background and encodes PNGs
// with node:zlib. Run `npm run icons` to rewrite public/icons/*.png.
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const BG = [0x12, 0x12, 0x12] // --bg in src/ui/theme.css
const ACCENT = [0x7c, 0xc4, 0xff] // --accent in src/ui/theme.css

/** Unit-square shapes of the dumbbell (bar, inner plates, outer plates), centred at 0.5/0.5. */
const SHAPES = [
  { x0: 0.2, x1: 0.8, y0: 0.465, y1: 0.535, r: 0.03 },
  { x0: 0.28, x1: 0.37, y0: 0.29, y1: 0.71, r: 0.04 },
  { x0: 0.63, x1: 0.72, y0: 0.29, y1: 0.71, r: 0.04 },
  { x0: 0.17, x1: 0.25, y0: 0.38, y1: 0.62, r: 0.03 },
  { x0: 0.75, x1: 0.83, y0: 0.38, y1: 0.62, r: 0.03 },
]

function inside(s, x, y) {
  if (x < s.x0 || x > s.x1 || y < s.y0 || y > s.y1) return false
  const cx = x < s.x0 + s.r ? s.x0 + s.r : x > s.x1 - s.r ? s.x1 - s.r : x
  const cy = y < s.y0 + s.r ? s.y0 + s.r : y > s.y1 - s.r ? s.y1 - s.r : y
  return (x - cx) ** 2 + (y - cy) ** 2 <= s.r ** 2
}

/** RGB raster; `scale` shrinks the glyph around the centre (maskable icons need a safe zone). */
export function renderRaster(size, scale) {
  const SS = 3
  const px = Buffer.alloc(size * size * 3)
  for (let py = 0; py < size; py++) {
    for (let pxl = 0; pxl < size; pxl++) {
      let hit = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = (pxl + (sx + 0.5) / SS) / size
          const v = (py + (sy + 0.5) / SS) / size
          const gx = (u - 0.5) / scale + 0.5
          const gy = (v - 0.5) / scale + 0.5
          if (SHAPES.some((s) => inside(s, gx, gy))) hit++
        }
      }
      const a = hit / (SS * SS)
      const o = (py * size + pxl) * 3
      for (let c = 0; c < 3; c++) px[o + c] = Math.round(BG[c] + (ACCENT[c] - BG[c]) * a)
    }
  }
  return px
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

export function encodePng(size, rgb) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // truecolour
  const raw = Buffer.alloc(size * (size * 3 + 1))
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0 // filter: none
    rgb.copy(raw, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

export const ICONS = [
  { name: 'icon-192.png', size: 192, scale: 0.85 },
  { name: 'icon-512.png', size: 512, scale: 0.85 },
  // maskable: glyph stays inside the central safe circle (80 % of the icon)
  { name: 'icon-maskable-512.png', size: 512, scale: 0.6 },
  { name: 'apple-touch-icon.png', size: 180, scale: 0.8 },
]

/** @returns {Map<string, Buffer>} file name -> PNG bytes */
export function generateIcons() {
  return new Map(ICONS.map(({ name, size, scale }) => [name, encodePng(size, renderRaster(size, scale))]))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = resolve(dirname(fileURLToPath(import.meta.url)), '../public/icons')
  mkdirSync(out, { recursive: true })
  for (const [name, bytes] of generateIcons()) writeFileSync(resolve(out, name), bytes)
  console.log(`icons written to ${out}`)
}
