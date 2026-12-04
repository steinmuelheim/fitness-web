import { act, render } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { ROUTES, useGuardedNavigate } from './nav'

type Nav = ReturnType<typeof useGuardedNavigate>
function Probe({ onNav, onLoc, onSearch }: { onNav: (n: Nav) => void; onLoc: (p: string) => void; onSearch: (s: string) => void }) {
  const nav = useGuardedNavigate()
  onNav(nav)
  const loc = useLocation()
  onLoc(loc.pathname)
  onSearch(loc.search)
  return null
}
function setup(initial: string[], index?: number) {
  let nav!: Nav
  let path = ''
  let search = ''
  render(
    <MemoryRouter initialEntries={initial} initialIndex={index}>
      <Probe onNav={n => { nav = n }} onLoc={p => { path = p }} onSearch={q => { search = q }} />
    </MemoryRouter>,
  )
  return { nav: () => nav, path: () => path, search: () => search }
}

describe('nav', () => {
  afterEach(() => { window.history.replaceState(null, '') })

  it('popIfCurrent_withoutHistory_fallsBackToHome', () => {
    window.history.replaceState({ idx: 0 }, '')
    const t = setup(['/training'])
    act(() => { t.nav().popIfCurrent('/training') })
    expect(t.path()).toBe('/')
  })

  it('go_samePathWithDifferentSearch_isNotSwallowedForever', () => {
    const t = setup(['/training'])
    act(() => { t.nav().go('/training?a=1') })
    expect(t.search()).toBe('?a=1')
    act(() => { t.nav().popIfCurrent('/training') })
    expect(t.search()).toBe('')
    act(() => { t.nav().go('/training?a=1') })
    expect(t.search()).toBe('?a=1')
  })

  it('doubleTapNavigation_pushesOnce', () => {
    const t = setup(['/'])
    act(() => { t.nav().go(ROUTES.workout); t.nav().go(ROUTES.workout) })
    expect(t.path()).toBe('/training')
    act(() => { t.nav().popIfCurrent('/training') })
    // a single back leads to Home, not out of history: only one entry was pushed
    expect(t.path()).toBe('/')
  })

  it('go_replace_dropsCurrentEntryAndKeepsDoubleTapGuard', () => {
    const t = setup(['/uebungen', '/training'], 1)
    act(() => { t.nav().go(ROUTES.home, { replace: true }); t.nav().go(ROUTES.home, { replace: true }) })
    expect(t.path()).toBe('/')
    act(() => { t.nav().popIfCurrent(ROUTES.home) })
    expect(t.path()).toBe('/uebungen') // Back skips the replaced /training entry
  })

  it('popIfCurrent_doesNotPopWhenRouteChanged', () => {
    const t = setup(['/', '/training', '/trainings'], 2)
    act(() => { t.nav().popIfCurrent('/training') })
    expect(t.path()).toBe('/trainings')
    act(() => { t.nav().popIfCurrent('/trainings') })
    expect(t.path()).toBe('/training')
  })

  it('popIfCurrent_ignoresDoubleCall', () => {
    const t = setup(['/', '/training', '/trainings'], 2)
    act(() => { t.nav().popIfCurrent('/trainings'); t.nav().popIfCurrent('/trainings') })
    expect(t.path()).toBe('/training')
  })

  it('ROUTES builds paths', () => {
    expect(ROUTES.quickEdit('a')).toBe('/schnell/a')
    expect(ROUTES.workoutDetail('b')).toBe('/trainings/b')
    expect(ROUTES.exerciseHistory('c')).toBe('/verlauf/c')
  })
})
