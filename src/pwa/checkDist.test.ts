import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ALLOWED_HOSTS, checkDist, findDisallowedUrls, findExternalResources, findForbiddenSwContent } from '../../scripts/check-dist.mjs'

describe('check-dist', () => {
  it('checkDist_failsOnUnknownHost_passesOnAllowlist_andFlagsExternalIndexResources', () => {
    expect(findDisallowedUrls('fetch("https://api.github.com/repos/x") xmlns="http://www.w3.org/2000/svg"')).toEqual([])
    expect(findDisallowedUrls('see https://react.dev/errors/1 and http://localhost')).toEqual([])
    expect(findDisallowedUrls('x = "https://evil.example.com/a.js"')).toEqual(['evil.example.com'])
    expect(findDisallowedUrls('https://api.github.com.evil.com/x')).toEqual(['api.github.com.evil.com'])
    expect(findDisallowedUrls('http://fonts.googleapis.com/css https://cdn.jsdelivr.net/x')).toEqual(['fonts.googleapis.com', 'cdn.jsdelivr.net'])
    expect(ALLOWED_HOSTS).toEqual(expect.arrayContaining(['api.github.com', 'www.w3.org']))
    expect(ALLOWED_HOSTS.length).toBeLessThanOrEqual(8)

    const ok = '<link rel="stylesheet" href="/fitness-web/assets/a.css"><script type="module" src="/fitness-web/a.js"></script><img src="/fitness-web/i.png">'
    expect(findExternalResources(ok)).toEqual([])
    const bad = [
      '<script src="https://cdn.example.com/x.js"></script>',
      '<link rel="stylesheet" href="//fonts.example.com/f.css">',
      '<link rel="preload" as="font" href="http://x.example/f.woff2">',
      '<img src=\'https://x.example/i.png\'>',
    ]
    for (const b of bad) expect(findExternalResources(b).length).toBe(1)
    expect(findExternalResources('<a href="https://example.com">x</a>')).toEqual([]) // plain links are not resources

    expect(findForbiddenSwContent('precacheAndRoute([]);new NavigationRoute()')).toEqual([])
    expect(findForbiddenSwContent('fetch("https://api.github.com/x")').length).toBe(1)
  })

  it('checkDist_scansDirectory_andReportsProblems', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dist-'))
    mkdirSync(join(dir, 'assets'))
    writeFileSync(join(dir, 'index.html'), '<script type="module" src="/a.js"></script>')
    writeFileSync(join(dir, 'assets', 'a.js'), 'const u="https://api.github.com";')
    writeFileSync(join(dir, 'sw.js'), 'precache')
    writeFileSync(join(dir, 'p.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0xff])) // binary: skipped
    expect(checkDist(dir)).toEqual([])

    writeFileSync(join(dir, 'assets', 'b.js'), 'x="https://tracker.example.org/p"')
    writeFileSync(join(dir, 'index.html'), '<script src="https://cdn.example.com/x.js"></script>')
    writeFileSync(join(dir, 'sw.js'), 'fetch("https://api.github.com")')
    const problems = checkDist(dir)
    expect(problems.some((p: string) => p.includes('tracker.example.org') && p.includes('b.js'))).toBe(true)
    expect(problems.some((p: string) => p.includes('index.html') && p.includes('cdn.example.com'))).toBe(true)
    expect(problems.some((p: string) => p.includes('sw.js'))).toBe(true)
    expect(checkDist(join(dir, 'missing')).length).toBeGreaterThan(0)
  })

  it('checkDist_flagsWebSocketUrls', () => {
    expect(findDisallowedUrls('new WebSocket("wss://live.example.net/socket")')).toEqual(['live.example.net'])
    expect(findDisallowedUrls("const s = 'ws://10.0.0.5:8080/x'; const t = `WSS://Push.Example.com`")).toEqual(['10.0.0.5', 'push.example.com'])
    expect(findDisallowedUrls('wss://api.github.com/x')).toEqual([]) // same allowlist as http(s)
    const dir = mkdtempSync(join(tmpdir(), 'dist-ws-'))
    writeFileSync(join(dir, 'index.html'), '<script type="module" src="/a.js"></script>')
    writeFileSync(join(dir, 'a.js'), 'new WebSocket("wss://telemetry.example.io")')
    expect(checkDist(dir)).toEqual(['a.js: URL to unexpected host telemetry.example.io'])
  })
})
