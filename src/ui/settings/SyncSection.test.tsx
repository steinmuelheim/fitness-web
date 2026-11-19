import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RepoProvider } from '../../app/RepoContext'
import { toJson, type ExportFile } from '../../data/exportFile'
import { FitnessDb } from '../../data/db'
import { FitnessRepository } from '../../data/repository'
import { defaultSettings, type Exercise, type Workout } from '../../domain/model'
import {
  AuthError, ConfigError, ConflictError, createGitHubGateway, NetworkError, NotFoundError, RateLimitError, ResponseError,
  ServerError, SyncTimeoutError, type GitHubGateway,
} from '../../sync/github'
import { SyncDataError } from '../../sync/syncService'
import { DataSection } from './DataSection'
import SettingsScreen from './SettingsScreen'
import { SyncSection } from './SyncSection'
import { CONFIG_KEY, describeSyncError, formatLocal, TOKEN_KEY, type GatewayFactory } from './useSync'

const TOKEN = 'ghp_SECRET_TOKEN_123'
const T = '2026-11-10T17:00:00.000Z'
const newRepo = () => new FitnessRepository(new FitnessDb('sync-ui-' + Math.random()), () => new Date('2026-11-20T08:00:00.000Z'))
const ex = (id: string): Exercise => ({ id, name: 'Übung ' + id, group: 'CHEST', kind: 'WEIGHT_REPS', archived: false, updatedAt: T })
const wo = (id: string, o: Partial<Workout> = {}): Workout => ({
  id, date: '2026-11-10', startedAt: T, finishedAt: '2026-11-10T18:00:00.000Z', exerciseOrder: ['e1'],
  sets: [{ id: id + '-s1', exerciseId: 'e1', weightKg: 80, reps: 5, done: true }], quick: null, updatedAt: T, ...o,
})
const fileOf = (o: Partial<ExportFile> = {}): ExportFile => ({
  formatVersion: 2, exercises: [], workouts: [], settings: { ...defaultSettings(), updatedAt: T }, deleted: [], ...o,
})

/** In-memory GitHub file with call spies. */
function memGateway(initial: ExportFile | null = null) {
  let file: { content: string; sha: string } | null = initial ? { content: toJson(initial), sha: 's0' } : null
  let n = 0
  const gw = {
    getFile: vi.fn(async () => (file ? { ...file } : null)),
    putFile: vi.fn(async (content: string, sha: string | null) => {
      if ((file?.sha ?? null) !== sha) throw new ConflictError()
      file = { content, sha: `s${++n}` }
      return { sha: file.sha }
    }),
    test: vi.fn(async () => {}),
    get file() { return file },
  }
  return gw
}
const factoryFor = (gw: Pick<GitHubGateway, 'getFile' | 'putFile' | 'test'>) => vi.fn<GatewayFactory>(() => gw)

const CFG = { repo: 'matthias/fitness-data', path: 'fitness-data.json', branch: 'main', deviceName: 'Handy' }
async function preconfigure(repo: FitnessRepository, token: string | null = TOKEN) {
  await repo.setMeta(CONFIG_KEY, JSON.stringify(CFG))
  if (token) await repo.setSecret(TOKEN_KEY, token)
}

async function show(repo: FitnessRepository, gatewayFactory?: GatewayFactory) {
  const r = render(<RepoProvider repository={repo}><SyncSection gatewayFactory={gatewayFactory} /></RepoProvider>)
  await waitFor(() => expect(screen.getByTestId('sync_repo')).not.toBeDisabled())
  return r
}
const btn = (id: string) => screen.getByTestId(id) as HTMLButtonElement
const type = async (user: ReturnType<typeof userEvent.setup>, id: string, text: string) => {
  const el = screen.getByTestId(id)
  await user.clear(el)
  if (text !== '') await user.type(el, text)
}
async function fillAll(user: ReturnType<typeof userEvent.setup>, token = TOKEN) {
  await type(user, 'sync_repo', 'matthias/fitness-data')
  await type(user, 'sync_token', token)
}
const deferred = <T,>() => {
  let resolveFn!: (v: T) => void
  const promise = new Promise<T>(r => { resolveFn = r })
  return { promise, resolve: resolveFn }
}
const flush = () => act(async () => { await new Promise(r => setTimeout(r, 0)) })

afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear() })

/** No element attribute (and no text) other than the password field's value may contain the token. */
function expectTokenOnlyInPasswordField() {
  expect(document.body.textContent ?? '').not.toContain(TOKEN)
  for (const el of document.body.querySelectorAll('*')) {
    for (const a of el.getAttributeNames()) {
      if (a === 'value' && (el as HTMLElement).dataset.testid === 'sync_token') continue
      expect(el.getAttribute(a) ?? '', `${el.tagName}[${a}]`).not.toContain(TOKEN)
    }
  }
}

describe('config', () => {
  it('syncSection_savesConfigAndToken_tokenNeverRendered', async () => {
    const repo = newRepo()
    await show(repo)
    const user = userEvent.setup()
    expect(screen.getByTestId('sync_path')).toHaveValue('fitness-data.json')
    expect(screen.getByTestId('sync_branch')).toHaveValue('main')
    expect(screen.getByTestId('sync_device')).toHaveValue('Browser')
    await fillAll(user)
    expectTokenOnlyInPasswordField()
    await user.click(btn('btn_sync_save'))
    await waitFor(() => expect(screen.getByTestId('sync_token_status')).toHaveTextContent('Token gespeichert ✓'))
    expect(JSON.parse((await repo.getMeta(CONFIG_KEY))!)).toEqual({ repo: 'matthias/fitness-data', path: 'fitness-data.json', branch: 'main', deviceName: 'Browser' })
    expect(await repo.getSecret(TOKEN_KEY)).toBe(TOKEN)
    expect(screen.getByTestId('sync_token')).toHaveValue('')
    expect(screen.getByTestId('sync_token')).toHaveAttribute('placeholder', 'Neuen Token einfügen, um ihn zu ersetzen')
    expectTokenOnlyInPasswordField()
    expect(document.body.innerHTML).not.toContain(TOKEN)
    // not in meta, localStorage, sessionStorage
    expect(JSON.stringify(await repo['db'].meta.toArray())).not.toContain(TOKEN)
    expect(JSON.stringify({ ...localStorage })).not.toContain(TOKEN)
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(TOKEN)
    // saving again without a token keeps the stored one
    await type(user, 'sync_device', '  Tablet  ')
    await user.click(btn('btn_sync_save'))
    await waitFor(() => expect(screen.getByTestId('sync_device')).toHaveValue('Tablet'))
    expect(await repo.getSecret(TOKEN_KEY)).toBe(TOKEN)
    expect(JSON.parse((await repo.getMeta(CONFIG_KEY))!).deviceName).toBe('Tablet')
  })

  it('config_invalid_showsFieldErrors', async () => {
    const repo = newRepo()
    await show(repo)
    const user = userEvent.setup()
    await type(user, 'sync_repo', 'a/b/c')
    await type(user, 'sync_path', '/abs')
    await type(user, 'sync_branch', 'a b')
    await type(user, 'sync_device', 'x'.repeat(41))
    await type(user, 'sync_token', 'tök en')
    await user.click(btn('btn_sync_save'))
    for (const [id, text] of [
      ['sync_repo', 'Format: besitzer/name'], ['sync_path', 'beginnen'], ['sync_branch', 'ungültige'],
      ['sync_device', '40'], ['sync_token', 'Token enthält ungültige Zeichen'],
    ] as const) {
      const input = screen.getByTestId(id)
      const err = await screen.findByTestId(`${id}_error`)
      expect(err).toHaveAttribute('role', 'alert')
      expect(err.textContent).toContain(text)
      expect(input).toHaveAttribute('aria-invalid', 'true')
      expect(input.getAttribute('aria-describedby')).toBe(err.id)
    }
    expect(await repo.getMeta(CONFIG_KEY)).toBeNull()
    expect(await repo.getSecret(TOKEN_KEY)).toBeNull()
    // editing a field clears its own error only
    await user.type(screen.getByTestId('sync_repo'), 'x')
    expect(screen.queryByTestId('sync_repo_error')).toBeNull()
    expect(screen.getByTestId('sync_path_error')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('tök en')
    // a missing token is an error as long as none is stored
    await type(user, 'sync_token', '')
    await user.click(btn('btn_sync_save'))
    expect((await screen.findByTestId('sync_token_error')).textContent).toBe('Bitte einen Token angeben.')
  })

  it('config_loadedFromMeta_onMount_tokenFieldEmpty', async () => {
    const repo = newRepo()
    await preconfigure(repo)
    await show(repo)
    expect(screen.getByTestId('sync_repo')).toHaveValue(CFG.repo)
    expect(screen.getByTestId('sync_path')).toHaveValue(CFG.path)
    expect(screen.getByTestId('sync_branch')).toHaveValue(CFG.branch)
    expect(screen.getByTestId('sync_device')).toHaveValue('Handy')
    expect(screen.getByTestId('sync_token')).toHaveValue('')
    expect(screen.getByTestId('sync_token_status')).toHaveTextContent('Token gespeichert ✓')
    expect(btn('btn_sync')).not.toBeDisabled()
    expectTokenOnlyInPasswordField()
  })
})

describe('connection test', () => {
  const cases: [string, Error, string][] = [
    ['AuthError', new AuthError('Token ungültig oder abgelaufen'), 'Token ungültig oder abgelaufen'],
    ['AuthError403', new AuthError('x', 'forbidden'), 'Keine Berechtigung oder Limit erreicht'],
    ['NotFoundError', new NotFoundError('x', 'repo'), 'Repository nicht gefunden oder Token hat keinen Zugriff'],
    ['NotFoundBranch', new NotFoundError('x', 'branch'), 'Branch „main“ nicht gefunden'],
    ['SyncTimeoutError', new SyncTimeoutError(), 'Zeitüberschreitung bei GitHub. Bitte erneut versuchen.'],
    ['ServerError', new ServerError(503), 'GitHub ist gerade nicht erreichbar (Fehler 503). Bitte später erneut versuchen.'],
    ['ConflictError', new ConflictError(), 'zwischenzeitlich geändert'],
    ['RateLimitError', new RateLimitError(), 'GitHub-Limit erreicht. Bitte später erneut versuchen.'],
    ['NetworkError', new NetworkError(), 'Keine Verbindung zu GitHub. Bist du offline?'],
    ['ResponseError', new ResponseError(), 'Antwort von GitHub ist ungültig.'],
    ['ConfigError', new ConfigError(), 'Die Konfiguration für den Abgleich ist ungültig.'],
    ['unknown', new Error('boom https://api.github.com/repos/x/y'), 'Abgleich fehlgeschlagen.'],
  ]

  it('testConnection_showsGermanMessagePerErrorClass', async () => {
    for (const [name, error, text] of cases) {
      const repo = newRepo()
      await preconfigure(repo)
      const gw = { ...memGateway(), test: vi.fn(async () => { throw error }) }
      const { unmount } = await show(repo, factoryFor(gw))
      await userEvent.setup().click(btn('btn_sync_test'))
      const banner = await screen.findByTestId('sync_error')
      expect(banner.textContent, name).toContain(text)
      expect(banner).toHaveAttribute('role', 'alert')
      expect(banner.textContent).not.toContain('api.github.com')
      unmount()
    }
  })

  it('testConnection_ok_showsHint', async () => {
    const repo = newRepo()
    await preconfigure(repo)
    const gw = memGateway()
    const factory = factoryFor(gw)
    await show(repo, factory)
    await userEvent.setup().click(btn('btn_sync_test'))
    expect(await screen.findByTestId('sync_test_ok')).toHaveTextContent(
      'Verbindung erfolgreich: Repository und Branch gefunden. Schreibrechte werden erst beim Abgleich endgültig geprüft.')
    expect(gw.test).toHaveBeenCalledTimes(1)
    // uses the SAVED config and token
    expect(factory).toHaveBeenCalledWith({ repo: CFG.repo, path: CFG.path, branch: CFG.branch }, TOKEN)
    expect(screen.queryByTestId('sync_error')).toBeNull()
  })
})

describe('sync', () => {
  it('syncButton_runsSync_showsCountsAndLastSync', async () => {
    const repo = newRepo()
    await preconfigure(repo)
    await repo.saveExercise(ex('e1'))
    await repo.saveWorkout(wo('w-local'))
    const gw = memGateway(fileOf({ exercises: [ex('e1')], workouts: [wo('w-remote')] }))
    const factory = factoryFor(gw)
    await show(repo, factory)
    expect(screen.getByTestId('sync_status')).toHaveTextContent('Noch nie abgeglichen')
    await userEvent.setup().click(btn('btn_sync'))
    expect(await screen.findByTestId('sync_result')).toHaveTextContent('1 Trainings geladen, 1 hochgeladen')
    expect(factory).toHaveBeenCalledWith({ repo: CFG.repo, path: CFG.path, branch: CFG.branch }, TOKEN)
    const at = (await repo.getMeta('lastSyncAt'))!
    expect(screen.getByTestId('sync_status').textContent).toBe(`Letzter Abgleich: ${formatLocal(at)}`)
    expect(screen.getByTestId('sync_status').textContent).toMatch(/^Letzter Abgleich: \d\d\.\d\d\.\d{4} \d\d:\d\d$/)
    expect((await repo.workoutsNow()).map(w => w.id).sort()).toEqual(['w-local', 'w-remote'])
    expect(JSON.parse(gw.file!.content).workouts.map((w: Workout) => w.id).sort()).toEqual(['w-local', 'w-remote'])
    expect(btn('btn_sync')).not.toBeDisabled()
    expect(btn('btn_sync')).toHaveTextContent('Synchronisieren')
    expectTokenOnlyInPasswordField()
  })

  it('syncButton_allUpToDate_message', async () => {
    const repo = newRepo()
    await preconfigure(repo)
    await show(repo, factoryFor(memGateway()))
    await userEvent.setup().click(btn('btn_sync'))
    expect(await screen.findByTestId('sync_result')).toHaveTextContent('Alles aktuell')
    expect(screen.getByTestId('sync_result')).toHaveTextContent('0 Trainings geladen, 0 hochgeladen')
  })

  it('syncButton_disabledWithoutConfigOrToken', async () => {
    const none = newRepo()
    const { unmount } = await show(none, factoryFor(memGateway()))
    expect(btn('btn_sync')).toBeDisabled()
    expect(btn('btn_sync_test')).toBeDisabled()
    expect(screen.getByTestId('sync_hint')).toHaveTextContent('Bitte zuerst Repository und Token speichern.')
    unmount()
    const noToken = newRepo()
    await preconfigure(noToken, null)
    const r2 = await show(noToken, factoryFor(memGateway()))
    expect(btn('btn_sync')).toBeDisabled()
    expect(screen.getByTestId('sync_hint')).toBeInTheDocument()
    r2.unmount()
    const noCfg = newRepo()
    await noCfg.setSecret(TOKEN_KEY, TOKEN)
    const r3 = await show(noCfg, factoryFor(memGateway()))
    expect(btn('btn_sync')).toBeDisabled()
    r3.unmount()
    const ok = newRepo()
    await preconfigure(ok)
    await show(ok, factoryFor(memGateway()))
    expect(btn('btn_sync')).not.toBeDisabled()
    expect(screen.queryByTestId('sync_hint')).toBeNull()
  })

  it('syncButton_disabledWhileRunning_andDoubleTapRunsOnce', async () => {
    const repo = newRepo()
    await preconfigure(repo)
    const gate = deferred<{ content: string; sha: string } | null>()
    const gw = { ...memGateway(), getFile: vi.fn(() => gate.promise) }
    const factory = factoryFor(gw)
    await show(repo, factory)
    const b = btn('btn_sync')
    // two taps handled in the same tick: the second must be ignored by the guard, not only by `disabled`
    act(() => { b.click(); b.click() })
    await waitFor(() => expect(gw.getFile).toHaveBeenCalledTimes(1))
    expect(factory).toHaveBeenCalledTimes(1)
    expect(btn('btn_sync')).toBeDisabled()
    expect(btn('btn_sync')).toHaveTextContent('Synchronisiere …')
    for (const id of ['btn_sync_save', 'btn_sync_test', 'btn_clear_token']) expect(btn(id)).toBeDisabled()
    fireEvent.click(btn('btn_sync'))
    gate.resolve(null)
    expect(await screen.findByTestId('sync_result')).toBeInTheDocument()
    expect(gw.getFile).toHaveBeenCalledTimes(1)
    expect(btn('btn_sync')).not.toBeDisabled()
  })

  it('clearToken_confirm_removesSecret_disablesSync', async () => {
    const repo = newRepo()
    await preconfigure(repo)
    await show(repo, factoryFor(memGateway()))
    const user = userEvent.setup()
    await user.click(btn('btn_clear_token'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.click(screen.getByTestId('btn_clear_token_cancel'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(await repo.getSecret(TOKEN_KEY)).toBe(TOKEN)
    await user.click(btn('btn_clear_token'))
    await user.click(screen.getByTestId('btn_clear_token_confirm'))
    await waitFor(() => expect(btn('btn_sync')).toBeDisabled())
    expect(await repo.getSecret(TOKEN_KEY)).toBeNull()
    expect(screen.queryByTestId('sync_token_status')).toBeNull()
    expect(screen.getByTestId('sync_hint')).toBeInTheDocument()
    expect(btn('btn_clear_token')).toBeDisabled()
    expect(await repo.getMeta(CONFIG_KEY)).not.toBeNull()
  })
})

describe('token safety', () => {
  it('tokenOnlyInPasswordInput', async () => {
    const repo = newRepo()
    await show(repo, factoryFor(memGateway()))
    const user = userEvent.setup()
    await fillAll(user)
    const tokenInput = screen.getByTestId('sync_token') as HTMLInputElement
    expect(tokenInput.type).toBe('password')
    expect(tokenInput.value).toBe(TOKEN)
    expectTokenOnlyInPasswordField()
    await user.click(btn('btn_sync_save'))
    await waitFor(() => expect(screen.getByTestId('sync_token_status')).toBeInTheDocument())
    await user.click(btn('btn_sync_test'))
    await screen.findByTestId('sync_test_ok')
    await user.click(btn('btn_sync'))
    await screen.findByTestId('sync_result')
    expectTokenOnlyInPasswordField()
    // exactly one element can ever carry the token as value, and only while typing
    await user.type(screen.getByTestId('sync_token'), TOKEN)
    const holders = [...document.querySelectorAll('input')].filter(i => i.value.includes(TOKEN))
    expect(holders).toHaveLength(1)
    expect(holders[0].type).toBe('password')
  })

  it('describeSyncError_returnsFixedTextPerClass_withoutUsingMessages', () => {
    const all: Error[] = [
      new AuthError(`m ${TOKEN}`), new AuthError(`m ${TOKEN}`, 'forbidden'), new AuthError(`m ${TOKEN}`, 'readonly'),
      new NotFoundError(`m ${TOKEN}`), new NotFoundError(`m ${TOKEN}`, 'repo'), new NotFoundError(`m ${TOKEN}`, 'branch'),
      new ConflictError(`m ${TOKEN}`), new NetworkError(`m ${TOKEN}`), new SyncTimeoutError(`m ${TOKEN}`), new ServerError(502),
      new RateLimitError(`m ${TOKEN}`), new ResponseError(`m ${TOKEN}`), new ConfigError(`m ${TOKEN}`),
      new SyncDataError(`Die Sync-Datei auf GitHub ist ungültig: ${TOKEN}`),
      new SyncDataError(`Die Sync-Datei auf GitHub ist ungültig: workouts[0].date: ungültiges Datum (${TOKEN})`),
      new SyncDataError(`Die zusammengeführten Daten ${TOKEN}`), new SyncDataError(TOKEN),
      new Error(`https://x/?t=${TOKEN}`),
    ]
    for (const e of all) expect(describeSyncError(e, { branch: 'main' }), e.name).not.toContain(TOKEN)
    expect(describeSyncError(new SyncDataError(`Die Sync-Datei auf GitHub ist ungültig: workouts[0].date: ungültiges Datum (${TOKEN})`)))
      .toBe('Die Datei im GitHub-Repository ist ungültig: workouts[0].date: ungültiges Datum. Es wurde nichts verändert.')
    expect(describeSyncError(new Error('x'))).toBe('Abgleich fehlgeschlagen.')
  })

  it('safeText_filtersTokenBearingMessage_branchEqualsToken', async () => {
    // the only way a fixed text can carry the token: the user pasted the token into the branch field
    const repo = newRepo()
    await repo.setMeta(CONFIG_KEY, JSON.stringify({ ...CFG, branch: TOKEN }))
    await repo.setSecret(TOKEN_KEY, TOKEN)
    expect(describeSyncError(new NotFoundError('x', 'branch'), { branch: TOKEN })).toContain(TOKEN) // the describer would leak it
    const gw = { ...memGateway(), test: vi.fn(async () => { throw new NotFoundError('x', 'branch') }), getFile: vi.fn(async () => { throw new NotFoundError('x', 'branch') }) }
    await show(repo, factoryFor(gw))
    const user = userEvent.setup()
    await user.click(btn('btn_sync_test'))
    expect(await screen.findByTestId('sync_error')).toHaveTextContent(/^Abgleich fehlgeschlagen\.$/)
    await user.click(btn('btn_sync'))
    await waitFor(() => expect(gw.getFile).toHaveBeenCalled())
    expect(await screen.findByTestId('sync_error')).toHaveTextContent(/^Abgleich fehlgeschlagen\.$/)
    expect(screen.getByTestId('sync_error').textContent).not.toContain(TOKEN)
  })

  it('errorMessages_neverContainToken_realGateway_domAndConsole', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map(m => vi.spyOn(console, m).mockImplementation(() => {}))
    type Spec = number | 'offline' | 'badutf8' | 'nonobject' | 'hang' | 'ok' | 'tokenfile'
    let sc: { repo: Spec; branch: Spec; get: Spec; put: Spec } = { repo: 'ok', branch: 'ok', get: 'ok', put: 'ok' }
    const reply = (spec: Spec, init: RequestInit | undefined, okBody: unknown): Promise<Response> => {
      if (spec === 'offline') throw new TypeError(`Failed to fetch (Authorization: Bearer ${TOKEN})`)
      if (spec === 'hang') return new Promise((_r, rej) => init?.signal?.addEventListener('abort', () => rej(new Error(`aborted ${TOKEN}`))))
      if (spec === 'nonobject') return Promise.resolve(new Response(JSON.stringify([TOKEN]), { status: 200 }))
      if (spec === 'tokenfile') { // valid JSON whose parse error quotes the token
        const file = JSON.stringify({ formatVersion: 2, exercises: [{ id: 'e1', name: 'x', group: TOKEN, kind: 'WEIGHT_REPS', archived: false, updatedAt: T }], workouts: [], deleted: [] })
        return Promise.resolve(new Response(JSON.stringify({ sha: 's', encoding: 'base64', size: file.length, content: btoa(file) }), { status: 200 }))
      }
      if (spec === 'badutf8') {
        const bytes = [...new TextEncoder().encode(TOKEN), 0xff, 0xfe]
        return Promise.resolve(new Response(JSON.stringify({ sha: 's', encoding: 'base64', size: 3, content: btoa(String.fromCharCode(...bytes)) }), { status: 200 }))
      }
      if (spec === 'ok') return Promise.resolve(new Response(JSON.stringify(okBody), { status: okBody === null ? 404 : 200 }))
      return Promise.resolve(new Response(JSON.stringify({ message: `Bad credentials ${TOKEN}`, token: TOKEN }), { status: spec }))
    }
    const fetchFn = ((url: RequestInfo | URL, init?: RequestInit) => {
      const u = String(url)
      if (u.includes('/branches/')) return reply(sc.branch, init, { name: 'main' })
      if (u.includes('/contents/')) {
        return init?.method === 'PUT' ? reply(sc.put, init, { content: { sha: 'n' } }) : reply(sc.get, init, null)
      }
      return reply(sc.repo, init, { permissions: { push: true } })
    }) as typeof fetch
    const repo = newRepo()
    await show(repo, (cfg, token) => createGitHubGateway(cfg, token, fetchFn, { timeoutMs: 30 }))
    const user = userEvent.setup()
    await fillAll(user)
    await user.click(btn('btn_sync_save'))
    await waitFor(() => expect(screen.getByTestId('sync_token_status')).toBeInTheDocument())
    expect((screen.getByTestId('sync_token') as HTMLInputElement).value).toBe('')

    const testScenarios: Partial<typeof sc>[] = [
      ...([401, 403, 404, 429, 500, 'offline', 'nonobject', 'hang'] as Spec[]).map(repoSpec => ({ repo: repoSpec })),
      { branch: 404 }, { branch: 401 }, { branch: 'offline' }, { branch: 'hang' },
    ]
    const syncScenarios: Partial<typeof sc>[] = [
      ...([401, 403, 429, 500, 'offline', 'badutf8', 'tokenfile', 'nonobject', 'hang'] as Spec[]).map(get => ({ get })),
      ...([404, 403, 422, 500, 'offline', 'nonobject', 'hang'] as Spec[]).map(put => ({ get: 404 as Spec, put })),
      { get: 404, put: 409 },
    ]
    const run = async (id: 'btn_sync_test' | 'btn_sync', over: Partial<typeof sc>) => {
      sc = { repo: 'ok', branch: 'ok', get: 'ok', put: 'ok', ...over }
      await user.click(btn(id))
      await screen.findByTestId('sync_error', undefined, { timeout: 5000 })
      await waitFor(() => expect(btn(id)).not.toBeDisabled(), { timeout: 5000 })
      expectTokenOnlyInPasswordField()
      expect(document.body.innerHTML).not.toContain(TOKEN)
      for (const sp of spies) expect(JSON.stringify(sp.mock.calls)).not.toContain(TOKEN)
    }
    for (const o of testScenarios) await run('btn_sync_test', o)
    for (const o of syncScenarios) await run('btn_sync', o)
    expect(screen.getByTestId('sync_error').textContent).toBeTruthy()
  }, 60_000)

  it('ui_timeoutMessage_andButtonsReenabled', async () => {
    const repo = newRepo()
    await preconfigure(repo)
    const hang = (_u: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_r, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('x'))))
    await show(repo, (cfg, token) => createGitHubGateway(cfg, token, hang as typeof fetch, { timeoutMs: 20 }))
    await userEvent.setup().click(btn('btn_sync'))
    expect((await screen.findByTestId('sync_error')).textContent).toBe('Zeitüberschreitung bei GitHub. Bitte erneut versuchen.')
    for (const id of ['btn_sync', 'btn_sync_test', 'btn_sync_save', 'btn_clear_token']) expect(btn(id)).not.toBeDisabled()
    expect(btn('btn_sync')).toHaveTextContent('Synchronisieren')
  })

  it('tokenField_hasPasswordManagerIgnoreAttributes', async () => {
    await show(newRepo())
    const t = screen.getByTestId('sync_token')
    expect(t).toHaveAttribute('data-1p-ignore')
    expect(t).toHaveAttribute('data-lpignore', 'true')
    expect(t).toHaveAttribute('data-bwignore')
    expect(t).toHaveAttribute('autocomplete', 'off')
    expect(t.getAttribute('name') ?? '').not.toMatch(/pass/i)
    expect(t.closest('form')).toBeNull()
    expect(document.querySelector('form')).toBeNull()
  })

  it('syncDataError_showsDetailAndNothingChanged', async () => {
    const repo = newRepo()
    await preconfigure(repo)
    const gw = memGateway()
    gw.getFile.mockResolvedValueOnce({ content: 'kein json', sha: 'x' })
    await show(repo, factoryFor(gw))
    await userEvent.setup().click(btn('btn_sync'))
    const banner = await screen.findByTestId('sync_error')
    expect(banner.textContent).toBe('Die Datei im GitHub-Repository ist ungültig: Keine gültige JSON-Datei. Es wurde nichts verändert.')
    expect(gw.putFile).not.toHaveBeenCalled()
  })

  it('console_neverReceivesToken', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map(m => vi.spyOn(console, m).mockImplementation(() => {}))
    const repo = newRepo()
    await show(repo, factoryFor({
      ...memGateway(),
      test: vi.fn(async () => { throw new AuthError(`x ${TOKEN}`) }),
      getFile: vi.fn(async () => { throw new Error(`y ${TOKEN}`) }),
    }))
    const user = userEvent.setup()
    await fillAll(user)
    await user.click(btn('btn_sync_save'))
    await waitFor(() => expect(screen.getByTestId('sync_token_status')).toBeInTheDocument())
    await user.click(btn('btn_sync_test'))
    await screen.findByTestId('sync_error')
    await user.click(btn('btn_sync'))
    await waitFor(() => expect(btn('btn_sync')).not.toBeDisabled())
    await user.click(btn('btn_clear_token'))
    await user.click(screen.getByTestId('btn_clear_token_confirm'))
    await waitFor(() => expect(screen.queryByTestId('sync_token_status')).toBeNull())
    for (const s of spies) expect(JSON.stringify(s.mock.calls)).not.toContain(TOKEN)
  })
})

describe('exclusion and lifecycle', () => {
  it('sync_andDataSection_mutuallyExclusive', async () => {
    const repo = newRepo()
    await preconfigure(repo)
    const gate = deferred<null>()
    const gw = { ...memGateway(), getFile: vi.fn(() => gate.promise) }
    render(
      <RepoProvider repository={repo}><MemoryRouter><SettingsScreen gatewayFactory={factoryFor(gw)} /></MemoryRouter></RepoProvider>,
    )
    await waitFor(() => expect(btn('btn_sync')).not.toBeDisabled())
    const user = userEvent.setup()
    // sync running -> data operations are blocked
    await user.click(btn('btn_sync'))
    await waitFor(() => expect(btn('btn_import')).toBeDisabled())
    expect(btn('btn_export')).toBeDisabled()
    gate.resolve(null)
    await screen.findByTestId('sync_result')
    await waitFor(() => expect(btn('btn_import')).not.toBeDisabled())
    expect(btn('btn_export')).not.toBeDisabled()
    // import dialog open -> sync is blocked
    const file = new File([toJson(fileOf({ exercises: [ex('e1')] }))], 'in.json', { type: 'application/json' })
    await user.upload(screen.getByTestId('import_file_input') as HTMLInputElement, file)
    await screen.findByTestId('import_dialog')
    expect(btn('btn_sync')).toBeDisabled()
    expect(btn('btn_sync_test')).toBeDisabled()
    await user.click(screen.getByTestId('btn_import_cancel'))
    await waitFor(() => expect(btn('btn_sync')).not.toBeDisabled())
  })

  it('dataSection_reportsBusy_andHonoursExternalBusy', async () => {
    const repo = newRepo()
    const gate = deferred<void>()
    const onBusy = vi.fn()
    const saveFile = vi.fn(() => gate.promise)
    const { rerender } = render(<RepoProvider repository={repo}><DataSection saveFile={saveFile} canShare={false} onBusyChange={onBusy} /></RepoProvider>)
    await userEvent.setup().click(btn('btn_export'))
    await waitFor(() => expect(onBusy).toHaveBeenLastCalledWith(true))
    expect(btn('btn_export')).toBeDisabled()
    await act(async () => { gate.resolve() })
    await waitFor(() => expect(onBusy).toHaveBeenLastCalledWith(false))
    rerender(<RepoProvider repository={repo}><DataSection saveFile={saveFile} canShare={false} externalBusy /></RepoProvider>)
    expect(btn('btn_export')).toBeDisabled()
    expect(btn('btn_import')).toBeDisabled()
    fireEvent.click(btn('btn_export'))
    expect(saveFile).toHaveBeenCalledTimes(1)
  })

  it('unmountDuringSync_noWarning', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const repo = newRepo()
    await preconfigure(repo)
    await repo.saveWorkout(wo('w-local'))
    const gate = deferred<null>()
    const gw = { ...memGateway(), getFile: vi.fn(() => gate.promise) }
    const { unmount } = await show(repo, factoryFor(gw))
    await userEvent.setup().click(btn('btn_sync'))
    await waitFor(() => expect(gw.getFile).toHaveBeenCalled())
    unmount()
    gate.resolve(null)
    await flush()
    await waitFor(async () => expect(await repo.getMeta('lastSyncAt')).not.toBeNull()) // the sync itself continued
    expect(gw.putFile).toHaveBeenCalledTimes(1)
    await flush()
    expect(errorSpy).not.toHaveBeenCalled()
    expect(warnSpy).not.toHaveBeenCalled()
  })

  it('syncDoesNotTouchRunningWorkout_endToEnd', async () => {
    const repo = newRepo()
    await preconfigure(repo)
    await repo.saveExercise(ex('e1'))
    await repo.saveWorkout(wo('running', { finishedAt: null, updatedAt: '2026-11-18T09:00:00.000Z' }))
    const before = JSON.stringify(await repo.runningWorkout())
    const gw = memGateway(fileOf({ exercises: [ex('e1'), ex('e9')], workouts: [wo('other-1'), wo('other-2')] }))
    render(<RepoProvider repository={repo}><MemoryRouter><SettingsScreen gatewayFactory={factoryFor(gw)} /></MemoryRouter></RepoProvider>)
    await waitFor(() => expect(btn('btn_sync')).not.toBeDisabled())
    await userEvent.setup().click(btn('btn_sync'))
    expect(await screen.findByTestId('sync_result')).toHaveTextContent('2 Trainings geladen')
    expect(JSON.stringify(await repo.runningWorkout())).toBe(before)
    expect(gw.file!.content).not.toContain('"running"')
    expect((await repo.workoutsNow()).map(w => w.id).sort()).toEqual(['other-1', 'other-2', 'running'])
  })
})

describe('content and style', () => {
  it('help_textMentionsReadmeAndContentsPermission', async () => {
    await show(newRepo())
    const help = screen.getByTestId('sync_help')
    expect(help.tagName).toBe('DETAILS')
    expect(within(help).getByText('So richtest du den Abgleich ein').tagName).toBe('SUMMARY')
    const text = help.textContent ?? ''
    expect(text).toContain('PRIVATES Repository')
    expect(text).toContain('README')
    expect(text).toContain('Fine-grained tokens')
    expect(text).toContain('Contents: Read and write')
    expect(text).toContain('Verbindung testen')
    expect(text).toContain('Deine Trainingsdaten liegen dann in deinem privaten GitHub-Repository. Der Token bleibt nur auf diesem Gerät gespeichert.')
  })

  it('lastSync_formatted_localTime', async () => {
    const repo = newRepo()
    await repo.setMeta('lastSyncAt', new Date(2026, 10, 18, 14, 32, 5).toISOString())
    await show(repo)
    expect(screen.getByTestId('sync_status')).toHaveTextContent('Letzter Abgleich: 18.11.2026 14:32')
    expect(formatLocal(new Date(2026, 0, 5, 7, 4).toISOString())).toBe('05.01.2026 07:04')
    expect(formatLocal('kaputt')).toBe('')
  })

  it('labelsAndTargets', async () => {
    await show(newRepo())
    for (const [label, id] of [['Repository', 'sync_repo'], ['Pfad', 'sync_path'], ['Branch', 'sync_branch'], ['Gerätename', 'sync_device'], ['Token', 'sync_token']] as const) {
      expect(screen.getByLabelText(label)).toBe(screen.getByTestId(id))
    }
    expect(screen.getByTestId('sync_repo')).toHaveAttribute('placeholder', 'besitzer/name')
    const t = screen.getByTestId('sync_token')
    expect(t).toHaveAttribute('type', 'password')
    expect(t).toHaveAttribute('autocomplete', 'off')
    expect(t).toHaveAttribute('autocapitalize', 'off')
    expect(t).toHaveAttribute('spellcheck', 'false')
    expect(t).toHaveValue('')
    for (const [id, name] of [['btn_sync_save', 'Speichern'], ['btn_sync_test', 'Verbindung testen'], ['btn_sync', 'Synchronisieren'], ['btn_clear_token', 'Token löschen']] as const) {
      expect(btn(id)).toHaveTextContent(name)
    }
    expect(screen.getByTestId('sync_status').parentElement).toHaveAttribute('aria-live', 'polite')
    const css = readFileSync(resolve(__dirname, 'sync-section.css'), 'utf8')
    for (const sel of ['\\.sync-btn', '\\.sync-field input', '\\.sync-help summary']) {
      const m = new RegExp(`${sel}\\s*\\{([^}]*)\\}`).exec(css)
      expect(m, sel).not.toBeNull()
      expect(Number(/min-height:\s*(\d+)px/.exec(m![1])?.[1]), sel).toBeGreaterThanOrEqual(48)
    }
    expect(Number(/\.sync-actions\s*\{[^}]*gap:\s*(\d+)px/.exec(css)?.[1])).toBeGreaterThanOrEqual(8)
    // focus ring comes from the global :focus-visible rule; no rule may remove it
    expect(css).not.toMatch(/outline:\s*(none|0)/)
  })

  it('colors_meetContrast', () => {
    const theme = readFileSync(resolve(__dirname, '../theme.css'), 'utf8')
    const css = readFileSync(resolve(__dirname, 'sync-section.css'), 'utf8')
    const settingsCss = readFileSync(resolve(__dirname, 'settings.css'), 'utf8')
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const ratio = (a: string, b: string) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }
    const v = (src: string, n: string) => new RegExp(`${n}:\\s*(#[0-9a-fA-F]{6})`).exec(src)![1]
    const surface = v(theme, '--surface')
    expect(ratio(v(theme, '--text-muted'), surface)).toBeGreaterThanOrEqual(4.5) // status, token status, help note
    expect(ratio(v(theme, '--text'), surface)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(v(theme, '--on-accent'), v(theme, '--accent'))).toBeGreaterThanOrEqual(4.5) // primary button
    expect(ratio(v(theme, '--accent'), surface)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(/\.field-error\s*\{[^}]*color:\s*(#[0-9a-fA-F]{6})/.exec(settingsCss)![1], surface)).toBeGreaterThanOrEqual(4.5)
    expect(ratio('#ffb4b4', surface)).toBeGreaterThanOrEqual(4.5) // invalid input border
    expect(css).toContain('border-color: #ffb4b4')
    expect(ratio(v(css, '--wk-error-text'), v(css, '--wk-error-bg'))).toBeGreaterThanOrEqual(4.5) // error banner
    expect(ratio(v(settingsCss, '--data-ok-text'), v(settingsCss, '--data-ok-bg'))).toBeGreaterThanOrEqual(4.5) // success messages
    // no hard-coded foreground colours other than the checked ones
    for (const m of css.matchAll(/(?<![-\w])color:\s*(#[0-9a-fA-F]{6})/g)) expect(ratio(m[1], surface)).toBeGreaterThanOrEqual(4.5)
  })
})
