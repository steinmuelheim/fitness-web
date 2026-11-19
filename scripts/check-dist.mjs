// Fails the build when dist/ contains URLs to unexpected hosts or index.html loads anything external.
// Usage: node scripts/check-dist.mjs [dist-dir]   (default: ./dist)
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Hosts that may appear in text files of dist/. Keep minimal; every entry is justified. */
export const ALLOWED_HOSTS = [
  'api.github.com', // the sync gateway's only endpoint (connect only; the service worker never touches it)
  'www.w3.org', // XML/SVG namespace strings (xmlns), no request is made
  'react.dev', // React production error-message strings ("https://react.dev/errors/<n>")
  'reactrouter.com', // react-router error-message string ("must be used within a data router. See ...")
  'localhost', // react-router builds a dummy base URL for relative URL parsing (never fetched)
  'tinyurl.com', // Dexie error-message string (MissingAPI: "IndexedDB API missing. Please visit ...")
  'bit.ly', // Dexie error-message string (PrematureCommit: "See http://bit.ly/...")
]

/** http(s) and WebSocket (ws/wss) URLs; the captured group is the host. */
const URL_RE = /(?:https?|wss?):\/\/([A-Za-z0-9.-]+)/gi

/** @returns {string[]} distinct hosts (in order of appearance) found in `text` that are not allowlisted */
export function findDisallowedUrls(text, allowed = ALLOWED_HOSTS) {
  const found = []
  for (const m of text.matchAll(URL_RE)) {
    const host = m[1].replace(/\.+$/, '').toLowerCase()
    if (!allowed.includes(host) && !found.includes(host)) found.push(host)
  }
  return found
}

/** External script/style/font/image/preload references in an HTML document (plain `<a href>` links are ignored). */
export function findExternalResources(html) {
  const out = []
  for (const tag of html.matchAll(/<(script|link|img|source|iframe|video|audio|embed|object)\b[^>]*>/gi)) {
    for (const attr of tag[0].matchAll(/\b(?:src|href|srcset|data)\s*=\s*(["'])(.*?)\1/gi)) {
      if (tag[1].toLowerCase() === 'link' && attr[0].toLowerCase().startsWith('href') && /rel\s*=\s*["'](?:canonical|alternate|author)/i.test(tag[0])) continue
      if (/^\s*(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(attr[2])) out.push(`${tag[1]} ${attr[2]}`)
    }
  }
  return out
}

/** The service worker must never mention the sync host (it must not handle or cache those requests). */
export function findForbiddenSwContent(text) {
  return /api\.github\.com/i.test(text) ? ['service worker mentions api.github.com'] : []
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
}

function isText(buf) {
  return !buf.subarray(0, 4096).includes(0)
}

/** @returns {string[]} human-readable problems; empty when dist is fine */
export function checkDist(dir) {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return [`dist directory not found: ${dir}`]
  const problems = []
  for (const file of walk(dir)) {
    const rel = file.slice(dir.length + 1)
    const buf = readFileSync(file)
    if (!isText(buf)) continue
    const text = buf.toString('utf8')
    for (const host of findDisallowedUrls(text)) problems.push(`${rel}: URL to unexpected host ${host}`)
    if (rel === 'index.html') for (const r of findExternalResources(text)) problems.push(`${rel}: external resource ${r}`)
    if (/^(sw|workbox-[^/]+)\.js$/.test(rel)) for (const p of findForbiddenSwContent(text)) problems.push(`${rel}: ${p}`)
  }
  if (!existsSync(join(dir, 'index.html'))) problems.push('index.html missing')
  return problems
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? 'dist')
  const problems = checkDist(dir)
  if (problems.length > 0) {
    console.error('check:dist FAILED\n' + problems.map((p) => '  - ' + p).join('\n'))
    process.exit(1)
  }
  console.log('check:dist OK')
}
