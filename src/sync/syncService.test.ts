import { afterEach, describe, expect, it, vi } from 'vitest';
import Dexie from 'dexie';
import { defaultSettings, type Exercise, type Settings, type Tombstone, type Workout } from '../domain/model';
import { FitnessDb } from '../data/db';
import { FitnessRepository } from '../data/repository';
import { parseExport, toJson, type ExportFile } from '../data/exportFile';
import type { SyncData } from './merge';
import { AuthError, ConflictError, NetworkError, RateLimitError, ResponseError, SyncTimeoutError, createGitHubGateway, decodeBase64Utf8, encodeBase64Utf8, type GitHubGateway } from './github';
import { runSync, SyncDataError } from './syncService';

// ---------- helpers ----------

const instant = async (): Promise<void> => {};
const T = (m: number) => new Date(Date.UTC(2026, 10, 18, 10, m, 0, 0)).toISOString();

class Clock {
  private t: number;
  constructor(iso: string) { this.t = Date.parse(iso); }
  set(iso: string) { this.t = Date.parse(iso); }
  now = () => new Date(this.t);
}

let counter = 0;
const opened: FitnessDb[] = [];
const names: string[] = [];

interface Device { name: string; db: FitnessDb; repo: FitnessRepository; clock: Clock; sync: (gw: GitHubGateway) => ReturnType<typeof runSync> }

function device(name: string, at = T(0)): Device {
  const dbName = `sync-${name}-${++counter}-${Math.random().toString(36).slice(2)}`;
  names.push(dbName);
  const db = new FitnessDb(dbName);
  opened.push(db);
  const clock = new Clock(at);
  const repo = new FitnessRepository(db, clock.now);
  return { name, db, repo, clock, sync: (gw) => runSync(repo, gw, name, clock.now, { sleep: instant }) };
}

afterEach(async () => {
  vi.restoreAllMocks();
  for (const d of opened.splice(0)) d.close();
  for (const n of names.splice(0)) await Dexie.delete(n);
});

const ex = (id: string, o: Partial<Exercise> = {}): Exercise => ({
  id, name: `Übung ${id}`, group: 'CHEST', kind: 'WEIGHT_REPS', archived: false, updatedAt: T(0), ...o,
});
const wo = (id: string, o: Partial<Workout> = {}): Workout => ({
  id, date: '2026-11-18', startedAt: T(0), finishedAt: T(1), exerciseOrder: ['e1'],
  sets: [{ id: `${id}-s1`, exerciseId: 'e1', weightKg: 50, reps: 5, done: true }],
  quick: null, updatedAt: T(1), ...o,
});
const tuned = (o: Partial<Settings> = {}): Settings => ({ ...defaultSettings(), minSetsPerDay: 5, ...o });

/** In-memory GitHub file with a version counter, forced conflicts, a get hook and a call log. */
class FakeGateway implements GitHubGateway {
  file: { content: string; sha: string } | null = null;
  version = 0;
  forcedConflicts = 0;
  log: string[] = [];
  messages: string[] = [];
  /** One-shot by convention: runs after the file was read, before getFile returns. */
  onGet: (() => Promise<void>) | undefined;

  async getFile() {
    this.log.push('get');
    const f = this.file ? { ...this.file } : null;
    const hook = this.onGet;
    if (hook) await hook();
    return f;
  }

  async putFile(content: string, sha: string | null, message: string) {
    this.log.push('put');
    if (this.forcedConflicts > 0) { this.forcedConflicts--; throw new ConflictError(); }
    if ((this.file?.sha ?? null) !== sha) throw new ConflictError();
    this.version++;
    this.messages.push(message);
    this.file = { content, sha: `sha${this.version}` };
    return { sha: this.file.sha };
  }

  async test() { this.log.push('test'); }

  data(): ExportFile {
    if (!this.file) throw new Error('no file');
    const p = parseExport(this.file.content);
    if (!p.ok) throw new Error(p.error);
    return p.file;
  }

  seed(f: Partial<ExportFile>) {
    const full: ExportFile = { formatVersion: 2, exercises: [], workouts: [], settings: defaultSettings(), deleted: [], ...f };
    this.version++;
    this.file = { content: toJson(full), sha: `sha${this.version}` };
  }
}

const ids = (xs: { id: string }[]) => xs.map((x) => x.id).sort();
const remoteWorkout = (gw: FakeGateway, id: string) => gw.data().workouts.find((w) => w.id === id);
const localWorkout = async (d: Device, id: string) => (await d.repo.workoutsNow()).find((w) => w.id === id);

/** Everything a device holds that takes part in sync, in a comparable form. */
async function state(d: Device): Promise<SyncData & { running: Workout[] }> {
  const s = await d.repo.syncSnapshot();
  const sort = <X extends { id: string }>(xs: X[]) => [...xs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    exercises: sort(s.exercises),
    workouts: sort(s.workouts),
    settings: s.settings,
    deleted: [...s.deleted].sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`)),
    running: (await d.repo.workoutsNow()).filter((w) => w.finishedAt === null),
  };
}

async function caught(p: Promise<unknown>): Promise<unknown> {
  try { await p; } catch (e) { return e; }
  throw new Error('expected rejection');
}

// ---------- runSync ----------

describe('runSync', () => {
  it('firstSync_createsFile', async () => {
    const A = device('A', T(5));
    await A.repo.saveExercise(ex('e1'));
    await A.repo.saveWorkout(wo('w1'));
    const gw = new FakeGateway();
    const r = await A.sync(gw);
    expect(gw.log).toEqual(['get', 'put']);
    expect(gw.messages).toEqual([`Sync A ${T(5)}`]);
    const f = gw.data();
    expect(JSON.parse(gw.file!.content).formatVersion).toBe(2);
    expect(f.exercises).toEqual([{ ...ex('e1'), updatedAt: T(5) }]);
    expect(f.workouts).toEqual([{ ...wo('w1'), updatedAt: T(5) }]);
    expect(f.deleted).toEqual([]);
    expect(r).toEqual({ downloadedWorkouts: 0, uploadedWorkouts: 1, at: T(5) });
  });

  it('secondDevice_downloadsAndMerges', async () => {
    const gw = new FakeGateway();
    const A = device('A', T(1));
    await A.repo.saveWorkout(wo('w1'));
    await A.sync(gw);
    const B = device('B', T(2));
    await B.repo.saveWorkout(wo('w2'));
    const r = await B.sync(gw);
    expect(r).toEqual({ downloadedWorkouts: 1, uploadedWorkouts: 1, at: T(2) });
    expect(ids(await B.repo.workoutsNow())).toEqual(['w1', 'w2']);
    expect(ids(gw.data().workouts)).toEqual(['w1', 'w2']);
    await A.sync(gw);
    expect(await state(A)).toEqual(await state(B));
  });

  it('conflict_retriesThenSucceeds', async () => {
    const gw = new FakeGateway();
    const A = device('A', T(3));
    await A.repo.saveWorkout(wo('w1'));
    const C = device('C', T(4));
    await C.repo.saveWorkout(wo('w3'));
    // Another device writes between A's read and A's write.
    gw.onGet = async () => { gw.onGet = undefined; await C.sync(gw); };
    const r = await A.sync(gw);
    expect(gw.log).toEqual(['get', 'get', 'put', 'put', 'get', 'put']);
    expect(ids(gw.data().workouts)).toEqual(['w1', 'w3']);
    expect(ids(await A.repo.workoutsNow())).toEqual(['w1', 'w3']);
    expect(r.downloadedWorkouts).toBe(1);
    expect(r.uploadedWorkouts).toBe(1);
    expect(gw.version).toBe(2);
  });

  it('conflictThreeTimes_failsWithoutDataLoss', async () => {
    const gw = new FakeGateway();
    const B = device('B', T(1));
    await B.repo.saveWorkout(wo('w2'));
    await B.sync(gw);
    const A = device('A', T(2));
    await A.repo.saveExercise(ex('e1'));
    await A.repo.saveWorkout(wo('w1'));
    gw.forcedConflicts = 3;
    const e = await caught(A.sync(gw));
    expect(e).toBeInstanceOf(ConflictError);
    expect(gw.log.slice(-6)).toEqual(['get', 'put', 'get', 'put', 'get', 'put']);
    expect(gw.version).toBe(1);
    expect(await A.repo.getMeta('lastSyncAt')).toBeNull();
    // Local data intact (and the downloaded merge is applied consistently).
    expect(ids(await A.repo.workoutsNow())).toEqual(['w1', 'w2']);
    expect(ids(await A.repo.exercisesNow())).toEqual(['e1']);
    // Idempotent re-run.
    const r = await A.sync(gw);
    expect(r.uploadedWorkouts).toBe(1);
    expect(ids(gw.data().workouts)).toEqual(['w1', 'w2']);
    expect(ids(gw.data().exercises)).toEqual(['e1']);
    const before = gw.version;
    await A.sync(gw);
    expect(gw.version).toBe(before);
  });

  it('runningWorkout_neverUploaded_andUntouched', async () => {
    const gw = new FakeGateway();
    gw.seed({ workouts: [wo('w-remote')] });
    const A = device('A', T(5));
    await A.repo.saveWorkout(wo('w1'));
    await A.repo.saveWorkout(wo('running-xyz', { finishedAt: null, sets: [{ id: 'rs', exerciseId: 'e1', weightKg: 70, reps: 3, done: false }] }));
    const before = await localWorkout(A, 'running-xyz');
    await A.sync(gw);
    expect(gw.file!.content).not.toContain('running-xyz');
    expect(gw.data().workouts.every((w) => w.finishedAt !== null)).toBe(true);
    expect(await localWorkout(A, 'running-xyz')).toEqual(before);
    expect(await A.repo.runningWorkout()).toEqual(before);
    // Second sync (no-op) still leaves it alone.
    await A.sync(gw);
    expect(await localWorkout(A, 'running-xyz')).toEqual(before);
    expect(gw.file!.content).not.toContain('running-xyz');
  });

  it('deleteOnA_syncA_syncB_removesOnB', async () => {
    const gw = new FakeGateway();
    const A = device('A', T(1));
    const B = device('B', T(1));
    await A.repo.saveWorkout(wo('w1'));
    await A.repo.saveWorkout(wo('keep'));
    await A.sync(gw);
    await B.sync(gw);
    expect(ids(await B.repo.workoutsNow())).toEqual(['keep', 'w1']);
    A.clock.set(T(10));
    await A.repo.deleteWorkout('w1');
    await A.sync(gw);
    B.clock.set(T(11));
    await B.sync(gw);
    expect(ids(await B.repo.workoutsNow())).toEqual(['keep']);
    expect((await B.repo.syncSnapshot()).deleted).toEqual([{ kind: 'workout', id: 'w1', deletedAt: T(10) }]);
    expect(remoteWorkout(gw, 'w1')).toBeUndefined();
    expect(gw.data().deleted).toEqual([{ kind: 'workout', id: 'w1', deletedAt: T(10) }]);
    await A.sync(gw);
    await B.sync(gw);
    expect(ids(await A.repo.workoutsNow())).toEqual(['keep']);
    expect(await state(A)).toEqual(await state(B));
  });

  it('deleteOnA_staleCopyOnB_neverResurrects', async () => {
    const gw = new FakeGateway();
    const A = device('A', T(1));
    const B = device('B', T(1));
    await A.repo.saveWorkout(wo('w1'));
    await A.sync(gw);
    await B.sync(gw);
    // B edits its copy at T2 (not synced), A deletes later at T3.
    B.clock.set(T(2));
    await B.repo.saveWorkout({ ...(await localWorkout(B, 'w1'))!, exerciseOrder: ['e1', 'e2'] });
    A.clock.set(T(3));
    await A.repo.deleteWorkout('w1');
    await A.sync(gw);
    B.clock.set(T(4));
    await B.sync(gw);
    expect(await localWorkout(B, 'w1')).toBeUndefined();
    expect(remoteWorkout(gw, 'w1')).toBeUndefined();
    for (const d of [A, B, A, B]) await d.sync(gw);
    expect(await localWorkout(A, 'w1')).toBeUndefined();
    expect(await localWorkout(B, 'w1')).toBeUndefined();
    expect(remoteWorkout(gw, 'w1')).toBeUndefined();
    expect(gw.data().deleted.map((t) => t.id)).toEqual(['w1']);
  });

  it('editAfterDeleteOnB_survivesAndPropagates', async () => {
    const gw = new FakeGateway();
    const A = device('A', T(1));
    const B = device('B', T(1));
    await A.repo.saveWorkout(wo('w1'));
    await A.sync(gw);
    await B.sync(gw);
    A.clock.set(T(2));
    await A.repo.deleteWorkout('w1');
    await A.sync(gw);
    // B edits AFTER the deletion time, then syncs.
    B.clock.set(T(3));
    await B.repo.saveWorkout({ ...(await localWorkout(B, 'w1'))!, exerciseOrder: ['e1', 'nach-loeschung'] });
    await B.sync(gw);
    expect((await localWorkout(B, 'w1'))?.exerciseOrder).toEqual(['e1', 'nach-loeschung']);
    expect(remoteWorkout(gw, 'w1')?.updatedAt).toBe(T(3));
    expect(gw.data().deleted).toEqual([]);
    A.clock.set(T(4));
    await A.sync(gw);
    expect((await localWorkout(A, 'w1'))?.exerciseOrder).toEqual(['e1', 'nach-loeschung']);
    expect((await A.repo.syncSnapshot()).deleted).toEqual([]);
    expect(await state(A)).toEqual(await state(B));
  });

  it('freshDeviceSeeds_dontOverwriteRemote', async () => {
    const gw = new FakeGateway();
    const A = device('A', T(1));
    await A.repo.seedIfEmpty();
    const [first, second] = await A.repo.exercisesNow();
    await A.repo.saveExercise({ ...first, name: 'Umbenannt', group: 'BACK' });
    await A.repo.archiveExercise(second.id);
    await A.repo.saveSettings(tuned());
    await A.sync(gw);
    const version = gw.version;
    const remoteBefore = gw.file!.content;

    const B = device('B', T(9));
    await B.repo.seedIfEmpty();
    const r = await B.sync(gw);
    const bEx = await B.repo.exercisesNow();
    expect(bEx.find((e) => e.id === first.id)).toMatchObject({ name: 'Umbenannt', group: 'BACK', updatedAt: T(1) });
    expect(bEx.find((e) => e.id === second.id)).toMatchObject({ archived: true, updatedAt: T(1) });
    expect(await B.repo.settingsNow()).toEqual({ ...tuned(), updatedAt: T(1) });
    expect(gw.version).toBe(version);
    expect(gw.file!.content).toBe(remoteBefore);
    expect(r.uploadedWorkouts).toBe(0);
    expect(await state(B)).toEqual(await state(A));
  });

  it('localEditDuringSync_isNotOverwritten', async () => {
    const gw = new FakeGateway();
    const A = device('A', T(1));
    const B = device('B', T(1));
    await A.repo.saveExercise(ex('e1'));
    await A.repo.saveWorkout(wo('w1'));
    await A.sync(gw);
    await B.sync(gw);
    // B changes w1, e1 and settings at T2 and uploads.
    B.clock.set(T(2));
    await B.repo.saveWorkout({ ...(await localWorkout(B, 'w1'))!, exerciseOrder: ['von-B'] });
    await B.repo.saveExercise(ex('e1', { name: 'von B' }));
    await B.repo.saveSettings(tuned({ minSetsPerDay: 7 }));
    await B.sync(gw);

    // While A syncs (after its snapshot, before apply) the user edits on A at T3.
    A.clock.set(T(3));
    gw.onGet = async () => {
      gw.onGet = undefined;
      await A.repo.saveWorkout({ ...(await localWorkout(A, 'w1'))!, exerciseOrder: ['von-A'] });
      await A.repo.saveExercise(ex('e1', { name: 'von A' }));
      await A.repo.saveSettings(tuned({ minSetsPerDay: 9 }));
    };
    await A.sync(gw);
    expect((await localWorkout(A, 'w1'))?.exerciseOrder).toEqual(['von-A']);
    expect((await A.repo.exercisesNow())[0].name).toBe('von A');
    expect((await A.repo.settingsNow()).minSetsPerDay).toBe(9);

    // The NEXT sync uploads A's edits.
    A.clock.set(T(4));
    await A.sync(gw);
    expect(remoteWorkout(gw, 'w1')?.exerciseOrder).toEqual(['von-A']);
    expect(gw.data().exercises[0].name).toBe('von A');
    expect(gw.data().settings.minSetsPerDay).toBe(9);
    await B.sync(gw);
    expect(await state(B)).toEqual(await state(A));
  });

  it('corruptRemote_abortsWithoutChange', async () => {
    const A = device('A', T(1));
    await A.repo.saveWorkout(wo('w1'));
    await A.repo.saveWorkout(wo('run', { finishedAt: null }));
    const before = await state(A);
    for (const content of [
      '{ "formatVersion": 2, PRIVATE-CONTENT-not-json',
      JSON.stringify({ formatVersion: 2, exercises: [], workouts: [{ ...wo('x'), quick: { groups: [], note: 42 } }], settings: defaultSettings(), deleted: [], extra: 'PRIVATE-CONTENT' }),
      JSON.stringify({ formatVersion: 99, private: 'PRIVATE-CONTENT' }),
    ]) {
      const gw = new FakeGateway();
      gw.file = { content, sha: 'x' };
      const e = await caught(A.sync(gw));
      expect(e).toBeInstanceOf(SyncDataError);
      expect((e as Error).name).toBe('SyncDataError');
      expect((e as Error).message).not.toContain('PRIVATE-CONTENT');
      expect((e as Error).message).not.toContain(content);
      expect(String(e)).not.toContain('PRIVATE-CONTENT');
      expect(gw.log).toEqual(['get']);
      expect(gw.file.content).toBe(content);
      expect(await state(A)).toEqual(before);
      expect(await A.repo.getMeta('lastSyncAt')).toBeNull();
    }
  });

  it('unchangedContent_isNotWritten', async () => {
    // Remote written by another serializer (compact, other key order) with the same data.
    const file: ExportFile = { formatVersion: 2, exercises: [ex('e1')], workouts: [wo('w1'), wo('w2')], settings: tuned({ updatedAt: T(1) }), deleted: [{ kind: 'workout', id: 'old', deletedAt: T(1) }] };
    const reordered = {
      deleted: file.deleted, settings: file.settings, formatVersion: 2,
      workouts: [...file.workouts].reverse().map(({ updatedAt, ...rest }) => ({ updatedAt, ...rest })),
      exercises: file.exercises,
    };
    const gw = new FakeGateway();
    gw.file = { content: JSON.stringify(reordered), sha: 'given' };
    const B = device('B', T(5));
    const r = await B.sync(gw);
    expect(gw.log).toEqual(['get']);
    expect(gw.file.sha).toBe('given');
    expect(r).toEqual({ downloadedWorkouts: 2, uploadedWorkouts: 0, at: T(5) });
    expect(ids(await B.repo.workoutsNow())).toEqual(['w1', 'w2']);
    expect(await B.repo.getMeta('lastSyncAt')).toBe(T(5));
  });

  it('twoSyncsInARow_secondIsNoop', async () => {
    const gw = new FakeGateway();
    const A = device('A', T(1));
    await A.repo.seedIfEmpty();
    await A.repo.saveWorkout(wo('w1', { quick: { groups: ['BACK'], note: 'Rücken 💪' } }));
    await A.repo.saveSettings(tuned());
    await A.sync(gw);
    const content = gw.file!.content;
    const before = await state(A);
    A.clock.set(T(2));
    const r = await A.sync(gw);
    expect(gw.log).toEqual(['get', 'put', 'get']);
    expect(r).toEqual({ downloadedWorkouts: 0, uploadedWorkouts: 0, at: T(2) });
    expect(gw.file!.content).toBe(content);
    expect(await state(A)).toEqual(before);
  });

  it('result_countsDownloadedAndUploaded', async () => {
    const gw = new FakeGateway();
    const B = device('B', T(1));
    await B.repo.saveWorkout(wo('w1'));
    await B.repo.saveWorkout(wo('w2'));
    await B.sync(gw);
    const A = device('A', T(2));
    await A.repo.saveWorkout(wo('w2', { exerciseOrder: ['neuer'] })); // newer copy of w2
    await A.repo.saveWorkout(wo('w3'));
    expect(await A.sync(gw)).toEqual({ downloadedWorkouts: 1, uploadedWorkouts: 2, at: T(2) });
    expect(await A.sync(gw)).toEqual({ downloadedWorkouts: 0, uploadedWorkouts: 0, at: T(2) });
    B.clock.set(T(3));
    expect(await B.sync(gw)).toEqual({ downloadedWorkouts: 2, uploadedWorkouts: 0, at: T(3) });
  });

  it('lastSyncAt_isStoredOnSuccess_notOnFailure', async () => {
    const A = device('A', T(1));
    const failing: GitHubGateway = {
      getFile: async () => { throw new AuthError(); },
      putFile: async () => { throw new Error('unused'); },
      test: async () => {},
    };
    expect(await caught(A.sync(failing))).toBeInstanceOf(AuthError);
    expect(await A.repo.getMeta('lastSyncAt')).toBeNull();
    const gw = new FakeGateway();
    await A.repo.saveWorkout(wo('w1'));
    await A.sync(gw);
    expect(await A.repo.getMeta('lastSyncAt')).toBe(T(1));
    A.clock.set(T(2));
    gw.forcedConflicts = 3;
    await A.repo.saveWorkout(wo('w2'));
    expect(await caught(A.sync(gw))).toBeInstanceOf(ConflictError);
    expect(await caught(A.sync(failing))).toBeInstanceOf(AuthError);
    expect(await A.repo.getMeta('lastSyncAt')).toBe(T(1));
  });

  it('idempotentAcrossThreeDevices', async () => {
    async function scenario(order: ('A' | 'B' | 'C')[]) {
      const gw = new FakeGateway();
      const D = { A: device('A', T(1)), B: device('B', T(1)), C: device('C', T(1)) };
      for (const d of Object.values(D)) await d.repo.seedIfEmpty();
      const firstSeed = (await D.A.repo.exercisesNow())[0];
      await D.A.repo.saveWorkout(wo('a1'));
      await D.A.repo.saveWorkout(wo('shared', { exerciseOrder: ['alt'] }));
      D.B.clock.set(T(2));
      await D.B.repo.saveWorkout(wo('b1'));
      await D.B.repo.saveWorkout(wo('shared', { exerciseOrder: ['neu-B'] }));
      await D.B.repo.saveExercise({ ...firstSeed, name: 'B-Name' });
      D.C.clock.set(T(3));
      await D.C.repo.saveWorkout(wo('c1'));
      await D.C.repo.saveWorkout(wo('c-del'));
      await D.C.repo.deleteWorkout('c-del');
      await D.C.repo.saveSettings(tuned());
      await D.C.repo.saveWorkout(wo('c-running', { finishedAt: null }));
      // Two full rounds reach a fixed point regardless of the order.
      for (let round = 0; round < 2; round++) for (const k of order) await D[k].sync(gw);
      const sA = await state(D.A), sB = await state(D.B), sC = await state(D.C);
      const strip = ({ running: _r, ...rest }: Awaited<ReturnType<typeof state>>) => rest;
      expect(strip(sB)).toEqual(strip(sA));
      expect(strip(sC)).toEqual(strip(sA));
      expect(sC.running.map((w) => w.id)).toEqual(['c-running']);
      expect(sA.running).toEqual([]);
      expect(ids(sA.workouts)).toEqual(['a1', 'b1', 'c1', 'shared']);
      expect(sA.workouts.find((w) => w.id === 'shared')?.exerciseOrder).toEqual(['neu-B']);
      expect(sA.exercises.find((e) => e.id === firstSeed.id)?.name).toBe('B-Name');
      expect(sA.settings.minSetsPerDay).toBe(5);
      expect(sA.deleted.map((t) => t.id)).toEqual(['c-del']);
      // A further round changes nothing.
      const v = gw.version;
      for (const k of order) await D[k].sync(gw);
      expect(gw.version).toBe(v);
      return { remote: gw.data(), local: strip(sA) };
    }
    const r1 = await scenario(['A', 'B', 'C']);
    const r2 = await scenario(['C', 'A', 'B']);
    expect(r2.local).toEqual(r1.local);
    expect(r2.remote).toEqual(r1.remote);
  });

  it('errorMessages_neverContainToken', async () => {
    const TOKEN = 'ghp_SECRET123';
    const cfg = { repo: 'matthias/fitness-data', path: 'fitness-data.json', branch: 'main' };
    const urls: string[] = [];
    const bodies: string[] = [];
    const errors: unknown[] = [];
    const resp = (s: number, body: unknown = { message: `Bad credentials ${TOKEN}` }) => new Response(JSON.stringify(body), { status: s });
    /** fetch that answers GET with getStatus and PUT with putStatus. */
    const fake = (getStatus: number | 'offline', putStatus: number | 'offline' = 201) => (async (url: RequestInfo | URL, init?: RequestInit) => {
      urls.push(String(url));
      if (init?.body !== undefined) bodies.push(String(init.body));
      const s = (init?.method ?? 'GET') === 'PUT' ? putStatus : getStatus;
      if (s === 'offline') throw new TypeError(`Failed to fetch (Authorization: Bearer ${TOKEN})`);
      if (s === 201) return resp(201, { content: { sha: 'n' } });
      if (s === 200) return resp(200, { permissions: { push: false } });
      return resp(s);
    }) as typeof fetch;

    const A = device('A', T(1));
    await A.repo.setSecret('pat', TOKEN);
    await A.repo.saveWorkout(wo('w1'));
    const scenarios: [number | 'offline', number | 'offline'][] = [
      [401, 201], [403, 201], [500, 201], ['offline', 201],
      [404, 401], [404, 403], [404, 404], [404, 409], [404, 422], [404, 500], [404, 'offline'],
      [429, 201], [404, 429],
    ];
    for (const [g, p] of scenarios) {
      errors.push(await caught(runSync(A.repo, createGitHubGateway(cfg, TOKEN, fake(g, p)), 'A', A.clock.now, { sleep: instant })));
    }
    for (const s of [401, 403, 404, 500, 200] as const) {
      errors.push(await caught(createGitHubGateway(cfg, TOKEN, fake(s)).test()));
    }
    // Corrupt remote content that happens to contain the token.
    const corrupt = (async (url: RequestInfo | URL) => {
      urls.push(String(url));
      return resp(200, { sha: 's', encoding: 'base64', size: 10, content: encodeBase64Utf8(`{"formatVersion":2,"t":"${TOKEN}"`) });
    }) as typeof fetch;
    errors.push(await caught(runSync(A.repo, createGitHubGateway(cfg, TOKEN, corrupt), 'A', A.clock.now)));

    // Invalid UTF-8 body that contains the token.
    const badUtf8 = (async (url: RequestInfo | URL) => {
      urls.push(String(url));
      const bytes = new Uint8Array([...new TextEncoder().encode(TOKEN), 0xff, 0xfe]);
      let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
      return resp(200, { sha: 's', encoding: 'base64', size: 10, content: btoa(bin) });
    }) as typeof fetch;
    const badErr = await caught(runSync(A.repo, createGitHubGateway(cfg, TOKEN, badUtf8), 'A', A.clock.now));
    expect(badErr).toBeInstanceOf(ResponseError);
    errors.push(badErr);
    expect(errors.some(e => e instanceof RateLimitError)).toBe(true);

    expect(errors).toHaveLength(scenarios.length + 7);
    for (const e of errors) {
      expect(e).toBeInstanceOf(Error);
      const err = e as Error & { cause?: unknown };
      for (const text of [err.message, err.stack ?? '', String(err), JSON.stringify(err), String(err.cause ?? '')]) {
        expect(text).not.toContain(TOKEN);
      }
    }
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(u).not.toContain(TOKEN);
    expect(bodies.length).toBeGreaterThan(0);
    for (const b of bodies) {
      expect(b).not.toContain(TOKEN);
      expect(decodeBase64Utf8(JSON.parse(b).content)).not.toContain(TOKEN);
    }
  });

  it('emptyRemoteFile_isTreatedAsEmptyRemote_andOverwrittenWithSha', async () => {
    for (const content of ['', ' \n\t ']) {
      const gw = new FakeGateway();
      gw.file = { content, sha: 'emptysha' };
      const A = device('A', T(1));
      await A.repo.saveWorkout(wo('w1'));
      const r = await A.sync(gw);
      expect(r.uploadedWorkouts).toBe(1);
      expect(gw.log).toEqual(['get', 'put']);
      expect(ids(gw.data().workouts)).toEqual(['w1']);
      expect(gw.file!.sha).not.toBe('emptysha');
    }
    // Empty remote and empty local: still written (with the sha), no parse error.
    const gw = new FakeGateway();
    gw.file = { content: '', sha: 'e2' };
    await device('B', T(1)).sync(gw);
    expect(gw.log).toEqual(['get', 'put']);
    expect(parseExport(gw.file!.content).ok).toBe(true);
  });

  it('conflictRetries_waitBackoff_injectedSleep', async () => {
    const gw = new FakeGateway();
    const A = device('A', T(1));
    await A.repo.saveWorkout(wo('w1'));
    const delays: number[] = [];
    gw.forcedConflicts = 2;
    await runSync(A.repo, gw, 'A', A.clock.now, { sleep: async (ms) => { delays.push(ms); } });
    expect(delays).toEqual([400, 1200]);
    // Custom delays; exhausted attempts do not wait after the last failure.
    const d2: number[] = [];
    await A.repo.saveWorkout(wo('w2'));
    gw.forcedConflicts = 3;
    const e = await caught(runSync(A.repo, gw, 'A', A.clock.now, { sleep: async (ms) => { d2.push(ms); }, backoffMs: [5, 7] }));
    expect(e).toBeInstanceOf(ConflictError);
    expect(d2).toEqual([5, 7]);
  });

  it('noBackoffForOtherErrors', async () => {
    const A = device('A', T(1));
    await A.repo.saveWorkout(wo('w1'));
    const sleep = vi.fn(async () => {});
    for (const err of [new AuthError(), new NetworkError(), new RateLimitError()]) {
      const gw = new FakeGateway();
      gw.putFile = async () => { throw err; };
      expect(await caught(runSync(A.repo, gw, 'A', A.clock.now, { sleep }))).toBe(err);
    }
    const bad = new FakeGateway();
    bad.file = { content: 'not json', sha: 'x' };
    expect(await caught(runSync(A.repo, bad, 'A', A.clock.now, { sleep }))).toBeInstanceOf(SyncDataError);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('putTimeout_leavesLocalStateConsistent', async () => {
    const gw = new FakeGateway();
    gw.seed({ workouts: [wo('w-remote')] });
    const A = device('A', T(1));
    await A.repo.saveWorkout(wo('w1'));
    const realPut = gw.putFile.bind(gw);
    let fail = true;
    gw.putFile = async (c, sha, m) => { if (fail) { fail = false; throw new SyncTimeoutError(); } return realPut(c, sha, m); };
    const e = await caught(A.sync(gw));
    expect(e).toBeInstanceOf(SyncTimeoutError);
    expect(ids(await A.repo.workoutsNow())).toEqual(['w-remote', 'w1']); // local apply already happened
    expect(await A.repo.getMeta('lastSyncAt')).toBeNull();
    const r = await A.sync(gw);
    expect(r.uploadedWorkouts).toBe(1);
    expect(ids(gw.data().workouts)).toEqual(['w-remote', 'w1']);
    expect(await A.repo.getMeta('lastSyncAt')).not.toBeNull();
  });

  it('networkOffline_reportsNetworkError', async () => {
    const A = device('A', T(1));
    await A.repo.saveWorkout(wo('w1'));
    const before = await state(A);
    const offline = (async () => { throw new TypeError('Failed to fetch'); }) as typeof fetch;
    const gw = createGitHubGateway({ repo: 'a/b', path: 'f.json', branch: 'main' }, 'tok', offline);
    const e = await caught(runSync(A.repo, gw, 'A', A.clock.now));
    expect(e).toBeInstanceOf(NetworkError);
    expect((e as Error).message).toBe('Keine Verbindung zu GitHub (offline?)');
    expect(await state(A)).toEqual(before);
    expect(await A.repo.getMeta('lastSyncAt')).toBeNull();
  });
});

// ---------- applySyncResult ----------

describe('applySyncResult', () => {
  it('applySyncResult_isAtomic', async () => {
    const A = device('A', T(1));
    await A.repo.saveExercise(ex('e1'));
    await A.repo.saveWorkout(wo('w1'));
    await A.repo.saveWorkout(wo('w2'));
    const snap = await A.repo.syncSnapshot();
    const before = await state(A);
    const merged: SyncData = {
      exercises: [ex('e1', { name: 'neu', updatedAt: T(5) }), ex('e2', { updatedAt: T(5) })],
      workouts: [wo('w1', { exerciseOrder: ['x'], updatedAt: T(5) }), wo('w3', { updatedAt: T(5) })],
      settings: tuned({ updatedAt: T(5) }),
      deleted: [{ kind: 'workout', id: 'w2', deletedAt: T(5) }],
    };
    const spy = vi.spyOn(A.db.tombstones, 'bulkPut').mockRejectedValueOnce(new Error('boom'));
    await expect(A.repo.applySyncResult(snap, merged)).rejects.toThrow('boom');
    expect(spy).toHaveBeenCalled();
    expect(await state(A)).toEqual(before);
    // Without the failure the same apply goes through completely.
    await A.repo.applySyncResult(snap, merged);
    const after = await state(A);
    expect(ids(after.workouts)).toEqual(['w1', 'w3']);
    expect(ids(after.exercises)).toEqual(['e1', 'e2']);
    expect(after.settings.minSetsPerDay).toBe(5);
    expect(after.deleted).toEqual(merged.deleted);
  });

  it('applySyncResult_skipsEntriesChangedSinceSnapshot', async () => {
    const A = device('A', T(1));
    await A.repo.saveExercise(ex('e1'));
    for (const id of ['w1', 'w2', 'w4', 'w6']) await A.repo.saveWorkout(wo(id));
    await A.repo.saveWorkout(wo('w7'));
    await A.repo.deleteWorkout('w7'); // tombstone w7@T1, known to the snapshot
    await A.repo.saveSettings(tuned());
    const snap = await A.repo.syncSnapshot();

    // Local changes after the snapshot.
    A.clock.set(T(3));
    await A.repo.saveWorkout(wo('w1', { exerciseOrder: ['lokal'] }));
    await A.repo.deleteWorkout('w2');
    await A.repo.saveExercise(ex('e1', { name: 'lokal' }));
    await A.repo.saveSettings(tuned({ minSetsPerDay: 9 }));
    await A.repo.saveWorkout(wo('w3-new'));
    await A.repo.saveWorkout(wo('w6', { exerciseOrder: ['lokal'] })); // edited locally, tombstoned remotely

    const merged: SyncData = {
      exercises: [ex('e1', { name: 'remote', updatedAt: T(2) })],
      workouts: [
        wo('w1', { exerciseOrder: ['remote'], updatedAt: T(2) }),
        wo('w2', { exerciseOrder: ['remote'], updatedAt: T(2) }),
        wo('w5', { updatedAt: T(2) }),
        wo('w7', { updatedAt: T(0) }), // older than the stored tombstone: must not come back
      ],
      settings: tuned({ minSetsPerDay: 1, updatedAt: T(2) }),
      deleted: [{ kind: 'workout', id: 'w4', deletedAt: T(2) }, { kind: 'workout', id: 'w6', deletedAt: T(2) }],
    };
    await A.repo.applySyncResult(snap, merged);
    const s = await state(A);
    expect(s.workouts.find((w) => w.id === 'w1')).toMatchObject({ exerciseOrder: ['lokal'], updatedAt: T(3) });
    expect(s.workouts.find((w) => w.id === 'w2')).toBeUndefined(); // deleted locally; not resurrected
    expect(s.workouts.find((w) => w.id === 'w3-new')).toBeDefined(); // created since snapshot; never deleted
    expect(s.workouts.find((w) => w.id === 'w4')).toBeUndefined(); // unchanged + remote tombstone
    expect(s.workouts.find((w) => w.id === 'w5')).toMatchObject({ updatedAt: T(2) }); // written as-is
    expect(s.workouts.find((w) => w.id === 'w6')).toMatchObject({ exerciseOrder: ['lokal'], updatedAt: T(3) }); // changed since: kept
    expect(s.workouts.find((w) => w.id === 'w7')).toBeUndefined();
    expect(s.exercises).toEqual([ex('e1', { name: 'lokal', updatedAt: T(3) })]);
    expect(s.settings.minSetsPerDay).toBe(9);
    const tomb = (id: string) => s.deleted.find((t: Tombstone) => t.id === id);
    expect(tomb('w2')).toEqual({ kind: 'workout', id: 'w2', deletedAt: T(3) });
    expect(tomb('w4')).toEqual({ kind: 'workout', id: 'w4', deletedAt: T(2) });
    expect(tomb('w6')).toEqual({ kind: 'workout', id: 'w6', deletedAt: T(2) }); // kept; the next merge decides
    expect(tomb('w7')).toEqual({ kind: 'workout', id: 'w7', deletedAt: T(1) });

    // An unchanged entry with a newer merged copy is updated, without re-stamping.
    const snap2 = await A.repo.syncSnapshot();
    await A.repo.applySyncResult(snap2, { ...snap2, workouts: snap2.workouts.map((w) => (w.id === 'w5' ? { ...w, exerciseOrder: ['neu'], updatedAt: T(8) } : w)) });
    expect(await localWorkout(A, 'w5')).toMatchObject({ exerciseOrder: ['neu'], updatedAt: T(8) });
  });

  it('applySyncResult_neverTouchesRunningWorkout', async () => {
    const A = device('A', T(1));
    await A.repo.saveWorkout(wo('w1'));
    await A.repo.saveWorkout(wo('run', { finishedAt: null }));
    await A.repo.setSecret('pat', 'ghp_x');
    await A.repo.setMeta('lastSyncAt', T(0));
    const before = await localWorkout(A, 'run');
    const snap = await A.repo.syncSnapshot();
    expect(ids(snap.workouts)).toEqual(['w1']);
    // Merged carries a finished copy of the same id and a tombstone for it.
    await A.repo.applySyncResult(snap, {
      ...snap,
      workouts: [...snap.workouts, wo('run', { exerciseOrder: ['remote'], updatedAt: T(9) })],
      deleted: [],
    });
    expect(await localWorkout(A, 'run')).toEqual(before);
    await A.repo.applySyncResult(snap, { ...snap, workouts: [], deleted: [{ kind: 'workout', id: 'run', deletedAt: T(9) }, { kind: 'workout', id: 'w1', deletedAt: T(9) }] });
    expect(await localWorkout(A, 'run')).toEqual(before);
    expect(await localWorkout(A, 'w1')).toBeUndefined();
    // Even a (malformed) snapshot that lists the running workout cannot overwrite or delete it.
    const bad = { ...snap, workouts: [before!] };
    await A.repo.applySyncResult(bad, { ...snap, workouts: [wo('run', { updatedAt: T(20) })], deleted: [] });
    expect(await localWorkout(A, 'run')).toEqual(before);
    await A.repo.applySyncResult(bad, { ...snap, workouts: [], deleted: [] });
    expect(await localWorkout(A, 'run')).toEqual(before);
    expect(await A.repo.getSecret('pat')).toBe('ghp_x');
    expect(await A.repo.getMeta('lastSyncAt')).toBe(T(0));
  });

  it('applySyncResult_keepsExerciseUsedByRunningWorkout', async () => {
    const A = device('A', T(1));
    await A.repo.saveExercise(ex('e1'));
    await A.repo.saveExercise(ex('e2'));
    await A.repo.saveExercise(ex('e3'));
    // running workout: e1 in its sets, e2 only in its order; e3 unused
    await A.repo.saveWorkout(wo('run', { finishedAt: null, exerciseOrder: ['e1', 'e2'] }));
    const stored = await A.repo.exercisesNow();
    const snap = await A.repo.syncSnapshot();
    await A.repo.applySyncResult(snap, {
      ...snap,
      exercises: [ex('e2', { name: 'umbenannt', updatedAt: T(9) })],
      deleted: [
        { kind: 'exercise', id: 'e1', deletedAt: T(9) },
        { kind: 'exercise', id: 'e3', deletedAt: T(9) },
      ],
    });
    const s = await state(A);
    // e1 and e2 are kept as stored (neither deleted nor overwritten), e3 is deleted
    expect(s.exercises).toEqual(stored.filter((e) => e.id !== 'e3'));
    expect(s.deleted).toEqual([{ kind: 'exercise', id: 'e3', deletedAt: T(9) }]); // no tombstone for e1
    expect(s.running).toHaveLength(1);
  });

  it('sync_endToEnd_tombstonedExerciseUsedByRunningWorkout_survives', async () => {
    const gw = new FakeGateway();
    const A = device('A', T(1));
    const B = device('B', T(1));
    await A.repo.saveExercise(ex('e1'));
    await A.sync(gw);
    await B.sync(gw);
    // B starts a workout with e1 (running); A deletes e1 and syncs the tombstone
    B.clock.set(T(2));
    await B.repo.saveWorkout(wo('wb', { finishedAt: null }));
    A.clock.set(T(3));
    await A.db.transaction('rw', A.db.exercises, A.db.tombstones, async () => {
      await A.db.exercises.delete('e1');
      await A.db.tombstones.put({ kind: 'exercise', id: 'e1', deletedAt: T(3) });
    });
    await A.sync(gw);
    B.clock.set(T(4));
    await B.sync(gw);
    expect(ids(await B.repo.exercisesNow())).toEqual(['e1']); // the running workout keeps its exercise
    expect((await state(B)).deleted).toEqual([]);
    // B finishes the workout and syncs: the finished workout keeps e1 alive everywhere
    B.clock.set(T(5));
    const run = (await localWorkout(B, 'wb'))!;
    await B.repo.saveWorkout({ ...run, finishedAt: T(5) });
    await B.sync(gw);
    expect(ids(gw.data().exercises)).toEqual(['e1']);
    expect(gw.data().deleted).toEqual([]);
    expect(ids(await B.repo.exercisesNow())).toEqual(['e1']);
    A.clock.set(T(6));
    await A.sync(gw);
    expect(ids(await A.repo.exercisesNow())).toEqual(['e1']); // back on A, its sets count again
    expect((await state(A)).deleted).toEqual([]);
  });
});

