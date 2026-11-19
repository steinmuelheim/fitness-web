import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RepoProvider } from '../../app/RepoContext'
import { parseExport, toJson, type ExportFile } from '../../data/exportFile'
import { FitnessDb } from '../../data/db'
import { FitnessRepository, NO_CAS } from '../../data/repository'
import { defaultSettings, EPOCH, type Exercise, type Workout } from '../../domain/model'
import { DataSection, type DataSectionProps } from './DataSection'
import SettingsScreen from './SettingsScreen'
import { buildExport, downloadTextFile, ImportController, MAX_IMPORT_BYTES } from './importExport'

const NOW = new Date('2026-12-01T10:00:00.000Z')
const NOW_ISO = NOW.toISOString()
const T = '2026-11-10T17:00:00.000Z'
const newRepo = () => new FitnessRepository(new FitnessDb('data-' + Math.random()), () => new Date('2026-11-20T08:00:00.000Z'))

const ex = (id: string, name = id, o: Partial<Exercise> = {}): Exercise =>
  ({ id, name, group: 'CHEST', kind: 'WEIGHT_REPS', archived: false, updatedAt: T, ...o })
const wo = (id: string, o: Partial<Workout> = {}): Workout => ({
  id, date: '2026-11-10', startedAt: T, finishedAt: '2026-11-10T18:00:00.000Z', exerciseOrder: ['e1'],
  sets: [{ id: id + '-s1', exerciseId: 'e1', weightKg: 80, reps: 5, done: true }], quick: null, updatedAt: T, ...o,
})
const fileOf = (o: Partial<ExportFile> = {}): ExportFile => ({
  formatVersion: 2, exercises: [], workouts: [], settings: { ...defaultSettings(), minSetsPerDay: 7, updatedAt: T }, deleted: [], ...o,
})
const jsonFile = (f: ExportFile | object | string, name = 'in.json') =>
  new File([typeof f === 'string' ? f : JSON.stringify(f)], name, { type: 'application/json' })

/** Local (existing) data: e1, e2 + w1, w2 + settings + one tombstone for w9. */
async function seed(repo: FitnessRepository) {
  await repo.saveExercise(ex('e1', 'Alt1'))
  await repo.saveExercise(ex('e2', 'Alt2'))
  await repo.saveWorkout(wo('w1'))
  await repo.saveWorkout(wo('w2'))
  await repo.saveWorkout(wo('w9'))
  await repo.deleteWorkout('w9')
}
const dump = async (repo: FitnessRepository) => JSON.stringify(await repo.importSnapshot())

function show(repo: FitnessRepository, props: DataSectionProps = {}) {
  return render(<RepoProvider repository={repo}><DataSection now={() => NOW} {...props} /></RepoProvider>)
}
const input = () => screen.getByTestId('import_file_input') as HTMLInputElement
async function choose(file: File | Blob) {
  const user = userEvent.setup()
  await user.upload(input(), file as File)
  return user
}
const dialog = () => screen.getByRole('dialog')
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

describe('export', () => {
  it('export_writesValidJsonWithAllData', async () => {
    const repo = newRepo()
    await seed(repo)
    await repo.saveExercise(ex('e3', 'Archiv', { archived: true }))
    await repo.saveWorkout(wo('q1', { exerciseOrder: [], sets: [], quick: { groups: ['BACK'], note: 'Park' } }))
    await repo.saveWorkout(wo('run', { finishedAt: null }))
    await repo.setSecret('github-token', 'ghp_SECRETVALUE')
    await repo.saveSettings({ ...defaultSettings(), minSetsPerDay: 8 })
    const out = await buildExport(repo, () => NOW)
    const parsed = parseExport(out.json)
    expect(parsed.ok).toBe(true)
    const f = (parsed as { ok: true; file: ExportFile }).file
    expect(f.exercises.map(e => [e.id, e.archived]).sort()).toEqual([['e1', false], ['e2', false], ['e3', true]])
    expect(f.workouts.map(w => w.id).sort()).toEqual(['q1', 'w1', 'w2'])
    expect(f.workouts.find(w => w.id === 'q1')!.quick).toEqual({ groups: ['BACK'], note: 'Park' })
    expect(f.deleted.map(t => t.id)).toEqual(['w9'])
    expect(f.settings.minSetsPerDay).toBe(8)
    expect(out.json).not.toContain('"run"')
    expect(out.json).not.toMatch(/token|ghp_|SECRET/i)
    expect(JSON.parse(out.json).formatVersion).toBe(2)
    expect(out.counts).toEqual({ exercises: 3, workouts: 3 })
  })

  it('export_filenameUsesLocalDate', async () => {
    const repo = newRepo()
    const local = new Date(2026, 0, 5, 23, 59)
    expect((await buildExport(repo, () => local)).filename).toBe('fitness-export-2026-01-05.json')
    // a date whose UTC day differs must not leak into the name
    const skewed = Object.assign(new Date(2026, 2, 1, 0, 30), { toISOString: () => '2026-02-28T23:30:00.000Z' })
    expect((await buildExport(repo, () => skewed)).filename).toBe('fitness-export-2026-03-01.json')
  })

  it('export_downloadTriggered_andUrlRevoked', async () => {
    vi.useFakeTimers()
    const created: Blob[] = []
    const url = { createObjectURL: vi.fn((b: Blob) => { created.push(b); return 'blob:x' }), revokeObjectURL: vi.fn() }
    let anchor: HTMLAnchorElement | undefined
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { anchor = this })
    downloadTextFile('a.json', '{"x":1}', { url })
    expect(click).toHaveBeenCalledOnce()
    expect(anchor!.download).toBe('a.json')
    expect(anchor!.getAttribute('href')).toBe('blob:x')
    expect(document.body.contains(anchor!)).toBe(false) // temporary
    expect(await created[0].text()).toBe('{"x":1}')
    expect(url.revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(url.revokeObjectURL).toHaveBeenCalledWith('blob:x')

    vi.useRealTimers()
    // through the button with the default seam (jsdom has no object URLs: provide them for this test)
    const realCreate = URL.createObjectURL, realRevoke = URL.revokeObjectURL
    Object.assign(URL, { createObjectURL: url.createObjectURL, revokeObjectURL: url.revokeObjectURL })
    try {
      const repo = newRepo(); await seed(repo)
      show(repo)
      fireEvent.click(screen.getByTestId('btn_export'))
      expect(await screen.findByTestId('export_result')).toHaveTextContent('Exportiert: 2 Übungen, 2 Trainings')
      expect(click).toHaveBeenCalledTimes(2)
      expect(url.createObjectURL).toHaveBeenCalledTimes(2)
      expect(anchor!.download).toBe('fitness-export-2026-12-01.json')
    } finally { Object.assign(URL, { createObjectURL: realCreate, revokeObjectURL: realRevoke }) }
  })

  it('export_button_usesSaveFileSeam_andShowsError', async () => {
    const repo = newRepo(); await seed(repo)
    const saveFile = vi.fn().mockRejectedValueOnce(new Error('voll'))
    show(repo, { saveFile })
    fireEvent.click(screen.getByTestId('btn_export'))
    expect(await screen.findByTestId('export_error')).toHaveTextContent('Export fehlgeschlagen: voll')
    fireEvent.click(screen.getByTestId('btn_export'))
    expect(await screen.findByTestId('export_result')).toHaveTextContent('Exportiert: 2 Übungen, 2 Trainings')
    expect(saveFile).toHaveBeenLastCalledWith('fitness-export-2026-12-01.json', expect.stringContaining('"formatVersion": 2'))
  })

  it('share_offeredOnlyWhenSupported_andUsesFile', async () => {
    const repo = newRepo(); await seed(repo)
    const { unmount } = show(repo, { canShare: false })
    expect(screen.queryByTestId('btn_share')).toBeNull()
    unmount()
    const share = vi.fn().mockResolvedValue(undefined)
    show(repo, { canShare: true, shareFile: share })
    fireEvent.click(screen.getByTestId('btn_share'))
    expect(await screen.findByTestId('export_result')).toBeInTheDocument()
    expect(share).toHaveBeenCalledWith(expect.stringMatching(/^fitness-export-.*\.json$/), expect.any(String))

    // browser default: navigator.share with a File; a dismissed share sheet is not an error
    const nav = navigator as unknown as Record<string, unknown>
    const realShare = nav.share, realCan = nav.canShare
    const browserShare = vi.fn().mockRejectedValue(Object.assign(new Error('x'), { name: 'AbortError' }))
    nav.share = browserShare
    nav.canShare = (d: { files?: File[] }) => Array.isArray(d.files) && d.files[0] instanceof File
    try {
      document.body.innerHTML = ''
      show(repo)
      fireEvent.click(await screen.findByTestId('btn_share'))
      await waitFor(() => expect(browserShare).toHaveBeenCalled())
      const arg = browserShare.mock.calls[0][0] as { files: File[] }
      expect(arg.files[0]).toBeInstanceOf(File)
      expect(arg.files[0].name).toMatch(/^fitness-export-/)
      expect(screen.queryByTestId('export_error')).toBeNull()
    } finally { nav.share = realShare; nav.canShare = realCan }
  })
})

describe('import', () => {
  it('import_showsPlanCounts_andChangesNothingBeforeConfirmation', async () => {
    const repo = newRepo(); await seed(repo)
    const before = await dump(repo)
    show(repo)
    const f = fileOf({ exercises: [ex('e1', 'Neu1'), ex('n1'), ], workouts: [wo('w1'), wo('n2'), wo('n3')] })
    await choose(jsonFile(f))
    expect(await screen.findByTestId('import_plan_text')).toHaveTextContent(
      '1 neue Übungen, 2 neue Trainings, 2 Konflikte (vorhandene bleiben bei Konflikt erhalten)')
    expect(screen.queryByTestId('import_dropped_text')).toBeNull()
    expect(await dump(repo)).toBe(before)
    await userEvent.setup().click(screen.getByTestId('btn_import_replace')) // first dialog of the destructive path
    await screen.findByTestId('import_replace_dialog')
    expect(await dump(repo)).toBe(before)
  })

  it('import_merge_keepsExisting_addsNew_resurrectsTombstoned', async () => {
    const repo = newRepo(); await seed(repo)
    show(repo)
    const f = fileOf({
      exercises: [ex('e1', 'Neu1'), ex('n1', 'Neu')],
      workouts: [wo('w1', { sets: [] }), wo('n2'), wo('w9')], // w9 has a local tombstone
      deleted: [{ kind: 'workout', id: 'w2', deletedAt: NOW_ISO }], // incoming tombstones delete nothing
      settings: { ...defaultSettings(), minSetsPerDay: 9, updatedAt: '2030-01-01T00:00:00.000Z' },
    })
    await choose(jsonFile(f))
    await userEvent.setup().click(await screen.findByTestId('btn_import_merge'))
    expect(await screen.findByTestId('import_result')).toHaveTextContent(
      'Import abgeschlossen: 1 neue Übungen und 2 neue Trainings zusammengeführt, 2 Konflikte (vorhandene behalten)')
    expect(screen.queryByRole('dialog')).toBeNull()
    const snap = await repo.importSnapshot()
    expect(snap.exercises.find(e => e.id === 'e1')!.name).toBe('Alt1') // existing wins
    expect(snap.exercises.map(e => e.id).sort()).toEqual(['e1', 'e2', 'n1'])
    expect(snap.workouts.map(w => w.id).sort()).toEqual(['n2', 'w1', 'w2', 'w9'])
    expect(snap.workouts.find(w => w.id === 'w1')!.sets).toHaveLength(1) // not overwritten
    expect(snap.workouts.find(w => w.id === 'w9')!.updatedAt).toBe(NOW_ISO) // resurrected
    expect(snap.deleted).toEqual([]) // w9 tombstone dropped, incoming w2 tombstone ignored
    expect(snap.exercises.find(e => e.id === 'n1')!.updatedAt).toBe(T)
    expect(snap.settings.minSetsPerDay).toBe(3) // local settings kept
  })

  it('import_replaceAll_needsSecondConfirmation_andReplaces', async () => {
    const repo = newRepo(); await seed(repo)
    const before = await dump(repo)
    const apply = vi.spyOn(repo, 'applyImportResult')
    show(repo)
    await choose(jsonFile(fileOf({ exercises: [ex('e1', 'Neu1'), ex('n1')], workouts: [wo('w1'), wo('n2')] })))
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('btn_import_replace'))
    const text = await screen.findByTestId('import_replace_text')
    expect(text).toHaveTextContent(
      'Aktuelle Daten werden überschrieben: 1 Übungen und 1 Trainings werden entfernt, 1 Übungen und 1 Trainings werden hinzugefügt. ' +
      'Beim nächsten Abgleich können Daten aus GitHub wieder hinzukommen; Löschungen werden mit GitHub abgeglichen.')
    expect(text.textContent).not.toContain('laufendes Training')
    expect(apply).not.toHaveBeenCalled()
    expect(await dump(repo)).toBe(before)
    await user.click(screen.getByTestId('btn_import_replace_confirm'))
    expect(await screen.findByTestId('import_result')).toHaveTextContent('Import abgeschlossen: alle Daten ersetzt (2 Übungen, 2 Trainings)')
    const snap = await repo.importSnapshot()
    expect(snap.exercises.map(e => [e.id, e.name, e.updatedAt]).sort()).toEqual([['e1', 'Neu1', NOW_ISO], ['n1', 'n1', NOW_ISO]])
    expect(snap.workouts.map(w => [w.id, w.updatedAt]).sort()).toEqual([['n2', NOW_ISO], ['w1', NOW_ISO]])
    expect(snap.settings).toEqual({ ...fileOf().settings, updatedAt: NOW_ISO })
    expect(apply).toHaveBeenCalledOnce()
  })

  it('import_replaceAll_createsTombstonesForMissingLocalEntries', async () => {
    const repo = newRepo(); await seed(repo)
    show(repo)
    await choose(jsonFile(fileOf({ exercises: [ex('e1')], workouts: [wo('w1')] })))
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('btn_import_replace'))
    await user.click(await screen.findByTestId('btn_import_replace_confirm'))
    await screen.findByTestId('import_result')
    const snap = await repo.importSnapshot()
    expect(snap.deleted.map(t => `${t.kind}:${t.id}:${t.deletedAt}`).sort()).toEqual([
      `exercise:e2:${NOW_ISO}`, `workout:w2:${NOW_ISO}`, `workout:w9:${'2026-11-20T08:00:00.000Z'}`,
    ])
  })

  it('import_replaceAll_keepsRunningWorkout_andMentionsIt', async () => {
    const repo = newRepo(); await seed(repo)
    await repo.saveWorkout(wo('run', { finishedAt: null, sets: [] }))
    const running = (await repo.runningWorkout())!
    show(repo)
    await choose(jsonFile(fileOf({ exercises: [ex('e1')], workouts: [wo('n1')] })))
    const user = userEvent.setup()
    await user.click(await screen.findByTestId('btn_import_replace'))
    expect(await screen.findByTestId('import_replace_text')).toHaveTextContent('Ein laufendes Training bleibt erhalten.')
    await user.click(screen.getByTestId('btn_import_replace_confirm'))
    await screen.findByTestId('import_result')
    expect(await repo.runningWorkout()).toEqual(running)
    expect((await repo.workoutsNow()).map(w => w.id).sort()).toEqual(['n1', 'run'])
    expect((await repo.importSnapshot()).deleted.map(t => t.id)).not.toContain('run')
  })

  it('import_invalidFile_showsError_changesNothing', async () => {
    const repo = newRepo(); await seed(repo)
    const before = await dump(repo)
    show(repo)
    await choose(jsonFile('das ist kein json'))
    const err = await screen.findByTestId('import_error')
    expect(err).toHaveAttribute('role', 'alert')
    expect(err).toHaveTextContent('Keine gültige JSON-Datei')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await dump(repo)).toBe(before)
    await choose(jsonFile({ formatVersion: 2, exercises: 'x' }, 'b.json'))
    await waitFor(() => expect(screen.getByTestId('import_error')).toHaveTextContent('exercises'))
    expect(await dump(repo)).toBe(before)
  })

  it('import_unknownFormatVersion_isRejected', async () => {
    const repo = newRepo(); await seed(repo)
    const before = await dump(repo)
    show(repo)
    await choose(jsonFile({ ...fileOf(), formatVersion: 3 }))
    expect(await screen.findByTestId('import_error')).toHaveTextContent('Nicht unterstützte formatVersion 3')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await dump(repo)).toBe(before)
  })

  it('import_v1AndroidFile_isAccepted', async () => {
    const repo = newRepo(); await seed(repo)
    const { updatedAt: _a, ...e } = ex('a1', 'Kniebeuge')
    const { updatedAt: _b, ...w } = wo('a2')
    const { updatedAt: _c, ...st } = fileOf().settings
    show(repo)
    await choose(jsonFile({ formatVersion: 1, exercises: [e], workouts: [w, { ...w, id: 'running', finishedAt: null }], settings: st }))
    expect(await screen.findByTestId('import_plan_text')).toHaveTextContent('1 neue Übungen, 1 neue Trainings, 0 Konflikte')
    await userEvent.setup().click(screen.getByTestId('btn_import_merge'))
    await screen.findByTestId('import_result')
    const snap = await repo.importSnapshot()
    expect(snap.exercises.find(x => x.id === 'a1')!.updatedAt).toBe(EPOCH)
    expect(snap.workouts.find(x => x.id === 'a2')!.updatedAt).toBe(EPOCH)
    expect(await repo.runningWorkout()).toBeNull() // unfinished entries of the file are never imported
  })

  it('import_duplicateIdsInFile_areDeduplicated_andCounted', async () => {
    const repo = newRepo(); await seed(repo)
    show(repo)
    await choose(jsonFile(fileOf({
      exercises: [ex('n1', 'Erste'), ex('n1', 'Zweite')], workouts: [wo('n2'), wo('n2', { sets: [] }), wo('n2')],
    })))
    expect(await screen.findByTestId('import_plan_text')).toHaveTextContent('1 neue Übungen, 1 neue Trainings, 0 Konflikte')
    expect(screen.getByTestId('import_dropped_text')).toHaveTextContent('3 doppelte Einträge in der Datei wurden ignoriert')
    await userEvent.setup().click(screen.getByTestId('btn_import_merge'))
    await screen.findByTestId('import_result')
    const snap = await repo.importSnapshot()
    expect(snap.exercises.filter(e => e.id === 'n1').map(e => e.name)).toEqual(['Erste']) // first wins
    expect(snap.workouts.find(w => w.id === 'n2')!.sets).toHaveLength(1)
  })

  it('import_cancel_changesNothing', async () => {
    const repo = newRepo(); await seed(repo)
    const before = await dump(repo)
    const apply = vi.spyOn(repo, 'applyImportResult')
    show(repo)
    const user = userEvent.setup()
    await choose(jsonFile(fileOf({ exercises: [ex('n1')] })))
    await user.click(await screen.findByTestId('btn_import_cancel'))
    expect(screen.queryByRole('dialog')).toBeNull()
    // second dialog: Abbrechen returns to the plan, then Abbrechen ends the flow
    await choose(jsonFile(fileOf({ exercises: [ex('n1')] })))
    await user.click(await screen.findByTestId('btn_import_replace'))
    await user.click(await screen.findByTestId('btn_import_replace_cancel'))
    expect(await screen.findByTestId('import_dialog')).toBeInTheDocument()
    await user.click(screen.getByTestId('btn_import_replace'))
    await screen.findByTestId('import_replace_dialog')
    await user.keyboard('{Escape}')
    expect(await screen.findByTestId('import_dialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByTestId('import_result')).toBeNull()
    expect(apply).not.toHaveBeenCalled()
    expect(await dump(repo)).toBe(before)
  })

  it('import_tooLarge_isRejected', async () => {
    const repo = newRepo(); await seed(repo)
    const before = await dump(repo)
    const readFile = vi.fn().mockResolvedValue('{}')
    show(repo, { readFile })
    const big = jsonFile(fileOf())
    Object.defineProperty(big, 'size', { value: MAX_IMPORT_BYTES + 1 })
    await choose(big)
    expect(await screen.findByTestId('import_error')).toHaveTextContent('Datei zu groß')
    expect(readFile).not.toHaveBeenCalled() // rejected before reading / parsing
    expect(await dump(repo)).toBe(before)
    // text-level guard as well
    const c = new ImportController(repo)
    await c.start(' '.repeat(MAX_IMPORT_BYTES + 1))
    expect(c.state).toMatchObject({ kind: 'error', message: expect.stringContaining('Datei zu groß') })
  })

  it('import_usesFreshSnapshotAtConfirm', async () => {
    // merge: an exercise created after the file was chosen survives
    const repo = newRepo(); await seed(repo)
    show(repo)
    const user = userEvent.setup()
    await choose(jsonFile(fileOf({ exercises: [ex('n1')], workouts: [wo('n2')] })))
    await screen.findByTestId('btn_import_merge')
    await repo.saveExercise(ex('late1', 'Spaet')) // created after the plan
    await repo.saveWorkout(wo('late2'))
    await user.click(screen.getByTestId('btn_import_merge'))
    await screen.findByTestId('import_result')
    const snap = await repo.importSnapshot()
    expect(snap.exercises.map(e => e.id).sort()).toEqual(['e1', 'e2', 'late1', 'n1'])
    expect(snap.workouts.map(w => w.id).sort()).toEqual(['late2', 'n2', 'w1', 'w2'])
    expect(screen.getByTestId('import_result')).toHaveTextContent('1 neue Übungen und 1 neue Trainings')
  })

  it('import_usesFreshSnapshotAtConfirm_replaceRecountsAndTombstonesLateEntries', async () => {
    // replace: counts of the SECOND dialog come from the fresh snapshot; a late entry is tombstoned only after the user saw it
    const repo = newRepo(); await seed(repo)
    show(repo)
    const user = userEvent.setup()
    await choose(jsonFile(fileOf({ exercises: [ex('e1')], workouts: [wo('w1')] })))
    await screen.findByTestId('btn_import_replace')
    await repo.saveExercise(ex('late1', 'Spaet')) // created after the plan: part of the counts and gets a tombstone
    await user.click(screen.getByTestId('btn_import_replace'))
    expect(await screen.findByTestId('import_replace_text')).toHaveTextContent('2 Übungen und 1 Trainings werden entfernt, 0 Übungen und 0 Trainings werden hinzugefügt')
    await user.click(screen.getByTestId('btn_import_replace_confirm'))
    await screen.findByTestId('import_result')
    const snap = await repo.importSnapshot()
    expect(snap.exercises.map(e => e.id)).toEqual(['e1'])
    expect(snap.deleted.filter(t => t.kind === 'exercise').map(t => t.id).sort()).toEqual(['e2', 'late1'])
  })

  it('import_doubleActivation_appliesOnce', async () => {
    const repo = newRepo(); await seed(repo)
    const apply = vi.spyOn(repo, 'applyImportResult')
    show(repo)
    await choose(jsonFile(fileOf({ exercises: [ex('n1')] })))
    const merge = await screen.findByTestId('btn_import_merge')
    fireEvent.click(merge); fireEvent.click(merge); fireEvent.click(merge) // same tick
    await screen.findByTestId('import_result')
    expect(apply).toHaveBeenCalledOnce()

    // controller level, replace path and mixed activation
    const c = new ImportController(repo, { now: () => NOW })
    await c.start(toJson(fileOf({ exercises: [ex('e1')] })))
    const r1 = c.requestReplace(); const r2 = c.requestReplace(); await Promise.all([r1, r2])
    expect(c.state.kind).toBe('confirmReplace')
    apply.mockClear()
    const a = c.confirmReplace(); const b = c.confirmReplace(); const m = c.chooseMerge(); c.cancel()
    await Promise.all([a, b, m])
    expect(apply).toHaveBeenCalledOnce()
    expect(c.state.kind).toBe('done')
  })

  it('import_sameFileTwice_resetsInput', async () => {
    const repo = newRepo(); await seed(repo)
    show(repo)
    const f = jsonFile(fileOf({ exercises: [ex('n1')] }))
    const user = await choose(f)
    await user.click(await screen.findByTestId('btn_import_cancel'))
    expect(input().value).toBe('')
    expect(input().files).toHaveLength(0)
    await user.upload(input(), f)
    expect(await screen.findByTestId('import_dialog')).toBeInTheDocument()
  })

  it('import_applyFailure_showsError_andChangesNothing', async () => {
    const repo = newRepo(); await seed(repo)
    const before = await dump(repo)
    // failure inside the transaction (real rollback), not only a mocked rejection
    const real = repo.applyImportResult.bind(repo)
    vi.spyOn(repo, 'applyImportResult').mockImplementationOnce((r, b) =>
      real({ ...r, workouts: [...r.workouts, { ...wo('bad'), boom: () => 1 } as unknown as Workout] }, b))
    show(repo)
    const user = userEvent.setup()
    await choose(jsonFile(fileOf({ exercises: [ex('n1')], workouts: [wo('n2')] })))
    await user.click(await screen.findByTestId('btn_import_merge'))
    const err = await screen.findByTestId('import_error')
    expect(err).toHaveAttribute('role', 'alert')
    expect(err).toHaveTextContent('Import fehlgeschlagen')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await dump(repo)).toBe(before)
    expect(screen.getByTestId('btn_import')).toBeEnabled() // not stuck
  })

  it('import_retriesWhenDataChangesDuringApply_thenFailsWithoutWriting', async () => {
    const repo = newRepo(); await seed(repo)
    const real = repo.importContext.bind(repo)
    let n = 0
    // every fresh snapshot is stale by the time it is applied
    vi.spyOn(repo, 'importContext').mockImplementation(async () => { const s = await real(); await repo.saveExercise(ex('bump' + ++n)); return s })
    const c = new ImportController(repo, { now: () => NOW })
    await c.start(toJson(fileOf({ exercises: [ex('n1')] })))
    const before = (await repo.exercisesNow()).length
    await c.chooseMerge()
    expect(c.state).toMatchObject({ kind: 'error' })
    expect((await repo.exercisesNow()).map(e => e.id)).not.toContain('n1')
    expect((await repo.exercisesNow()).length).toBeGreaterThan(before) // concurrent writes all survived
  })

  it('import_fileReadError_showsError', async () => {
    const repo = newRepo()
    show(repo, { readFile: () => Promise.reject(new Error('kaputt')) })
    await choose(jsonFile('{}'))
    expect(await screen.findByTestId('import_error')).toHaveTextContent('Datei konnte nicht gelesen werden: kaputt')
  })
})

const running = (o: Partial<Workout> = {}) => wo('run', { finishedAt: null, exerciseOrder: ['e2'], sets: [{ id: 'run-s1', exerciseId: 'e2', weightKg: 50, reps: 5, done: false }], ...o })
const replaceFlow = async (repo: FitnessRepository, f: ExportFile) => {
  show(repo)
  const user = userEvent.setup()
  await choose(jsonFile(f))
  await user.click(await screen.findByTestId('btn_import_replace'))
  await screen.findByTestId('import_replace_text')
  return user
}

describe('replace safety', () => {
  it('import_replaceAll_keepsRunningWorkoutExercises_noTombstones', async () => {
    const repo = newRepo(); await seed(repo)
    await repo.saveWorkout(running())
    const user = await replaceFlow(repo, fileOf({ exercises: [ex('n1')] }))
    expect(screen.getByTestId('import_replace_text')).toHaveTextContent('1 Übungen und 2 Trainings werden entfernt, 1 Übungen und 0 Trainings werden hinzugefügt')
    await user.click(screen.getByTestId('btn_import_replace_confirm'))
    await screen.findByTestId('import_result')
    const snap = await repo.importSnapshot()
    expect(snap.exercises.map(e => e.id).sort()).toEqual(['e2', 'n1']) // e2 is used by the running workout
    expect(snap.exercises.find(e => e.id === 'e2')!.name).toBe('Alt2') // stored copy
    expect(snap.deleted.filter(t => t.kind === 'exercise').map(t => t.id)).toEqual(['e1'])
    const r = (await repo.runningWorkout())!
    const known = new Set((await repo.exercisesNow()).map(e => e.id))
    expect(r.sets.every(x => known.has(x.exerciseId)) && r.exerciseOrder.every(id => known.has(id))).toBe(true) // its cards still resolve
  })

  it('import_replace_finishedRunningWorkoutInOtherTab_reasksBeforeDeleting', async () => {
    const repo = newRepo(); await seed(repo)
    await repo.saveWorkout(running({ exerciseOrder: [], sets: [] }))
    const apply = vi.spyOn(repo, 'applyImportResult')
    const user = await replaceFlow(repo, fileOf({ exercises: [ex('e1'), ex('e2')], workouts: [wo('w1')] }))
    expect(screen.getByTestId('import_replace_text')).toHaveTextContent('Ein laufendes Training bleibt erhalten.')
    expect(screen.getByTestId('import_replace_text')).toHaveTextContent('1 Trainings werden entfernt')
    await repo.writeOwnWorkout('run', 'running', { ...(await repo.runningWorkout())!, finishedAt: '2026-11-20T09:00:00.000Z' }, NO_CAS) // finished elsewhere
    await user.click(screen.getByTestId('btn_import_replace_confirm'))
    await waitFor(() => expect(screen.getByTestId('import_replace_changed')).toHaveTextContent('Die Daten haben sich geändert. Bitte Zahlen prüfen und erneut bestätigen.'))
    expect(apply).not.toHaveBeenCalled()
    expect(screen.getByTestId('import_replace_text')).toHaveTextContent('2 Trainings werden entfernt')
    expect(screen.getByTestId('import_replace_text').textContent).not.toContain('laufendes Training')
    expect((await repo.workoutsNow()).map(w => w.id)).toContain('run') // still there
    expect((await repo.importSnapshot()).deleted.map(t => t.id)).not.toContain('run')
    await user.click(screen.getByTestId('btn_import_replace_confirm'))
    await screen.findByTestId('import_result')
    expect(apply).toHaveBeenCalledOnce()
    expect((await repo.importSnapshot()).deleted.map(t => t.id)).toContain('run') // only now
  })

  it('import_replace_countsChangedBetweenDialogAndConfirm_reasks', async () => {
    const repo = newRepo(); await seed(repo)
    const apply = vi.spyOn(repo, 'applyImportResult')
    const user = await replaceFlow(repo, fileOf({ exercises: [ex('e1')], workouts: [wo('w1')] }))
    expect(screen.getByTestId('import_replace_text')).toHaveTextContent('1 Übungen und 1 Trainings werden entfernt')
    await repo.saveExercise(ex('later', 'NochSpaeter'))
    await user.click(screen.getByTestId('btn_import_replace_confirm'))
    await waitFor(() => expect(screen.getByTestId('import_replace_changed')).toBeInTheDocument())
    expect(screen.getByTestId('import_replace_text')).toHaveTextContent('2 Übungen und 1 Trainings werden entfernt')
    expect(apply).not.toHaveBeenCalled()
    expect((await repo.exercisesNow()).map(e => e.id)).toContain('later')
    await user.click(screen.getByTestId('btn_import_replace_confirm'))
    await screen.findByTestId('import_result')
    expect((await repo.importSnapshot()).deleted.map(t => t.id)).toContain('later')
  })

  it('import_replace_casRetry_reasksWhenNumbersChange', async () => {
    const repo = newRepo(); await seed(repo)
    const apply = vi.spyOn(repo, 'applyImportResult')
    const user = await replaceFlow(repo, fileOf({ exercises: [ex('e1')], workouts: [wo('w1')] }))
    const real = repo.importContext.bind(repo)
    // the first read of the confirm is stale when it is applied (a write lands in between) and that write changes the numbers
    vi.spyOn(repo, 'importContext').mockImplementationOnce(async () => { const c = await real(); await repo.saveExercise(ex('bump')); return c })
    await user.click(screen.getByTestId('btn_import_replace_confirm'))
    await waitFor(() => expect(screen.getByTestId('import_replace_changed')).toBeInTheDocument())
    expect(screen.getByTestId('import_replace_text')).toHaveTextContent('2 Übungen und 1 Trainings werden entfernt')
    expect(apply).toHaveBeenCalledOnce() // the stale attempt only, rejected by the compare-and-swap
    expect((await repo.exercisesNow()).map(e => e.id)).toContain('bump')
    expect((await repo.importSnapshot()).deleted.map(t => t.id)).not.toContain('bump')
  })

  it('import_replace_unchangedNumbers_appliesDirectly', async () => {
    const repo = newRepo(); await seed(repo)
    const apply = vi.spyOn(repo, 'applyImportResult')
    const user = await replaceFlow(repo, fileOf({ exercises: [ex('e1')], workouts: [wo('w1')] }))
    const real = repo.importContext.bind(repo)
    // a change that does not touch the numbers (settings) makes the first attempt stale; the retry applies without asking
    vi.spyOn(repo, 'importContext').mockImplementationOnce(async () => { const c = await real(); await repo.saveSettings({ ...defaultSettings(), minSetsPerDay: 5 }); return c })
    await user.click(screen.getByTestId('btn_import_replace_confirm'))
    await screen.findByTestId('import_result')
    expect(screen.queryByTestId('import_replace_changed')).toBeNull()
    expect(apply).toHaveBeenCalledTimes(2)
  })

  it('import_summary_excludesSkippedRunningCollision', async () => {
    const repo = newRepo(); await seed(repo)
    await repo.saveWorkout(running())
    show(repo)
    await choose(jsonFile(fileOf({ workouts: [wo('run'), wo('n2')] })))
    expect(await screen.findByTestId('import_plan_text')).toHaveTextContent('0 neue Übungen, 1 neue Trainings, 1 Konflikte')
    await userEvent.setup().click(screen.getByTestId('btn_import_merge'))
    expect(await screen.findByTestId('import_result')).toHaveTextContent('0 neue Übungen und 1 neue Trainings zusammengeführt, 1 Konflikte')
    expect((await repo.runningWorkout())!.finishedAt).toBeNull()
  })

  it('import_fileWithUtf8Bom_isAccepted', async () => {
    const repo = newRepo(); await seed(repo)
    const bom = () => new File(['\uFEFF' + JSON.stringify(fileOf({ exercises: [ex('n1')] }))], 'bom.json', { type: 'application/json' })
    const { unmount } = show(repo)
    await choose(bom())
    expect(await screen.findByTestId('import_plan_text')).toHaveTextContent('1 neue Übungen')
    unmount()
    // FileReader fallback (no Blob.text)
    show(repo)
    const f = bom()
    Object.defineProperty(f, 'text', { value: undefined })
    await choose(f)
    expect(await screen.findByTestId('import_plan_text')).toHaveTextContent('1 neue Übungen')
    // the BOM also survives a seam that does not strip it
    const c = new ImportController(repo)
    await c.start('\uFEFF' + toJson(fileOf()))
    expect(c.state.kind).toBe('planned')
  })

  it('export_result_mentionsRunningWorkoutNotIncluded', async () => {
    const repo = newRepo(); await seed(repo)
    await repo.saveWorkout(running())
    show(repo, { saveFile: vi.fn() })
    fireEvent.click(screen.getByTestId('btn_export'))
    expect(await screen.findByTestId('export_result')).toHaveTextContent('Exportiert: 2 Übungen, 2 Trainings (laufendes Training nicht enthalten)')
  })
})

describe('accessibility and layout', () => {
  it('dialogs_haveRolesAndFocus', async () => {
    const repo = newRepo(); await seed(repo)
    show(repo)
    const user = userEvent.setup()
    await choose(jsonFile(fileOf({ exercises: [ex('n1')] })))
    await screen.findByTestId('import_dialog')
    let d = dialog()
    expect(d).toHaveAttribute('aria-modal', 'true')
    expect(d).toHaveAccessibleName('Daten importieren')
    expect(screen.getByTestId('btn_import_merge')).toHaveFocus() // default action
    await user.tab(); expect(screen.getByTestId('btn_import_replace')).toHaveFocus()
    await user.tab(); expect(screen.getByTestId('btn_import_cancel')).toHaveFocus()
    await user.tab(); expect(screen.getByTestId('btn_import_merge')).toHaveFocus() // trapped
    await user.click(screen.getByTestId('btn_import_replace'))
    await screen.findByTestId('import_replace_dialog')
    d = dialog()
    expect(d).toHaveAttribute('aria-modal', 'true')
    expect(d).toHaveAccessibleName('Alles ersetzen?')
    expect(screen.getByTestId('btn_import_replace_cancel')).toHaveFocus() // safe default
    expect(screen.getByTestId('btn_import_replace_confirm')).toHaveClass('danger')
    await user.tab(); expect(screen.getByTestId('btn_import_replace_confirm')).toHaveFocus()
    await user.tab(); expect(screen.getByTestId('btn_import_replace_cancel')).toHaveFocus()
    await user.keyboard('{Escape}')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByTestId('btn_import')).toHaveFocus() // focus returns to the opener
  })

  it('data_section_labelsAndTargets', async () => {
    const repo = newRepo(); await seed(repo)
    render(
      <RepoProvider repository={repo}>
        <MemoryRouter><SettingsScreen /></MemoryRouter>
      </RepoProvider>,
    )
    const section = await screen.findByTestId('section_data')
    expect(within(section).getByRole('heading', { name: 'Daten sichern' })).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: 'Daten exportieren' })).toBe(screen.getByTestId('btn_export'))
    expect(within(section).getByRole('button', { name: 'Daten importieren' })).toBe(screen.getByTestId('btn_import'))
    expect(screen.getByTestId('section_sync')).not.toContainElement(screen.getByTestId('btn_export'))
    const fi = input()
    expect(fi).toHaveAttribute('accept', '.json,application/json')
    expect(fi).toHaveAttribute('aria-label', 'Exportdatei auswählen') // hidden: opened through btn_import
    expect(fi).toHaveAttribute('type', 'file')
    expect(section).toContainElement(fi)
    // the visible button opens the picker (keyboard reachable, the input itself is hidden)
    const click = vi.spyOn(fi, 'click')
    screen.getByTestId('btn_import').focus()
    await userEvent.setup().keyboard('{Enter}')
    expect(click).toHaveBeenCalledOnce()
    // sizes live in the stylesheet
    const css = readFileSync(resolve(__dirname, 'settings.css'), 'utf8')
    for (const sel of ['data-btn', 'data-dialog-actions button']) {
      const m = new RegExp(`\\.${sel.replace(' ', '\\s+')}\\s*\\{([^}]*)\\}`).exec(css)
      expect(m, sel).not.toBeNull()
      expect(Number(/min-height:\s*(\d+)px/.exec(m![1])?.[1]), sel).toBeGreaterThanOrEqual(48)
    }
    expect(Number(/\.data-actions\s*\{[^}]*gap:\s*(\d+)px/.exec(css)?.[1])).toBeGreaterThanOrEqual(8)
    await act(async () => {})
  })

  it('data_section_colors_meetContrast', () => {
    const theme = readFileSync(resolve(__dirname, '../theme.css'), 'utf8')
    const css = readFileSync(resolve(__dirname, 'settings.css'), 'utf8')
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const ratio = (a: string, b: string) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }
    const v = (src: string, n: string) => new RegExp(`${n}:\\s*(#[0-9a-fA-F]{6})`).exec(src)![1]
    const surface = v(theme, '--surface')
    expect(ratio(v(css, '--data-ok-text'), v(css, '--data-ok-bg'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio('#ffb4b4', surface)).toBeGreaterThanOrEqual(4.5) // "Alles ersetzen" (danger) text on the dialog
    expect(ratio(v(theme, '--text'), surface)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(v(theme, '--accent'), surface)).toBeGreaterThanOrEqual(4.5)
    expect(ratio('#0b1a26', v(theme, '--accent'))).toBeGreaterThanOrEqual(4.5) // primary "Zusammenführen"
    expect(css).toContain('.data-dialog-actions .danger { border-color: #ffb4b4; }') // danger marking uses the checked colour
  })
})
