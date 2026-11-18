import { render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FitnessDb } from '../data/db'
import { FitnessRepository } from '../data/repository'
import AppRoot from './AppRoot'
import { RepoProvider } from './RepoContext'

const mkRepo = () => new FitnessRepository(new FitnessDb('app-' + Math.random()))
const renderApp = (repo: FitnessRepository) =>
  render(<RepoProvider repository={repo}><AppRoot /></RepoProvider>)

afterEach(() => { vi.restoreAllMocks() })

describe('AppRoot', () => {
  it('appRoot_seedsOnFirstStart_andNeverCrashesOnSeedError', async () => {
    window.location.hash = '#/'
    const repo = mkRepo()
    const ok = vi.spyOn(repo, 'seedIfEmpty')
    const a = renderApp(repo)
    expect(await screen.findByRole('heading', { name: 'Diese Woche' })).toBeInTheDocument()
    expect(ok).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Startübungen konnten nicht angelegt werden')).toBeNull()
    a.unmount()

    const bad = mkRepo()
    vi.spyOn(bad, 'seedIfEmpty').mockRejectedValue(new Error('quota'))
    renderApp(bad)
    expect(await screen.findByText('Startübungen konnten nicht angelegt werden')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Diese Woche' })).toBeInTheDocument()
  })

  it('appRoot_rendersEachRoutePlaceholder', async () => {
    const cases: [string, string][] = [
      ['/', 'Diese Woche'], ['/training', 'Training'], ['/schnell', 'Training als erledigt eintragen'],
      ['/schnell/abc', 'Eintrag bearbeiten'], ['/trainings', 'Trainings'],
      ['/trainings/abc', 'Training bearbeiten'],
      ['/einstellungen', 'Einstellungen'], ['/uebungen', 'Übungen'],
    ]
    for (const [path, title] of cases) {
      window.location.hash = '#' + path
      const r = renderApp(mkRepo())
      expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument()
      r.unmount()
    }
  })

  it('appRoot_rendersExerciseHistoryRoute', async () => {
    window.location.hash = '#/verlauf/xyz'
    renderApp(mkRepo())
    expect(await screen.findByText('Übung nicht gefunden')).toBeInTheDocument()
  })

  it('rootAppliesSafeAreaPadding', () => {
    window.location.hash = '#/'
    const css = readFileSync(resolve(__dirname, '../ui/theme.css'), 'utf8')
    const rule = /\.app-root\s*\{[^}]*\}/.exec(css)?.[0] ?? ''
    expect(rule).toContain('env(safe-area-inset-top)')
    expect(rule).toContain('env(safe-area-inset-right)')
    expect(rule).toContain('env(safe-area-inset-bottom)')
    expect(rule).toContain('env(safe-area-inset-left)')
    expect(css).toContain('color-scheme: dark')
    renderApp(mkRepo())
    expect(screen.getByTestId('app-root')).toHaveClass('app-root')
  })
})

describe('AppRoot persistent storage', () => {
  it('persistentStorage_calledOnceAtStart', async () => {
    window.location.hash = '#/'
    const storage = { persisted: vi.fn(async () => false), persist: vi.fn(async () => true) }
    const repo = mkRepo()
    const r = render(<RepoProvider repository={repo}><AppRoot storage={storage} /></RepoProvider>)
    expect(await screen.findByRole('heading', { name: 'Diese Woche' })).toBeInTheDocument()
    r.rerender(<RepoProvider repository={repo}><AppRoot storage={storage} /></RepoProvider>)
    expect(storage.persist).toHaveBeenCalledTimes(1)
  })

  it('persistentStorage_throwingStorage_doesNotCrashStart', async () => {
    window.location.hash = '#/'
    const storage = { persisted: vi.fn(async () => { throw new Error('x') }), persist: vi.fn(async () => { throw new Error('y') }) }
    renderApp(mkRepo())
    render(<RepoProvider repository={mkRepo()}><AppRoot storage={storage} /></RepoProvider>)
    expect((await screen.findAllByRole('heading', { name: 'Diese Woche' })).length).toBeGreaterThan(0)
  })
})
