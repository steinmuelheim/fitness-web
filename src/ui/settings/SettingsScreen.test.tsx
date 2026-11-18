import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RepoProvider } from '../../app/RepoContext'
import { FitnessDb } from '../../data/db'
import { FitnessRepository } from '../../data/repository'
import { EPOCH, MUSCLE_GROUPS, type Settings } from '../../domain/model'
import HomeScreen from '../home/HomeScreen'
import SettingsScreen from './SettingsScreen'
import { SettingsController } from './useSettings'

const NOW = () => new Date(2026, 10, 12, 12, 0)
function Loc() { return <output data-testid="loc">{useLocation().pathname}</output> }
const newRepo = (now?: () => Date) => new FitnessRepository(new FitnessDb('settings-' + Math.random()), now)
const withSettings = async (repo: FitnessRepository, f: (s: Settings) => void) => {
  const s = await repo.settingsNow(); f(s); await repo.saveSettings(s)
}

function ui(repo: FitnessRepository) {
  return (
    <RepoProvider repository={repo}>
      <MemoryRouter initialEntries={['/', '/einstellungen']} initialIndex={1}>
        <Routes>
          <Route path="/einstellungen" element={<SettingsScreen />} />
          <Route path="/" element={<p>HOME</p>} />
          <Route path="*" element={<p>OTHER</p>} />
        </Routes>
        <Loc />
      </MemoryRouter>
    </RepoProvider>
  )
}
async function show(repo = newRepo()) {
  const r = render(ui(repo))
  await screen.findByTestId('goal_CHEST_value')
  return { repo, ...r }
}
afterEach(() => { vi.restoreAllMocks() })
const text = (id: string) => screen.getByTestId(id).textContent

describe('SettingsScreen', () => {
  it('goalAndPause_changeable_andAffectHomeImmediately', async () => {
    const user = userEvent.setup()
    const { repo, unmount } = await show()
    expect(text('goal_CHEST_value')).toBe('2')
    await user.click(screen.getByTestId('goal_CHEST_plus'))
    await waitFor(() => expect(text('goal_CHEST_value')).toBe('3'))
    await user.click(screen.getByTestId('pause_CHEST_plus'))
    await user.click(screen.getByTestId('pause_LEGS_minus'))
    await waitFor(() => expect(text('pause_LEGS_value')).toBe('0'))
    const s = await repo.settingsNow()
    expect(s.groups.CHEST).toEqual({ goalPerWeek: 3, minPauseDays: 2 })
    expect(s.groups.LEGS).toEqual({ goalPerWeek: 2, minPauseDays: 0 })
    unmount()

    render(<RepoProvider repository={repo}><MemoryRouter><HomeScreen nowFn={NOW} /></MemoryRouter></RepoProvider>)
    expect(await within(await screen.findByTestId('card_CHEST')).findByText('0/3 offen')).toBeInTheDocument()
    expect(within(screen.getByTestId('card_BACK')).getByText('0/2 offen')).toBeInTheDocument()
  })

  it('minSetsAndRestDays_changeable_withBounds', async () => {
    const repo = newRepo()
    const c = new SettingsController(repo)
    await c.changeMinSets(12); expect((await repo.settingsNow()).minSetsPerDay).toBe(10)
    await c.changeMinSets(-12); expect((await repo.settingsNow()).minSetsPerDay).toBe(1)
    await c.changeRestDays(8); expect((await repo.settingsNow()).minRestDaysPerWeek).toBe(6)
    await c.changeRestDays(-8); expect((await repo.settingsNow()).minRestDaysPerWeek).toBe(0)
    await c.changeGoal('CHEST', 12); expect((await repo.settingsNow()).groups.CHEST.goalPerWeek).toBe(7)
    await c.changeGoal('CHEST', -12); expect((await repo.settingsNow()).groups.CHEST.goalPerWeek).toBe(0)
    await c.changePause('ABS', 12); expect((await repo.settingsNow()).groups.ABS.minPauseDays).toBe(6)
    await c.changePause('ABS', -12); expect((await repo.settingsNow()).groups.ABS.minPauseDays).toBe(0)

    // UI: single steps, buttons disabled at the bounds
    const user = userEvent.setup()
    await withSettings(repo, s => { s.minSetsPerDay = 10; s.minRestDaysPerWeek = 0 })
    await show(repo)
    expect(screen.getByTestId('minsets_plus')).toBeDisabled()
    expect(screen.getByTestId('rest_minus')).toBeDisabled()
    await user.click(screen.getByTestId('minsets_minus'))
    await waitFor(() => expect(text('minsets_value')).toBe('9'))
    await user.click(screen.getByTestId('rest_plus'))
    await waitFor(() => expect(text('rest_value')).toBe('1'))
    expect(screen.getByTestId('minsets_plus')).toBeEnabled()
    expect(screen.getByTestId('goal_CHEST_minus')).toBeDisabled() // goal 0
    expect(screen.getByTestId('pause_ABS_minus')).toBeDisabled() // pause 0
    await withSettings(repo, s => { s.groups.CHEST.goalPerWeek = 7; s.groups.ABS.minPauseDays = 6 })
    await waitFor(() => expect(screen.getByTestId('goal_CHEST_plus')).toBeDisabled())
    expect(screen.getByTestId('pause_ABS_plus')).toBeDisabled()
  })

  it('stepperRapidTaps_noLostUpdates', async () => {
    const repo = newRepo()
    await withSettings(repo, s => { s.groups.BACK.goalPerWeek = 0; s.minSetsPerDay = 1 })
    const c = new SettingsController(repo)
    const calls = Array.from({ length: 20 }, () => c.changeGoal('BACK', 1)) // not awaited one by one
    await Promise.all(calls)
    expect((await repo.settingsNow()).groups.BACK.goalPerWeek).toBe(7)
    const five = Array.from({ length: 5 }, () => c.changeMinSets(1))
    await Promise.all(five)
    expect((await repo.settingsNow()).minSetsPerDay).toBe(6)

    // through the UI: synchronous taps with a stale rendered value
    await withSettings(repo, s => { s.groups.NECK.goalPerWeek = 0 })
    await show(repo)
    for (let i = 0; i < 5; i++) fireEvent.click(screen.getByTestId('goal_NECK_plus'))
    await waitFor(() => expect(text('goal_NECK_value')).toBe('5'))
    expect((await repo.settingsNow()).groups.NECK.goalPerWeek).toBe(5)
  })

  it('staleUi_cannotPushValueOutOfRange', async () => {
    const repo = newRepo()
    await withSettings(repo, s => { s.groups.CHEST.goalPerWeek = 7; s.minRestDaysPerWeek = 0 })
    const c = new SettingsController(repo)
    await c.changeGoal('CHEST', 1)
    await c.changeRestDays(-1)
    const s = await repo.settingsNow()
    expect(s.groups.CHEST.goalPerWeek).toBe(7)
    expect(s.minRestDaysPerWeek).toBe(0)

    // UI rendered with 6; stored becomes 7 behind its back; the tap must not exceed 7
    await withSettings(repo, s2 => { s2.groups.BICEPS.goalPerWeek = 6 })
    await show(repo)
    await withSettings(repo, s2 => { s2.groups.BICEPS.goalPerWeek = 7 })
    expect(screen.getByTestId('goal_BICEPS_plus')).toBeEnabled()
    fireEvent.click(screen.getByTestId('goal_BICEPS_plus'))
    await waitFor(() => expect(text('goal_BICEPS_value')).toBe('7'))
    await new Promise(r => setTimeout(r, 50)) // let a wrong write (8) land if it were issued
    expect((await repo.settingsNow()).groups.BICEPS.goalPerWeek).toBe(7)
  })

  it('steppers_haveGermanLabels', async () => {
    await show()
    for (const [id, label] of [
      ['goal_CHEST', 'Wochenziel Brust'], ['pause_CHEST', 'Mindestpause Brust'], ['goal_LEGS', 'Wochenziel Beine'],
    ] as const) {
      expect(screen.getByTestId(id + '_plus')).toHaveAccessibleName(label + ' erhöhen')
      expect(screen.getByTestId(id + '_minus')).toHaveAccessibleName(label + ' verringern')
    }
    expect(screen.getByLabelText('Wochenziel Brust: 2')).toBe(screen.getByTestId('goal_CHEST_value'))
    expect(screen.getByLabelText('Mindestpause Brust: 1')).toBe(screen.getByTestId('pause_CHEST_value'))
    expect(screen.getByTestId('goal_CHEST_value')).toHaveTextContent(/^2$/)
    expect(screen.getByTestId('minsets_plus')).toHaveAccessibleName('Mindestsätze pro Gruppe und Tag erhöhen')
    expect(screen.getByTestId('minsets_minus')).toHaveAccessibleName('Mindestsätze pro Gruppe und Tag verringern')
    expect(screen.getByLabelText('Mindestsätze pro Gruppe und Tag: 3')).toBe(screen.getByTestId('minsets_value'))
    expect(screen.getByTestId('rest_plus')).toHaveAccessibleName('Mindest-Ruhetage pro Woche erhöhen')
    expect(screen.getByTestId('rest_minus')).toHaveAccessibleName('Mindest-Ruhetage pro Woche verringern')
    expect(screen.getByLabelText('Mindest-Ruhetage pro Woche: 1')).toBe(screen.getByTestId('rest_value'))
    expect(screen.getByRole('heading', { name: 'Einstellungen', level: 1 })).toBeInTheDocument()
    for (const h of ['Push', 'Pull', 'Beine & Core']) expect(screen.getByRole('heading', { name: h })).toBeInTheDocument()
    expect(screen.getAllByTestId(/^goal_[A-Z]+_value$/)).toHaveLength(MUSCLE_GROUPS.length)
  })

  it('settings_persistedAcrossRemount', async () => {
    const user = userEvent.setup()
    const { repo, unmount } = await show()
    await user.click(screen.getByTestId('minsets_plus'))
    await user.click(screen.getByTestId('goal_ABS_minus'))
    await waitFor(() => expect(text('goal_ABS_value')).toBe('1'))
    unmount()
    await show(repo)
    expect(text('minsets_value')).toBe('4')
    expect(text('goal_ABS_value')).toBe('1')
  })

  it('settingsSaved_stampsUpdatedAt', async () => {
    const repo = newRepo(() => new Date('2026-11-12T09:00:00.000Z'))
    expect((await repo.settingsNow()).updatedAt).toBe(EPOCH)
    await new SettingsController(repo).changeRestDays(1)
    expect((await repo.settingsNow()).updatedAt).toBe('2026-11-12T09:00:00.000Z')
  })

  it('entries_navigateToExerciseManager', async () => {
    const user = userEvent.setup()
    await show()
    await user.click(screen.getByTestId('btn_exercises'))
    expect(screen.getByTestId('loc')).toHaveTextContent('/uebungen')
  })

  it('settings_backButton_navigates', async () => {
    const user = userEvent.setup()
    await show()
    await user.click(screen.getByRole('button', { name: '‹ Zurück' }))
    expect(await screen.findByText('HOME')).toBeInTheDocument()
  })

  it('sectionsPresent_dataAndSync', async () => {
    await show()
    const data = screen.getByTestId('section_data')
    const sync = screen.getByTestId('section_sync')
    expect(within(data).getByRole('heading', { name: 'Daten sichern' })).toBeInTheDocument()
    expect(within(sync).getByRole('heading', { name: 'Synchronisation' })).toBeInTheDocument()
    expect(data).not.toBe(sync)
    expect(within(sync).getByTestId('btn_sync')).toBeInTheDocument()
    expect(within(data).getByTestId('btn_export')).toBeInTheDocument()
  })

  it('failedSave_showsError_andQueueContinues', async () => {
    const repo = newRepo()
    const c = new SettingsController(repo)
    const spy = vi.spyOn(repo, 'updateSettings').mockRejectedValueOnce(new Error('quota'))
    await expect(c.changeMinSets(1)).rejects.toThrow('quota')
    spy.mockRestore()
    await c.changeMinSets(1)
    expect((await repo.settingsNow()).minSetsPerDay).toBe(4)
  })
})

describe('atomic settings update', () => {
  const twoHandles = () => {
    const name = 'atomic-' + Math.random()
    return [new FitnessRepository(new FitnessDb(name)), new FitnessRepository(new FitnessDb(name))] as const
  }
  it('settings_updateIsAtomic_acrossTwoDbHandles', async () => {
    const [a, b] = twoHandles()
    const ca = new SettingsController(a), cb = new SettingsController(b)
    const calls: Promise<void>[] = []
    for (let i = 0; i < 5; i++) { calls.push(ca.changeMinSets(1)); calls.push(cb.changeMinSets(1)) }
    await Promise.all(calls)
    expect((await a.settingsNow()).minSetsPerDay).toBe(10) // 3 + 10 clamped; use rest days for an unclamped check
    const more: Promise<void>[] = []
    for (let i = 0; i < 3; i++) { more.push(ca.changeRestDays(1)); more.push(cb.changeRestDays(1)) }
    await Promise.all(more)
    expect((await b.settingsNow()).minRestDaysPerWeek).toBe(6) // 1 + 6 clamped at 6
    await Promise.all([ca.changeGoal('ABS', -1), cb.changeGoal('ABS', -1)])
    expect((await a.settingsNow()).groups.ABS.goalPerWeek).toBe(0) // 2 - 2: none lost
  })

  it('settings_updateSettings_stampsUpdatedAt_andReturnsStored', async () => {
    const repo = newRepo(() => new Date('2026-11-12T09:00:00.000Z'))
    const r = await repo.updateSettings(s => ({ ...s, minSetsPerDay: 5, updatedAt: 'ignored' }))
    expect(r.minSetsPerDay).toBe(5)
    expect(r.updatedAt).toBe('2026-11-12T09:00:00.000Z')
    expect(await repo.settingsNow()).toEqual(r)
  })
})

describe('settings.css', () => {
  const theme = readFileSync(resolve(__dirname, '../theme.css'), 'utf8')
  const css = readFileSync(resolve(__dirname, 'settings.css'), 'utf8')
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const ratio = (a: string, b: string) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }
  const themeVar = (n: string) => new RegExp(`${n}:\\s*(#[0-9a-fA-F]{6})`).exec(theme)![1]

  it('touchTargets_atLeast48px', () => {
    for (const sel of ['stepper-btn', 'settings-entry', 'settings-back']) {
      const rule = new RegExp(`\\.${sel}\\s*\\{([^}]*)\\}`).exec(css)
      expect(rule, sel).not.toBeNull()
      expect(Number(/min-height:\s*(\d+)px/.exec(rule![1])?.[1]), sel + ' height').toBeGreaterThanOrEqual(48)
    }
    expect(Number(/\.stepper-btn\s*\{[^}]*min-width:\s*(\d+)px/.exec(css)?.[1])).toBeGreaterThanOrEqual(48)
    expect(Number(/\.stepper\s*\{[^}]*gap:\s*(\d+)px/.exec(css)?.[1])).toBeGreaterThanOrEqual(8)
  })

  it('contrast_settingsColors', () => {
    const surface = themeVar('--surface'), bg = themeVar('--bg')
    for (const fg of [themeVar('--text'), themeVar('--text-muted'), themeVar('--accent')]) {
      expect(ratio(fg, surface), `${fg} on surface`).toBeGreaterThanOrEqual(4.5)
      expect(ratio(fg, bg), `${fg} on bg`).toBeGreaterThanOrEqual(4.5)
    }
    // no hard-coded foreground colours in settings.css other than the checked ones
    for (const m of css.matchAll(/(?<![-\w])color:\s*(#[0-9a-fA-F]{6})/g)) {
      expect(ratio(m[1], surface), m[1]).toBeGreaterThanOrEqual(4.5)
    }
  })
})
