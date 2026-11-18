import { act, render } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { ROUTES, useGuardedNavigate } from './nav'

type Nav = ReturnType<typeof useGuardedNavigate>
function Probe({ onNav, onLoc }: { onNav: (n: Nav) => void; onLoc: (p: string) => void }) {
  const nav = useGuardedNavigate()
  onNav(nav)
  onLoc(useLocation().pathname)
  return null
}
function setup(initial: string[], index?: number) {
  let nav!: Nav
  let path = ''
  render(
    <MemoryRouter initialEntries={initial} initialIndex={index}>
      <Probe onNav={n => { nav = n }} onLoc={p => { path = p }} />
    </MemoryRouter>,
  )
  return { nav: () => nav, path: () => path }
}

describe('nav', () => {
  it('doubleTapNavigation_pushesOnce', () => {
    const t = setup(['/'])
    act(() => { t.nav().go(ROUTES.workout); t.nav().go(ROUTES.workout) })
    expect(t.path()).toBe('/training')
    act(() => { t.nav().popIfCurrent('/training') })
    // a single back leads to Home, not out of history: only one entry was pushed
    expect(t.path()).toBe('/')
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
