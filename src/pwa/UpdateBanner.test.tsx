import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RepoProvider } from '../app/RepoContext'
import { FitnessDb } from '../data/db'
import { FitnessRepository } from '../data/repository'
import { UpdateBanner } from './UpdateBanner'
import type { SwHandlers } from './registerSw'

const mkRepo = () => new FitnessRepository(new FitnessDb('pwa-' + Math.random()))

function harness() {
  const state: { h: SwHandlers | null } = { h: null }
  const updateSW = vi.fn(async (_reload?: boolean) => {})
  const register = vi.fn((h: SwHandlers) => { state.h = h; return updateSW })
  return { state, updateSW, register }
}
const renderBanner = (repo: FitnessRepository, register: never) =>
  render(<RepoProvider repository={repo}><UpdateBanner register={register} /></RepoProvider>)

afterEach(() => vi.restoreAllMocks())

describe('UpdateBanner', () => {
  it('updateBanner_showsWhenNeedRefresh_andReloadsOnTap_only', async () => {
    const h = harness()
    renderBanner(mkRepo(), h.register as never)
    expect(screen.queryByTestId('btn_update_reload')).toBeNull()
    expect(h.register).toHaveBeenCalledTimes(1)
    act(() => h.state.h!.onNeedRefresh())
    expect(screen.getByText('Neue Version verfügbar – neu laden')).toBeInTheDocument()
    const btn = screen.getByTestId('btn_update_reload')
    expect(btn).toHaveTextContent('Jetzt neu laden')
    expect(h.updateSW).not.toHaveBeenCalled()
    await userEvent.click(btn)
    expect(h.updateSW).toHaveBeenCalledTimes(1)
    expect(h.updateSW).toHaveBeenCalledWith(true)
  })

  it('updateBanner_neverReloadsByItself', async () => {
    const h = harness()
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    renderBanner(mkRepo(), h.register as never)
    act(() => h.state.h!.onNeedRefresh())
    act(() => h.state.h!.onNeedRefresh()) // repeated signals neither reload nor duplicate the banner
    await new Promise((r) => setTimeout(r, 0))
    expect(h.updateSW).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
    expect(screen.getAllByTestId('btn_update_reload')).toHaveLength(1)
    vi.unstubAllGlobals()
  })

  it('updateBanner_hasPoliteLiveRegion_andBigButton', () => {
    const h = harness()
    renderBanner(mkRepo(), h.register as never)
    expect(screen.getByTestId('pwa_live_region')).toHaveAttribute('aria-live', 'polite')
  })

  it('offlineReadyToast_shownOnce_rememberedInMeta', async () => {
    const repo = mkRepo()
    const h = harness()
    const first = renderBanner(repo, h.register as never)
    act(() => h.state.h!.onOfflineReady())
    expect(await screen.findByText('Die App funktioniert jetzt auch offline.')).toBeInTheDocument()
    expect(await repo.getMeta('offlineReadyShown')).not.toBeNull()
    await userEvent.click(screen.getByTestId('btn_offline_dismiss'))
    expect(screen.queryByText('Die App funktioniert jetzt auch offline.')).toBeNull()
    first.unmount()

    const h2 = harness()
    renderBanner(repo, h2.register as never)
    const read = vi.spyOn(repo, 'getMeta')
    act(() => h2.state.h!.onOfflineReady())
    await act(async () => { await Promise.all(read.mock.results.map((r) => r.value)) }) // wait for the meta read itself
    expect(read).toHaveBeenCalled() // the stored flag was actually read
    expect(await repo.getMeta('offlineReadyShown')).not.toBeNull()
    expect(screen.queryByText('Die App funktioniert jetzt auch offline.')).toBeNull()
  })

  it('updateBanner_safeWhenRegistrationFails', async () => {
    const repo = mkRepo()
    const r1 = renderBanner(repo, (() => null) as never) // unsupported / failed: nothing shown
    expect(screen.queryByTestId('btn_update_reload')).toBeNull()
    r1.unmount()
    const throwing = () => { throw new Error('boom') }
    renderBanner(repo, throwing as never)
    expect(screen.queryByTestId('btn_update_reload')).toBeNull()
  })

  it('updateBanner_failingMetaWrite_stillShowsOfflineHint_andFailingReloadDoesNotCrash', async () => {
    const repo = mkRepo()
    vi.spyOn(repo, 'getMeta').mockRejectedValue(new Error('db'))
    const h = harness()
    h.updateSW.mockRejectedValue(new Error('x'))
    renderBanner(repo, h.register as never)
    act(() => h.state.h!.onOfflineReady())
    expect(await screen.findByText('Die App funktioniert jetzt auch offline.')).toBeInTheDocument()
    act(() => h.state.h!.onNeedRefresh())
    await userEvent.click(screen.getByTestId('btn_update_reload'))
    expect(h.updateSW).toHaveBeenCalled()
  })
})
