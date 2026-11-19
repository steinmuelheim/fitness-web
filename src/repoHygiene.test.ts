import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '..')
const SCANNED = ['README.md', 'index.html', 'package.json', 'vite.config.ts', 'pwa.config.ts', 'tsconfig.json', '.gitignore', 'docs', 'src', 'scripts', '.github', 'public']
const TEXT = /\.(md|ts|tsx|mjs|js|json|yml|yaml|html|css|svg|txt|webmanifest)$|^\.gitignore$/

function files(p: string): string[] {
  if (!existsSync(p)) return []
  if (statSync(p).isFile()) return [p]
  return readdirSync(p, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' ? [] : files(join(p, e.name))))
}

// built from parts so that this file does not match itself
const PERSONAL = [
  new RegExp(['', 'Users', '[A-Za-z0-9._-]+'].join('/')), // macOS home: /Users/<name>
  new RegExp(['[A-Za-z]:', 'Users', ''].join('\\\\'), 'i'), // Windows home (drive letter, colon, backslash, Users, backslash)
  new RegExp('(?<![\\w.~])' + ['', 'home', '[a-z][\\w.-]*', ''].join('/')), // Linux home: /home/<name>/ (not ../home/)
]

describe('repository hygiene', () => {
  it('repo_containsNoPersonalPaths', () => {
    const all = SCANNED.flatMap((p) => files(join(ROOT, p))).filter((f) => TEXT.test(f.split('/').pop()!))
    expect(all.length).toBeGreaterThan(100)
    const hits: string[] = []
    for (const f of all) {
      readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        for (const re of PERSONAL) if (re.test(line)) hits.push(`${relative(ROOT, f)}:${i + 1}: ${line.trim().slice(0, 120)}`)
      })
    }
    expect(hits).toEqual([])
  })

  it('personalPathPatterns_matchTheForbiddenForms', () => {
    const bad = ['/' + 'Users/matthias/x', 'C:' + '\\Users\\m\\x', 'see /' + 'home/alice/project']
    const ok = ["import x from '../" + "home/homeState'", 'src/ui/' + 'home/useHomeState.ts', '~/fitness-app/docs']
    for (const s of bad) expect(PERSONAL.some((re) => re.test(s)), s).toBe(true)
    for (const s of ok) expect(PERSONAL.some((re) => re.test(s)), s).toBe(false)
  })
})
