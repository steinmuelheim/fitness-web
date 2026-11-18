import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { RepoProvider } from '../../app/RepoContext'
import { FitnessDb } from '../../data/db'
import { FitnessRepository } from '../../data/repository'
import type { Exercise, Workout } from '../../domain/model'
import ExerciseHistoryScreen from './ExerciseHistoryScreen'

const T0 = '2026-11-01T10:00:00.000Z'
const bench: Exercise = { id: 'bench', name: 'Bankdrücken', group: 'CHEST', kind: 'WEIGHT_REPS', archived: false, updatedAt: T0 }
const pullups: Exercise = { id: 'pull', name: 'Klimmzüge', group: 'BACK', kind: 'REPS_ONLY', archived: false, updatedAt: T0 }
let n = 0

function session(ex: string, day: number, weightKg: number | null, reps = 1, finished = true): Workout {
  n++
  const startedAt = `2026-11-${String(day).padStart(2, '0')}T10:00:00.000Z`
  return {
    id: 'w' + n, date: `2026-11-${String(day).padStart(2, '0')}`, startedAt, finishedAt: finished ? startedAt : null,
    exerciseOrder: [ex], sets: [{ id: 's' + n, exerciseId: ex, weightKg, reps, done: true }], quick: null, updatedAt: startedAt,
  }
}
const benchSessions = (...w: number[]) => w.map((kg, i) => session('bench', i + 1, kg))

async function show(exercises: Exercise[], workouts: Workout[], id = 'bench', prep?: (repo: FitnessRepository) => void) {
  const repo = new FitnessRepository(new FitnessDb('hist-' + Math.random()))
  await repo.saveExercises(exercises)
  for (const w of workouts) await repo.saveWorkout(w)
  prep?.(repo)
  render(
    <RepoProvider repository={repo}>
      <MemoryRouter initialEntries={['/', '/verlauf/' + id]} initialIndex={1}>
        <Routes>
          <Route path="/verlauf/:exerciseId" element={<ExerciseHistoryScreen />} />
          <Route path="/" element={<p>HOME</p>} />
        </Routes>
      </MemoryRouter>
    </RepoProvider>,
  )
  return repo
}
const text = (id: string) => screen.getByTestId(id).textContent
const has = (id: string) => screen.queryByTestId(id) !== null
const e1rmVsWeight = () => [session('bench', 1, 100, 3), session('bench', 2, 100, 6)] // e1rm 110 / 120, weight 100 / 100

describe('ExerciseHistoryScreen', () => {
  it('defaultMode_isEstimatedMax_andChipIsSelected', async () => {
    await show([bench], e1rmVsWeight())
    await screen.findByTestId('history_chart')
    expect(text('history_title')).toBe('Bankdrücken')
    expect(text('history_group')).toBe('BRUST')
    expect(text('history_values')).toBe('Letzter Wert: 120 kg · Bestwert: 120 kg')
    expect(screen.getByTestId('metric_toggle_e1rm')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('metric_toggle_weight')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('metric_toggle_e1rm')).toHaveTextContent('Geschätztes Maximum')
    expect(screen.getByRole('button', { name: 'Höchstes Gewicht' })).toBe(screen.getByTestId('metric_toggle_weight'))
  })

  it('toggleSwitchesSeries_toWeightOnly_andUpdatesSelectedState', async () => {
    const user = userEvent.setup()
    await show([bench], e1rmVsWeight())
    await screen.findByTestId('history_chart')
    await user.click(screen.getByTestId('metric_toggle_weight'))
    expect(text('history_values')).toBe('Letzter Wert: 100 kg · Bestwert: 100 kg')
    expect(screen.getByTestId('history_chart')).toHaveAttribute('aria-label', 'Verlauf Bankdrücken, Höchstes Gewicht, 2 Trainings, von 100 bis 100 kg')
    expect(screen.getByTestId('metric_toggle_weight')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('metric_toggle_e1rm')).toHaveAttribute('aria-pressed', 'false')
    await user.click(screen.getByTestId('metric_toggle_e1rm'))
    expect(text('history_values')).toBe('Letzter Wert: 120 kg · Bestwert: 120 kg')
    expect(screen.getByTestId('metric_toggle_e1rm')).toHaveAttribute('aria-pressed', 'true')
  })

  it('repsOnlyExercise_hasNoToggle_andUsesReps', async () => {
    await show([pullups], [session('pull', 1, null, 20), session('pull', 2, null, 25)], 'pull')
    await screen.findByTestId('history_chart')
    expect(has('metric_toggle_e1rm')).toBe(false)
    expect(has('metric_toggle_weight')).toBe(false)
    expect(text('history_values')).toBe('Letzter Wert: 25 Wdh. · Bestwert: 25 Wdh.')
    expect(screen.getByTestId('history_chart')).toHaveAttribute('aria-label', 'Verlauf Klimmzüge, Wiederholungen, 2 Trainings, von 20 bis 25 Wdh.')
    expect(text('history_group')).toBe('RÜCKEN')
  })

  it('selectedSeriesDrivesHints', async () => {
    const user = userEvent.setup()
    // weight stays 100 (stagnates 5 sessions), estimated max rises every session
    const ws = [3, 4, 5, 6, 7, 8].map((reps, i) => session('bench', i + 1, 100, reps))
    await show([bench], ws)
    await screen.findByTestId('history_chart')
    expect(text('history_best_hint')).toBe('Neuer Bestwert im letzten Training')
    expect(has('history_stagnation_hint')).toBe(false)
    await user.click(screen.getByTestId('metric_toggle_weight'))
    expect(text('history_stagnation_hint')).toBe('Seit 5 Trainings kein Fortschritt')
    expect(has('history_best_hint')).toBe(false)
    await user.click(screen.getByTestId('metric_toggle_e1rm'))
    expect(text('history_best_hint')).toBe('Neuer Bestwert im letzten Training')
    expect(has('history_stagnation_hint')).toBe(false)
  })

  it('stagnationHint_appearsFromFourSessionsWithoutProgress', async () => {
    await show([bench], benchSessions(100, 90, 90, 90, 90))
    await screen.findByTestId('history_chart')
    expect(text('history_stagnation_hint')).toBe('Seit 4 Trainings kein Fortschritt')
    expect(has('history_best_hint')).toBe(false)
  })

  it('stagnationHint_absentAtThreeSessions', async () => {
    await show([bench], benchSessions(100, 90, 90, 90))
    await screen.findByTestId('history_chart')
    expect(has('history_stagnation_hint')).toBe(false)
    expect(has('history_best_hint')).toBe(false)
  })

  it('newBestHint_whenLastSessionImproves', async () => {
    await show([bench], benchSessions(90, 95, 92.5, 97.5))
    await screen.findByTestId('history_chart')
    expect(text('history_best_hint')).toBe('Neuer Bestwert im letzten Training')
    expect(has('history_stagnation_hint')).toBe(false)
    expect(text('history_values')).toBe('Letzter Wert: 97,5 kg · Bestwert: 97,5 kg')
  })

  it('lessThanTwoPoints_showsTooLittleData', async () => {
    await show([bench], benchSessions(90))
    await screen.findByTestId('history_too_little_data')
    expect(text('history_too_little_data')).toBe('Noch zu wenig Daten')
    expect(has('history_chart')).toBe(false)
    expect(has('history_stagnation_hint')).toBe(false)
    expect(has('history_best_hint')).toBe(false)
  })

  it('chartContentDescription_summarizesSeries', async () => {
    await show([bench], benchSessions(80, 82.5, 85, 90, 92.5))
    const chart = await screen.findByTestId('history_chart')
    expect(chart).toHaveAttribute('role', 'img')
    expect(chart).toHaveAttribute('aria-label', 'Verlauf Bankdrücken, Geschätztes Maximum, 5 Trainings, von 80 bis 92,5 kg')
    expect(chart.querySelectorAll('circle')).toHaveLength(5)
    expect(chart.querySelectorAll('polyline')).toHaveLength(1)
    expect(chart.querySelectorAll('line.chart-grid')).toHaveLength(3)
    expect(chart.getAttribute('viewBox')).toBeTruthy()
  })

  it('yLabels_areThreeNiceTicks', async () => {
    await show([bench], benchSessions(80, 92.5))
    const chart = await screen.findByTestId('history_chart')
    expect([...chart.querySelectorAll('.chart-ylabel')].map(t => t.textContent)).toEqual(['80', '85', '90'])
  })

  it('yLabels_repsOnly_niceIntegers_20to25', async () => {
    await show([pullups], [session('pull', 1, null, 20), session('pull', 2, null, 25)], 'pull')
    const chart = await screen.findByTestId('history_chart')
    expect([...chart.querySelectorAll('.chart-ylabel')].map(t => t.textContent)).toEqual(['20', '22', '24'])
  })

  it('yLabels_repsOnly_areIntegers', async () => {
    await show([pullups], [session('pull', 1, null, 3), session('pull', 2, null, 4)], 'pull')
    const chart = await screen.findByTestId('history_chart')
    const labels = [...chart.querySelectorAll('.chart-ylabel')].map(t => t.textContent!)
    expect(labels).toEqual(['2', '3', '4']) // 0,5 steps would be nicer but reps are whole numbers
  })

  it('historyError_whenObserverFailsBeforeFirstLoad', async () => {
    await show([bench], [], 'bench', repo => {
      vi.spyOn(repo, 'observeExercises').mockImplementation((_cb, onError) => { queueMicrotask(() => onError?.(new Error('boom'))); return () => {} })
    })
    expect(await screen.findByTestId('history_error')).toHaveTextContent('Verlauf konnte nicht geladen werden.')
    expect(has('history_title')).toBe(false)
  })

  it('archivedExercise_stillShowsHistory', async () => {
    await show([{ ...bench, archived: true }], benchSessions(80, 85))
    await screen.findByTestId('history_chart')
    expect(text('history_title')).toBe('Bankdrücken')
    expect(has('history_not_found')).toBe(false)
  })

  it('unknownExercise_showsNotFound', async () => {
    await show([bench], [], 'nope')
    await screen.findByTestId('history_not_found')
    expect(text('history_not_found')).toBe('Übung nicht gefunden')
    expect(has('history_title')).toBe(false)
  })

  it('runningWorkoutSets_areIncludedLikeHomeRecords', async () => {
    await show([bench], [session('bench', 1, 80), session('bench', 2, 100, 1, false)])
    await screen.findByTestId('history_chart')
    expect(text('history_values')).toBe('Letzter Wert: 100 kg · Bestwert: 100 kg')
  })

  it('valuesLine_formatsLatestAndBest', async () => {
    await show([bench], benchSessions(100, 92.5))
    await screen.findByTestId('history_chart')
    expect(text('history_values')).toBe('Letzter Wert: 92,5 kg · Bestwert: 100 kg')
  })

  it('valuesLine_roundsEstimatedMaxToOneDecimal', async () => {
    await show([bench], [session('bench', 1, 80, 5), session('bench', 2, 82.5, 7)]) // 93.33 / 101.75
    await screen.findByTestId('history_chart')
    expect(text('history_values')).toBe('Letzter Wert: 101,8 kg · Bestwert: 101,8 kg')
  })

  it('xLabels_firstAndLastDate', async () => {
    await show([bench], [session('bench', 3, 80), session('bench', 9, 85), session('bench', 21, 90)])
    const chart = await screen.findByTestId('history_chart')
    expect([...chart.querySelectorAll('.chart-xlabel')].map(t => t.textContent)).toEqual(['03.11.', '21.11.'])
  })

  it('backButton_navigatesBack', async () => {
    const user = userEvent.setup()
    await show([bench], benchSessions(80, 85))
    await user.click(await screen.findByTestId('btn_back'))
    await screen.findByText('HOME')
  })

  it('loading_showsLadeText', async () => {
    await show([bench], benchSessions(80, 85))
    expect(screen.getByText('Lädt …')).toBeInTheDocument()
    await screen.findByTestId('history_chart')
    expect(screen.queryByText('Lädt …')).toBeNull()
  })

  it('liveUpdate_whenNewWorkoutSaved', async () => {
    const repo = await show([bench], benchSessions(80, 85))
    await screen.findByTestId('history_chart')
    expect(text('history_values')).toBe('Letzter Wert: 85 kg · Bestwert: 85 kg')
    await repo.saveWorkout(session('bench', 10, 90))
    await waitFor(() => expect(text('history_values')).toBe('Letzter Wert: 90 kg · Bestwert: 90 kg'))
    expect(screen.getByTestId('history_chart')).toHaveAttribute('aria-label', expect.stringContaining('3 Trainings'))
  })

  it('chartColors_meetContrast', () => {
    const read = (f: string) => readFileSync(resolve(__dirname, f), 'utf8')
    const theme = read('../theme.css'), css = read('history-chart.css')
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const ratio = (a: string, b: string) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }
    const themeVar = (name: string) => new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`).exec(theme)![1]
    const rule = (sel: string) => new RegExp(`${sel.replace(/\./g, '\\.')}\\s*\\{([^}]*)\\}`).exec(css)![1]
    const colorOf = (sel: string, prop: string) => {
      const m = new RegExp(`${prop}:\\s*var\\((--[a-z-]+)\\)`).exec(rule(sel))
      expect(m, `${sel} uses a theme variable for ${prop}`).not.toBeNull()
      return themeVar(m![1])
    }
    const bg = themeVar('--surface')
    expect(ratio(colorOf('.chart-line', 'stroke'), bg)).toBeGreaterThanOrEqual(3)
    expect(ratio(colorOf('.chart-point', 'fill'), bg)).toBeGreaterThanOrEqual(3)
    expect(ratio(colorOf('.chart-ylabel', 'fill'), bg)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(colorOf('.chart-xlabel', 'fill'), bg)).toBeGreaterThanOrEqual(4.5)
    const chipOn = rule('.hist-chip\\[aria-pressed=\'true\'\]')
    expect(chipOn).toContain('var(--on-accent)')
    expect(ratio(themeVar('--on-accent'), themeVar('--accent'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(themeVar('--text'), bg)).toBeGreaterThanOrEqual(4.5) // unpressed chip: inherited text on --surface
    expect(Number(/\.chart-ylabel\s*\{[^}]*font-size:\s*([\d.]+)px/.exec(css)![1])).toBeGreaterThanOrEqual(12)
    const page = themeVar('--bg')
    expect(ratio(colorOf('.hist-hint-warn', 'color'), page)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(colorOf('.hist-hint-best', 'color'), page)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(themeVar('--text-muted'), page)).toBeGreaterThanOrEqual(4.5)
  })
})
