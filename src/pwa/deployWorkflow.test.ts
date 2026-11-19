import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(__dirname, '../..')
const yml = readFileSync(resolve(root, '.github/workflows/deploy.yml'), 'utf8')
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }

describe('deploy workflow', () => {
  it('deployWorkflow_hasPagesPermissions_baseFromRepoName_andChecks', () => {
    expect(yml).toMatch(/on:\s*\n\s+push:\s*\n\s+branches: \[main\]/)
    expect(yml).toContain('workflow_dispatch:')
    expect(yml).toMatch(/permissions:\s*\n\s+contents: read\s*\n\s+pages: write\s*\n\s+id-token: write/)
    expect(yml).toMatch(/concurrency:\s*\n\s+group: pages/)
    expect(yml).toContain('VITE_BASE: /${{ github.event.repository.name }}/')
    expect(yml).toMatch(/node-version: 24\n/) // jsdom needs Node >= 22.22; 24 is the current LTS

    const order = ['npm ci', 'npm run typecheck', 'npm run test', 'npm run build', 'npm run check:dist', 'actions/configure-pages', 'actions/upload-pages-artifact']
    const idx = order.map((s) => yml.indexOf(s))
    expect(idx.every((i) => i >= 0)).toBe(true)
    expect([...idx].sort((a, b) => a - b)).toEqual(idx)
    // VITE_BASE belongs to the build step only
    const buildStep = yml.slice(yml.indexOf('npm run build'), yml.indexOf('npm run check:dist'))
    expect(buildStep).toContain('VITE_BASE')
    expect(yml).toMatch(/path: dist/)
    expect(yml).toMatch(/deploy:\s*\n\s+needs: build/)
    expect(yml).toContain('actions/deploy-pages@v4')

    // every action is pinned to a major version
    const uses = [...yml.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1])
    expect(uses.length).toBeGreaterThanOrEqual(5)
    for (const u of uses) expect(u).toMatch(/^actions\/[a-z-]+@v\d+$/)

    expect(pkg.scripts['check:dist']).toBe('node scripts/check-dist.mjs')
    expect(pkg.scripts.icons).toBe('node scripts/generate-icons.mjs')
  })
})
