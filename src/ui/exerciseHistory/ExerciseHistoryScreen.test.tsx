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

describe('ExerciseHistoryScreen', () => {
  it('twoCharts_weightAndReps_withHeadings_andNoToggle', async () => {
    await show([bench], [session('bench', 1, 100, 3), session('bench', 2, 100, 6)])
    await screen.findByTestId('history_chart_weight')
    expect(text('history_title')).toBe('Bankdrücken')
    expect(text('history_group')).toBe('BRUST')
    expect(screen.getByRole('heading', { name: 'Gewicht (kg)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Wiederholungen' })).toBeInTheDocument()
    expect(text('history_values_weight')).toBe('Letzter Wert: 100 kg · Bestwert: 100 kg')
    expect(text('history_values_reps')).toBe('Letzter Wert: 6 Wdh. · Bestwert: 6 Wdh.')
    expect(screen.getByTestId('history_chart_weight')).toHaveAttribute('aria-label', 'Verlauf Bankdrücken, Gewicht, 2 Trainings, von 100 bis 100 kg')
    expect(screen.getByTestId('history_chart_reps')).toHaveAttribute('aria-label', 'Verlauf Bankdrücken, Wiederholungen des schwersten Satzes, 2 Trainings, von 3 bis 6 Wdh.')
    expect(has('metric_toggle_e1rm')).toBe(false)
    expect(has('metric_toggle_weight')).toBe(false)
    expect(screen.queryByText(/Geschätztes Maximum/)).toBeNull()
  })

  it('weightEqualRepsRise_repsChartRises_weightChartFlat', async () => {
    await show([bench], [session('bench', 1, 100, 3), session('bench', 2, 100, 5), session('bench', 3, 100, 8)])
    const w = await screen.findByTestId('history_chart_weight')
    const r = screen.getByTestId('history_chart_reps')
    const ys = (svg: HTMLElement) => [...svg.querySelectorAll('circle')].map(c => Number(c.getAttribute('cy')))
    expect(new Set(ys(w)).size).toBe(1)
    const ry = ys(r)
    expect(ry[0]).toBeGreaterThan(ry[1])
    expect(ry[1]).toBeGreaterThan(ry[2])
    expect(text('history_values_weight')).toBe('Letzter Wert: 100 kg · Bestwert: 100 kg')
    expect(text('history_values_reps')).toBe('Letzter Wert: 8 Wdh. · Bestwert: 8 Wdh.')
  })

  it('repsChart_usesRepsOfHeaviestSet', async () => {
    const s1 = session('bench', 1, 90, 3)
    s1.sets.push({ id: 'x1', exerciseId: 'bench', weightKg: 60, reps: 15, done: true })
    await show([bench], [s1, session('bench', 2, 90, 5)])
    await screen.findByTestId('history_chart_reps')
    expect(screen.getByTestId('history_chart_reps')).toHaveAttribute('aria-label', expect.stringContaining('von 3 bis 5 Wdh.'))
  })

  it('repsOnlyExercise_showsOnlyRepsChart', async () => {
    await show([pullups], [session('pull', 1, null, 20), session('pull', 2, null, 25)], 'pull')
    await screen.findByTestId('history_chart_reps')
    expect(has('history_chart_weight')).toBe(false)
    expect(has('history_values_weight')).toBe(false)
    expect(screen.queryByRole('heading', { name: 'Gewicht (kg)' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Wiederholungen' })).toBeInTheDocument()
    expect(text('history_values_reps')).toBe('Letzter Wert: 25 Wdh. · Bestwert: 25 Wdh.')
    expect(screen.getByTestId('history_chart_reps')).toHaveAttribute('aria-label', 'Verlauf Klimmzüge, Wiederholungen, 2 Trainings, von 20 bis 25 Wdh.')
    expect(text('history_group')).toBe('RÜCKEN')
  })

  it('hints_repsRiseAtEqualWeight_countsAsProgress', async () => {
    // weight stays 100 while reps rise every session: progress in the reps series
    const ws = [3, 4, 5, 6, 7, 8].map((reps, i) => session('bench', i + 1, 100, reps))
    await show([bench], ws)
    await screen.findByTestId('history_chart_weight')
    expect(has('history_stagnation_hint')).toBe(false)
    expect(text('history_best_hint')).toBe('Neuer Bestwert im letzten Training')
  })

  it('hints_sameWeightSameReps_stagnates', async () => {
    const ws = [8, 8, 8, 8, 8].map((reps, i) => session('bench', i + 1, 100, reps))
    await show([bench], ws)
    await screen.findByTestId('history_chart_weight')
    expect(text('history_stagnation_hint')).toBe('Seit 4 Trainings kein Fortschritt')
  })

  it('repsOnly_hintsFollowReps', async () => {
    await show([pullups], [1, 2, 3].map(d => session('pull', d, null, 10 + d)), 'pull')
    await screen.findByTestId('history_chart_reps')
    expect(text('history_best_hint')).toBe('Neuer Bestwert im letzten Training')
  })

  it('stagnationHint_appearsFromFourSessionsWithoutProgress', async () => {
    await show([bench], benchSessions(100, 90, 90, 90, 90))
    await screen.findByTestId('history_chart_weight')
    expect(text('history_stagnation_hint')).toBe('Seit 4 Trainings kein Fortschritt')
    expect(has('history_best_hint')).toBe(false)
  })

  it('stagnationHint_absentAtThreeSessions', async () => {
    await show([bench], benchSessions(100, 90, 90, 90))
    await screen.findByTestId('history_chart_weight')
    expect(has('history_stagnation_hint')).toBe(false)
    expect(has('history_best_hint')).toBe(false)
  })

  it('newBestHint_whenLastSessionImproves', async () => {
    await show([bench], benchSessions(90, 95, 92.5, 97.5))
    await screen.findByTestId('history_chart_weight')
    expect(text('history_best_hint')).toBe('Neuer Bestwert im letzten Training')
    expect(has('history_stagnation_hint')).toBe(false)
    expect(text('history_values_weight')).toBe('Letzter Wert: 97,5 kg · Bestwert: 97,5 kg')
  })

  it('lessThanTwoPoints_showsTooLittleData', async () => {
    await show([bench], benchSessions(90))
    await screen.findByTestId('history_too_little_data')
    expect(text('history_too_little_data')).toBe('Noch zu wenig Daten')
    expect(has('history_chart_weight')).toBe(false)
    expect(has('history_stagnation_hint')).toBe(false)
    expect(has('history_best_hint')).toBe(false)
  })

  it('chartContentDescription_summarizesSeries', async () => {
    await show([bench], benchSessions(80, 82.5, 85, 90, 92.5))
    const chart = await screen.findByTestId('history_chart_weight')
    expect(chart).toHaveAttribute('role', 'img')
    expect(chart).toHaveAttribute('aria-label', 'Verlauf Bankdrücken, Gewicht, 5 Trainings, von 80 bis 92,5 kg')
    expect(chart.querySelectorAll('circle')).toHaveLength(5)
    expect(chart.querySelectorAll('polyline')).toHaveLength(1)
    expect(chart.querySelectorAll('line.chart-grid')).toHaveLength(3)
    expect(chart.getAttribute('viewBox')).toBeTruthy()
  })

  it('yLabels_areThreeNiceTicks', async () => {
    await show([bench], benchSessions(80, 92.5))
    const chart = await screen.findByTestId('history_chart_weight')
    expect([...chart.querySelectorAll('.chart-ylabel')].map(t => t.textContent)).toEqual(['80', '85', '90'])
  })

  it('yLabels_repsOnly_niceIntegers_20to25', async () => {
    await show([pullups], [session('pull', 1, null, 20), session('pull', 2, null, 25)], 'pull')
    const chart = await screen.findByTestId('history_chart_reps')
    expect([...chart.querySelectorAll('.chart-ylabel')].map(t => t.textContent)).toEqual(['20', '22', '24'])
  })

  it('yLabels_repsOnly_areIntegers', async () => {
    await show([pullups], [session('pull', 1, null, 3), session('pull', 2, null, 4)], 'pull')
    const chart = await screen.findByTestId('history_chart_reps')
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
    await screen.findByTestId('history_chart_weight')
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
    await screen.findByTestId('history_chart_weight')
    expect(text('history_values_weight')).toBe('Letzter Wert: 100 kg · Bestwert: 100 kg')
  })

  it('valuesLine_formatsLatestAndBest', async () => {
    await show([bench], benchSessions(100, 92.5))
    await screen.findByTestId('history_chart_weight')
    expect(text('history_values_weight')).toBe('Letzter Wert: 92,5 kg · Bestwert: 100 kg')
  })

  it('xLabels_firstAndLastDate', async () => {
    await show([bench], [session('bench', 3, 80), session('bench', 9, 85), session('bench', 21, 90)])
    const chart = await screen.findByTestId('history_chart_weight')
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
    await screen.findByTestId('history_chart_weight')
    expect(screen.queryByText('Lädt …')).toBeNull()
  })

  it('liveUpdate_whenNewWorkoutSaved', async () => {
    const repo = await show([bench], benchSessions(80, 85))
    await screen.findByTestId('history_chart_weight')
    expect(text('history_values_weight')).toBe('Letzter Wert: 85 kg · Bestwert: 85 kg')
    await repo.saveWorkout(session('bench', 10, 90))
    await waitFor(() => expect(text('history_values_weight')).toBe('Letzter Wert: 90 kg · Bestwert: 90 kg'))
    expect(screen.getByTestId('history_chart_weight')).toHaveAttribute('aria-label', expect.stringContaining('3 Trainings'))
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
    expect(Number(/\.chart-ylabel\s*\{[^}]*font-size:\s*([\d.]+)px/.exec(css)![1])).toBeGreaterThanOrEqual(12)
    const page = themeVar('--bg')
    expect(ratio(colorOf('.hist-hint-warn', 'color'), page)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(colorOf('.hist-hint-best', 'color'), page)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(themeVar('--text-muted'), page)).toBeGreaterThanOrEqual(4.5)
  })
})
