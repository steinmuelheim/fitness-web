import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import Dexie from 'dexie';
import { defaultSettings, EPOCH, MUSCLE_GROUPS, type Exercise, type LoggedSet, type Settings, type Workout } from '../domain/model';
import { starterExercises } from '../domain/starterExercises';
import { FitnessDb } from './db';
import { FitnessRepository, ImportBaseChangedError, NO_CAS } from './repository';

let counter = 0;
let dbName = '';
let db: FitnessDb;
let repo: FitnessRepository;
const opened: FitnessDb[] = [];
const NOW = new Date('2026-11-18T09:00:00.000Z');
const NOW_ISO = NOW.toISOString();

const open = (name = dbName) => { const d = new FitnessDb(name); opened.push(d); return d; };

beforeEach(() => {
  dbName = `test-${++counter}-${Math.random().toString(36).slice(2)}`;
  db = open();
  repo = new FitnessRepository(db, () => NOW);
});
afterEach(async () => {
  for (const d of opened.splice(0)) d.close();
  await Dexie.delete(dbName);
});

const bench: Exercise = { id: 'e1', name: 'Bankdruecken', group: 'CHEST', kind: 'WEIGHT_REPS', archived: false, updatedAt: EPOCH };
const pull: Exercise = { id: 'e2', name: 'Klimmzug', group: 'BACK', kind: 'REPS_ONLY', archived: false, updatedAt: EPOCH };
const t0 = '2026-11-10T10:00:00.000Z';
const t1 = '2026-11-10T11:00:00.000Z';

const workout = (id: string, o: Partial<Workout> = {}): Workout => ({
  id, date: '2026-11-10', startedAt: t0, finishedAt: t1, exerciseOrder: ['e2', 'e1'],
  sets: [
    { id: `${id}-s1`, exerciseId: 'e2', weightKg: null, reps: 8, done: true },
    { id: `${id}-s2`, exerciseId: 'e1', weightKg: 60.5, reps: 5, done: true },
    { id: `${id}-s3`, exerciseId: 'e1', weightKg: 62.5, reps: 3, done: false },
  ] satisfies LoggedSet[],
  quick: null, updatedAt: NOW_ISO, ...o,
});

const flush = () => new Promise<void>(r => setTimeout(r, 0)); // macrotask turn, not a sleep for time
async function waitFor(cond: () => boolean) {
  for (let i = 0; i < 500 && !cond(); i++) await flush();
  expect(cond()).toBe(true);
}

describe('repository', () => {
  it('savedWorkout_roundTripsWithSetsAndOrder', async () => {
    await repo.saveExercise(bench); await repo.saveExercise(pull);
    const w = workout('w1');
    await repo.saveWorkout(w);
    expect(await repo.workoutsNow()).toEqual([w]);
  });

  it('runningWorkout_returnsOnlyUnfinished', async () => {
    expect(await repo.runningWorkout()).toBeNull();
    await repo.saveWorkout(workout('done'));
    expect(await repo.runningWorkout()).toBeNull();
    await repo.saveWorkout(workout('run', { finishedAt: null }));
    expect((await repo.runningWorkout())?.id).toBe('run');
  });

  it('runningWorkout_newestUnfinishedWins', async () => {
    await repo.saveWorkout(workout('a', { finishedAt: null, sets: [] }));
    await repo.saveWorkout(workout('b', { finishedAt: null, sets: [], startedAt: '2026-11-10T10:01:00.000Z' }));
    expect((await repo.runningWorkout())?.id).toBe('b');
  });

  it('archivedExercise_keptWithHistory', async () => {
    await repo.saveExercise(bench); await repo.saveExercise(pull);
    await repo.saveWorkout(workout('w1'));
    await repo.archiveExercise('e1');
    const ex = (await repo.exercisesNow()).find(e => e.id === 'e1');
    expect(ex?.archived).toBe(true);
    expect(ex?.updatedAt).toBe(NOW_ISO);
    expect((await repo.workoutsNow())[0].sets).toHaveLength(3);
  });

  it('deleteWorkout_removesItsSets', async () => {
    await repo.saveWorkout(workout('w1'));
    await repo.deleteWorkout('w1');
    expect(await repo.workoutsNow()).toEqual([]);
    expect(await db.workouts.count()).toBe(0);
  });

  it('settings_defaultWhenEmpty', async () => {
    expect(await repo.settingsNow()).toEqual(defaultSettings());
    const s: Settings = {
      groups: Object.fromEntries(MUSCLE_GROUPS.map(g => [g, { goalPerWeek: 3, minPauseDays: 2 }])) as Settings['groups'],
      minSetsPerDay: 5, minRestDaysPerWeek: 2, updatedAt: EPOCH,
    };
    await repo.saveSettings(s);
    expect(await repo.settingsNow()).toEqual({ ...s, updatedAt: NOW_ISO });
  });

  it('quickEntry_roundTripsGroupsAndNote', async () => {
    const q = workout('q1', { date: '2026-11-09', exerciseOrder: [], sets: [], quick: { groups: ['CHEST', 'ABS'], note: 'Gym woanders' } });
    const q2 = workout('q2', { exerciseOrder: [], sets: [], quick: { groups: ['LEGS'], note: null } });
    const q3 = workout('q3', { exerciseOrder: [], sets: [], quick: { groups: [], note: 'n' } });
    for (const w of [q, q2, q3]) await repo.saveWorkout(w);
    const all = Object.fromEntries((await repo.workoutsNow()).map(w => [w.id, w]));
    expect(all.q1).toEqual(q); expect(all.q2).toEqual(q2); expect(all.q3).toEqual(q3);
  });

  it('saveWorkout_twice_replacesSets', async () => {
    await repo.saveWorkout(workout('w1'));
    const fewer = workout('w1', { sets: [{ id: 's9', exerciseId: 'e1', weightKg: 70, reps: 4, done: true }], exerciseOrder: ['e1'] });
    await repo.saveWorkout(fewer);
    expect(await repo.workoutsNow()).toEqual([fewer]);
  });

  it('saveWorkout_setsUpdatedAt', async () => {
    await repo.saveWorkout(workout('w1', { updatedAt: EPOCH }));
    expect((await repo.workoutsNow())[0].updatedAt).toBe(NOW_ISO);
  });

  it('saveExercise_andSaveExercises_setUpdatedAt', async () => {
    await repo.saveExercise(bench);
    await repo.saveExercises([pull]);
    expect((await repo.exercisesNow()).map(e => e.updatedAt)).toEqual([NOW_ISO, NOW_ISO]);
  });

  it('replaceAll_wipesAndRewrites', async () => {
    await repo.saveExercise(bench); await repo.saveWorkout(workout('old', { sets: [] }));
    await repo.deleteWorkout('old');
    await repo.saveWorkout(workout('old2', { sets: [] }));
    await repo.setSecret('token', 'abc');
    const w = workout('new');
    const s = { ...defaultSettings(), minSetsPerDay: 7 };
    const tomb = { kind: 'workout' as const, id: 'gone', deletedAt: t1 };
    await repo.replaceAllForTests({ exercises: [bench, pull], workouts: [w], settings: s, tombstones: [tomb] });
    expect(await repo.workoutsNow()).toEqual([w]);
    expect(await repo.exercisesNow()).toHaveLength(2);
    expect(await repo.settingsNow()).toEqual(s); // taken over verbatim
    expect(await db.tombstones.toArray()).toEqual([tomb]);
    expect(await repo.getSecret('token')).toBe('abc');
  });

  it('replaceAll_isNotUsedByProductionCode', () => {
    const root = resolve(__dirname, '..');
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e =>
      e.isDirectory() ? files(join(dir, e.name)) : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []);
    const prod = files(root).filter(f => !f.includes(`${sep}test${sep}`));
    expect(prod.length).toBeGreaterThan(20);
    const users = prod.filter(f => !f.endsWith(`${sep}data${sep}repository.ts`) && /\breplaceAllForTests\b/.test(readFileSync(f, 'utf8')));
    expect(users).toEqual([]);
    // the old production name is gone (String.prototype.replaceAll calls take a string/regex, not an object)
    const old = prod.filter(f => /\.replaceAll\(\s*\{/.test(readFileSync(f, 'utf8')));
    expect(old).toEqual([]);
  });

  it('replaceAll_rollsBackOnFailure', async () => {
    await repo.saveExercise(bench);
    await repo.saveWorkout(workout('keep'));
    const bad = { ...workout('bad'), boom: () => 1 } as unknown as Workout; // not structured-cloneable
    await expect(repo.replaceAllForTests({
      exercises: [pull], workouts: [workout('ok'), bad], settings: defaultSettings(), tombstones: [],
    })).rejects.toBeTruthy();
    expect((await repo.exercisesNow()).map(e => e.id)).toEqual(['e1']);
    expect((await repo.workoutsNow()).map(w => w.id)).toEqual(['keep']);
  });

  it('deleteFinishedWorkout_writesTombstone', async () => {
    await repo.saveWorkout(workout('w1'));
    await repo.deleteWorkout('w1');
    expect(await db.tombstones.toArray()).toEqual([{ kind: 'workout', id: 'w1', deletedAt: NOW_ISO }]);
  });

  it('deleteRunningWorkout_writesNoTombstone', async () => {
    await repo.saveWorkout(workout('w1', { finishedAt: null }));
    await repo.deleteWorkout('w1');
    expect(await repo.workoutsNow()).toEqual([]);
    expect(await db.tombstones.count()).toBe(0);
  });
});

describe('lenient reading', () => {
  it('settings_unknownAndMalformedEntriesAreSkipped', async () => {
    await db.settings.put({
      id: 1, minSetsPerDay: 4, minRestDaysPerWeek: 2, updatedAt: EPOCH,
      groups: { CHEST: { goalPerWeek: 5, minPauseDays: 3 }, NOPE: { goalPerWeek: 1, minPauseDays: 1 }, BACK: { goalPerWeek: 'x' } },
    } as never);
    const s = await repo.settingsNow();
    expect(s.groups.CHEST).toEqual({ goalPerWeek: 5, minPauseDays: 3 });
    expect(s.groups.BACK).toEqual(defaultSettings().groups.BACK);
    expect(s.minSetsPerDay).toBe(4);
    expect(Object.keys(s.groups).sort()).toEqual([...MUSCLE_GROUPS].sort());
  });

  it('quickEntry_unknownGroupDropped', async () => {
    await db.workouts.put({ ...workout('q1'), quick: { groups: ['CHEST', 'GONE', 'ABS'], note: null } } as never);
    expect((await repo.workoutsNow())[0].quick?.groups).toEqual(['CHEST', 'ABS']);
  });

  it('exercise_unknownGroupAndKindFallBack', async () => {
    await db.exercises.put({ ...bench, id: 'x', group: 'GONE', kind: 'WEIRD' } as never);
    const e = (await repo.exercisesNow())[0];
    expect(e.group).toBe('CHEST');
    expect(e.kind).toBe('WEIGHT_REPS');
  });
});

describe('seedIfEmpty', () => {
  it('seedIfEmpty_seedsOnlyWhenEmpty_andKeepsEpoch', async () => {
    await repo.seedIfEmpty();
    expect(await repo.exerciseCount()).toBe(starterExercises.length);
    expect((await repo.exercisesNow()).every(e => e.updatedAt === EPOCH)).toBe(true);
  });

  it('seedIfEmpty_notWhenNotEmpty', async () => {
    await repo.saveExercise(bench);
    await repo.seedIfEmpty();
    expect(await repo.exerciseCount()).toBe(1);
  });

  it('seedIfEmpty_idempotent', async () => {
    await repo.seedIfEmpty(); await repo.seedIfEmpty();
    expect(await repo.exerciseCount()).toBe(starterExercises.length);
  });

  it('seedIfEmpty_countsArchived', async () => {
    await repo.saveExercise({ ...bench, archived: true });
    await repo.seedIfEmpty();
    expect(await repo.exerciseCount()).toBe(1);
  });

  it('seedIfEmpty_doesNotMutateStarterExercises', async () => {
    const before = JSON.stringify(starterExercises);
    await repo.seedIfEmpty();
    await repo.archiveExercise(starterExercises[0].id);
    await repo.saveExercises([{ ...starterExercises[1], name: 'x' }]);
    expect(JSON.stringify(starterExercises)).toBe(before);
    expect(starterExercises.every(e => e.updatedAt === EPOCH && !e.archived)).toBe(true);
  });

  it('seedIfEmpty_concurrentAcrossInstances_seedsOnce', async () => {
    const repo2 = new FitnessRepository(open(), () => NOW);
    await Promise.all([repo.seedIfEmpty(), repo2.seedIfEmpty(), repo.seedIfEmpty()]);
    expect(await repo.exerciseCount()).toBe(starterExercises.length);
  });

  it('seedIfEmpty_isAtomic', async () => {
    const spy = vi.spyOn(db.exercises, 'bulkPut').mockImplementation((async (items: Exercise[]) => {
      await db.exercises.put(items[0]); // partial write, then fail
      throw new Error('boom');
    }) as never);
    await expect(repo.seedIfEmpty()).rejects.toThrow('boom');
    spy.mockRestore();
    expect(await repo.exerciseCount()).toBe(0);
  });
});

describe('runningOrCreate', () => {
  it('runningOrCreate_20concurrentCalls_createsExactlyOne', async () => {
    let n = 0;
    const results = await Promise.all(Array.from({ length: 20 }, () =>
      repo.runningOrCreate(() => workout(`new-${n++}`, { finishedAt: null, sets: [] }))));
    expect(await db.workouts.count()).toBe(1);
    expect(new Set(results.map(r => r.id)).size).toBe(1);
  });

  it('runningOrCreate_acrossTwoRepositoryInstances_oneWorkout', async () => {
    const repo2 = new FitnessRepository(open(), () => NOW);
    let n = 0;
    const mk = (p: string) => () => workout(`${p}-${n++}`, { finishedAt: null, sets: [] });
    const calls: Promise<Workout>[] = [];
    for (let i = 0; i < 10; i++) { calls.push(repo.runningOrCreate(mk('a'))); calls.push(repo2.runningOrCreate(mk('b'))); }
    const results = await Promise.all(calls);
    expect(await db.workouts.count()).toBe(1);
    expect(new Set(results.map(r => r.id)).size).toBe(1);
  });

  it('runningOrCreate_returnsExistingRunning', async () => {
    await repo.saveWorkout(workout('r', { finishedAt: null }));
    const w = await repo.runningOrCreate(() => workout('other', { finishedAt: null }));
    expect(w.id).toBe('r');
    expect(await db.workouts.count()).toBe(1);
  });
});

describe('observe', () => {
  it('observeWorkouts_emitsOnChange_andUnsubscribes', async () => {
    const seen: number[] = [];
    const unsub = repo.observeWorkouts(ws => seen.push(ws.length));
    await waitFor(() => seen.length >= 1);
    expect(seen.at(-1)).toBe(0);
    await repo.saveWorkout(workout('w1'));
    await waitFor(() => seen.at(-1) === 1);
    unsub();
    const count = seen.length;
    await repo.saveWorkout(workout('w2'));
    for (let i = 0; i < 20; i++) await flush();
    expect(seen.length).toBe(count);
  });

  it('observeExercises_observeSettings_observeTombstones_emit', async () => {
    const ex: Exercise[][] = []; const st: Settings[] = []; const tb: number[] = [];
    const u = [
      repo.observeExercises(e => ex.push(e)), repo.observeSettings(s => st.push(s)), repo.observeTombstones(t => tb.push(t.length)),
    ];
    await waitFor(() => ex.length > 0 && st.length > 0 && tb.length > 0);
    await repo.saveExercise(bench);
    await repo.saveSettings(defaultSettings());
    await repo.saveWorkout(workout('w'));
    await repo.deleteWorkout('w');
    await waitFor(() => ex.at(-1)?.length === 1 && st.at(-1)?.updatedAt === NOW_ISO && tb.at(-1) === 1);
    u.forEach(f => f());
  });
});

describe('observe errors', () => {
  it('observe_reportsErrorsViaOnError', async () => {
    vi.spyOn(db.exercises, 'toArray').mockRejectedValue(new Error('read failed'));
    vi.spyOn(db.workouts, 'toArray').mockRejectedValue(new Error('read failed'));
    vi.spyOn(db.settings, 'get').mockRejectedValue(new Error('read failed'));
    vi.spyOn(db.tombstones, 'toArray').mockRejectedValue(new Error('read failed'));
    const errs: unknown[] = [];
    const u = [
      repo.observeExercises(() => {}, e => errs.push(e)), repo.observeWorkouts(() => {}, e => errs.push(e)),
      repo.observeSettings(() => {}, e => errs.push(e)), repo.observeTombstones(() => {}, e => errs.push(e)),
    ];
    await waitFor(() => errs.length === 4);
    expect((errs[0] as Error).message).toBe('read failed');
    u.forEach(f => f());
    vi.restoreAllMocks();
  });

  it('observe_withoutOnError_stillSilent', async () => {
    vi.spyOn(db.exercises, 'toArray').mockRejectedValue(new Error('x'));
    const u = repo.observeExercises(() => {});
    for (let i = 0; i < 10; i++) await flush();
    u();
    vi.restoreAllMocks();
  });
});

describe('secrets', () => {
  it('secrets_roundTrip_andNotInWorkoutsOrReplaceAll', async () => {
    expect(await repo.getSecret('pat')).toBeNull();
    await repo.setSecret('pat', 'ghp_x');
    expect(await repo.getSecret('pat')).toBe('ghp_x');
    expect(await repo.workoutsNow()).toEqual([]);
    await repo.replaceAllForTests({ exercises: [], workouts: [], settings: defaultSettings(), tombstones: [] });
    expect(await repo.getSecret('pat')).toBe('ghp_x');
    await db.meta.put({ key: 'm', value: 'v' });
    await repo.replaceAllForTests({ exercises: [], workouts: [], settings: defaultSettings(), tombstones: [] });
    expect((await db.meta.get('m'))?.value).toBe('v');
    await repo.setSecret('pat', null);
    expect(await repo.getSecret('pat')).toBeNull();
  });
});

describe('sync support', () => {
  it('meta_roundTrip_andIndependentOfSecrets', async () => {
    expect(await repo.getMeta('lastSyncAt')).toBeNull();
    await repo.setMeta('lastSyncAt', NOW_ISO);
    expect(await repo.getMeta('lastSyncAt')).toBe(NOW_ISO);
    expect(await repo.getSecret('lastSyncAt')).toBeNull();
    await repo.replaceAllForTests({ exercises: [], workouts: [], settings: defaultSettings(), tombstones: [] });
    expect(await repo.getMeta('lastSyncAt')).toBe(NOW_ISO);
    await repo.setMeta('lastSyncAt', null);
    expect(await repo.getMeta('lastSyncAt')).toBeNull();
  });

  it('syncSnapshot_finishedWorkoutsExercisesSettingsTombstones_noRunning', async () => {
    await repo.saveExercise(bench);
    await repo.saveWorkout(workout('done'));
    await repo.saveWorkout(workout('gone'));
    await repo.deleteWorkout('gone');
    await repo.saveWorkout(workout('run', { finishedAt: null }));
    await repo.setSecret('pat', 'ghp_x');
    const s = await repo.syncSnapshot();
    expect(s.workouts.map(w => w.id)).toEqual(['done']);
    expect(s.exercises).toEqual([{ ...bench, updatedAt: NOW_ISO }]);
    expect(s.settings).toEqual(defaultSettings());
    expect(s.deleted).toEqual([{ kind: 'workout', id: 'gone', deletedAt: NOW_ISO }]);
    expect(JSON.stringify(s)).not.toContain('ghp_x');
    // A copy: mutating it does not touch the store.
    s.workouts[0].sets = [];
    expect((await repo.workoutsNow()).find(w => w.id === 'done')?.sets).toHaveLength(3);
  });
});

describe('writeOwnWorkout', () => {
  const stampOf = async (id: string) => (await repo.workoutsNow()).find(w => w.id === id)!.updatedAt;
  const W = { status: 'written' } as const;

  it('writeOwnWorkout_running_writesOnlyWhileStoredIsRunning', async () => {
    const later = new Date('2026-11-18T10:00:00.000Z');
    const r2 = new FitnessRepository(db, () => later);
    await repo.saveWorkout(workout('run', { finishedAt: null }));
    const next = workout('run', { finishedAt: null, sets: [] });
    expect(await r2.writeOwnWorkout('run', 'running', next, NO_CAS)).toEqual({ ...W, updatedAt: later.toISOString() });
    const stored = (await repo.workoutsNow())[0];
    expect(stored.sets).toEqual([]);
    expect(stored.updatedAt).toBe(later.toISOString());
    // finishing via the guarded write works once; afterwards the stored copy is finished
    expect(await repo.writeOwnWorkout('run', 'running', workout('run'), NO_CAS)).toMatchObject(W);
    expect(await repo.writeOwnWorkout('run', 'running', workout('run', { finishedAt: null }), NO_CAS)).toEqual({ status: 'mismatch', reason: 'state' });
    expect((await repo.workoutsNow())[0].finishedAt).toBe(t1);
    expect(await repo.writeOwnWorkout('gone', 'running', workout('gone', { finishedAt: null }), NO_CAS)).toEqual({ status: 'missing' });
    expect(await repo.workoutsNow()).toHaveLength(1);
  });

  it('writeOwnWorkout_finished_neverWritesRunningOrMissing', async () => {
    await repo.saveWorkout(workout('run', { finishedAt: null }));
    expect(await repo.writeOwnWorkout('run', 'finished', workout('run'), NO_CAS)).toEqual({ status: 'mismatch', reason: 'state' });
    expect(await repo.writeOwnWorkout('none', 'finished', workout('none'), NO_CAS)).toEqual({ status: 'missing' });
    expect((await repo.workoutsNow()).map(w => [w.id, w.finishedAt])).toEqual([['run', null]]);
  });

  it('writeOwnWorkout_delete_tombstoneOnlyForFinished', async () => {
    await repo.saveWorkout(workout('run', { finishedAt: null }));
    await repo.saveWorkout(workout('done', { startedAt: t1 }));
    expect(await repo.writeOwnWorkout('done', 'running', null, NO_CAS)).toEqual({ status: 'mismatch', reason: 'state' });
    expect(await repo.writeOwnWorkout('run', 'running', null, NO_CAS)).toEqual({ ...W, updatedAt: null });
    expect(await repo.writeOwnWorkout('run', 'running', null, NO_CAS)).toEqual({ status: 'missing' });
    expect(await db.tombstones.toArray()).toEqual([]);
    expect(await repo.writeOwnWorkout('done', 'finished', null, NO_CAS)).toEqual({ ...W, updatedAt: null });
    expect(await db.tombstones.toArray()).toEqual([{ kind: 'workout', id: 'done', deletedAt: NOW_ISO }]);
    expect(await repo.workoutsNow()).toEqual([]);
  });

  it('writeOwnWorkout_rejectsForeignId', async () => {
    await repo.saveWorkout(workout('a', { finishedAt: null }));
    await expect(repo.writeOwnWorkout('a', 'running', workout('b', { finishedAt: null }), NO_CAS)).rejects.toThrow();
    expect((await repo.workoutsNow()).map(w => w.id)).toEqual(['a']);
  });

  it('writeOwnWorkout_returnsStamp_andMismatch', async () => {
    await repo.saveWorkout(workout('w')); // stamped NOW
    const s0 = await stampOf('w');
    // constant clock: every write still gets a NEW stamp, strictly later than the one it replaced
    const r1 = await repo.writeOwnWorkout('w', 'finished', workout('w', { sets: [] }), s0);
    expect(r1).toEqual({ ...W, updatedAt: '2026-11-18T09:00:00.001Z' });
    expect(await stampOf('w')).toBe('2026-11-18T09:00:00.001Z');
    const r2 = await repo.writeOwnWorkout('w', 'finished', workout('w', { exerciseOrder: ['e1'], sets: [] }), (r1 as { updatedAt: string }).updatedAt);
    expect(r2).toEqual({ ...W, updatedAt: '2026-11-18T09:00:00.002Z' });
    // a writer holding the older stamp is refused, nothing changes
    const before = (await repo.workoutsNow())[0];
    expect(await repo.writeOwnWorkout('w', 'finished', workout('w'), s0)).toEqual({ status: 'mismatch', reason: 'stamp' });
    expect(await repo.writeOwnWorkout('w', 'finished', null, s0)).toEqual({ status: 'mismatch', reason: 'stamp' });
    expect((await repo.workoutsNow())[0]).toEqual(before);
    expect(await db.tombstones.toArray()).toEqual([]);
    // the clock ahead of the stored stamp: the stamp is simply "now"
    const later = new FitnessRepository(db, () => new Date('2026-11-19T00:00:00.000Z'));
    expect(await later.writeOwnWorkout('w', 'finished', workout('w'), before.updatedAt)).toEqual({ ...W, updatedAt: '2026-11-19T00:00:00.000Z' });
    // a stored stamp from a clock that is ahead: deleting still leaves a tombstone that covers it
    expect(await repo.writeOwnWorkout('w', 'finished', null, '2026-11-19T00:00:00.000Z')).toEqual({ ...W, updatedAt: null });
    expect(await db.tombstones.toArray()).toEqual([{ kind: 'workout', id: 'w', deletedAt: '2026-11-19T00:00:00.000Z' }]);
  });
});

describe('runningOrCreate refresh', () => {
  it('runningOrCreate_refresh_replacesExistingInSameTransaction_withNewStamp', async () => {
    await repo.saveWorkout(workout('run', { finishedAt: null, sets: [], exerciseOrder: [] }));
    const create = vi.fn(() => workout('new', { finishedAt: null }));
    const r = await repo.runningOrCreate(create, w => ({ ...w, date: '2026-11-18' }));
    expect(create).not.toHaveBeenCalled();
    expect(r).toMatchObject({ id: 'run', date: '2026-11-18', updatedAt: '2026-11-18T09:00:00.001Z' });
    expect((await repo.workoutsNow())[0]).toEqual(r);
    // null keeps the stored copy untouched
    expect(await repo.runningOrCreate(create, () => null)).toEqual(r);
    await expect(repo.runningOrCreate(create, w => ({ ...w, finishedAt: t1 }))).rejects.toThrow();
    expect((await repo.workoutsNow())[0]).toEqual(r);
  });
});

describe('applyImportResult / importSnapshot', () => {
  const T_IMPORT = '2026-12-01T00:00:00.000Z';
  const settingsOut = { ...defaultSettings(), minSetsPerDay: 6, updatedAt: T_IMPORT };
  const result = (p: Partial<import('./exportFile').ExportFile> = {}): import('./exportFile').ExportFile => ({
    formatVersion: 2, exercises: [pull], workouts: [workout('new')], settings: settingsOut,
    deleted: [{ kind: 'workout', id: 'gone', deletedAt: T_IMPORT }], ...p,
  });

  it('applyImportResult_replacesFinishedData_keepsRunningWorkout', async () => {
    await repo.saveExercise(bench);
    await repo.saveWorkout(workout('old'));
    await repo.saveWorkout(workout('run', { finishedAt: null, sets: [], exerciseOrder: [] }));
    await repo.deleteWorkout('old'); // a tombstone that the result does not carry
    await repo.saveWorkout(workout('old2'));
    const running = (await repo.runningWorkout())!;
    await repo.applyImportResult(result());
    expect((await repo.exercisesNow()).map(e => e.id)).toEqual(['e2']);
    expect((await repo.workoutsNow()).map(w => w.id).sort()).toEqual(['new', 'run']);
    expect(await repo.runningWorkout()).toEqual(running); // not deleted, not overwritten
    expect(await db.tombstones.toArray()).toEqual([{ kind: 'workout', id: 'gone', deletedAt: T_IMPORT }]);
    expect(await repo.settingsNow()).toEqual(settingsOut);
  });

  it('applyImportResult_skipsEntryCollidingWithRunningWorkout', async () => {
    await repo.saveWorkout(workout('run', { finishedAt: null, sets: [] }));
    const running = (await repo.runningWorkout())!;
    await repo.applyImportResult(result({ workouts: [workout('run', { sets: [] }), workout('other')] }));
    expect((await repo.workoutsNow()).map(w => w.id).sort()).toEqual(['other', 'run']);
    expect(await repo.runningWorkout()).toEqual(running);
    // an unfinished entry in the result is never stored either
    await repo.applyImportResult(result({ workouts: [workout('late', { finishedAt: null })] }));
    expect((await repo.workoutsNow()).map(w => w.id)).toEqual(['run']);
  });

  it('applyImportResult_isAtomic_rollsBackOnFailure', async () => {
    await repo.saveExercise(bench);
    await repo.saveWorkout(workout('keep'));
    await repo.deleteWorkout('keep');
    await repo.saveWorkout(workout('keep2'));
    await repo.saveSettings({ ...defaultSettings(), minSetsPerDay: 9 });
    const before = {
      ex: await db.exercises.toArray(), wo: await db.workouts.toArray(),
      st: await db.settings.toArray(), tb: await db.tombstones.toArray(),
    };
    const bad = { ...workout('bad'), boom: () => 1 } as unknown as Workout; // not structured-cloneable
    await expect(repo.applyImportResult(result({ workouts: [workout('ok'), bad] }))).rejects.toBeTruthy();
    expect(await db.exercises.toArray()).toEqual(before.ex);
    expect(await db.workouts.toArray()).toEqual(before.wo);
    expect(await db.settings.toArray()).toEqual(before.st);
    expect(await db.tombstones.toArray()).toEqual(before.tb);
  });

  it('applyImportResult_doesNotTouchSecretsAndMeta', async () => {
    await repo.setSecret('token', 'abc');
    await repo.setMeta('lastSync', 'x');
    await repo.applyImportResult(result());
    expect(await repo.getSecret('token')).toBe('abc');
    expect(await repo.getMeta('lastSync')).toBe('x');
  });

  it('applyImportResult_storesUpdatedAtVerbatim', async () => {
    const ex = { ...pull, updatedAt: '2026-01-02T03:04:05.678Z' };
    const wo = workout('v', { updatedAt: '2026-01-03T00:00:00.000Z' });
    const st = { ...settingsOut, updatedAt: '2026-01-04T00:00:00.000Z' };
    await repo.applyImportResult(result({ exercises: [ex], workouts: [wo], settings: st }));
    expect(await repo.exercisesNow()).toEqual([ex]);
    expect(await repo.workoutsNow()).toEqual([wo]);
    expect((await repo.settingsNow()).updatedAt).toBe('2026-01-04T00:00:00.000Z');
  });

  it('applyImportResult_rejectsWhenStoredDataChangedSinceBase', async () => {
    await repo.saveExercise(bench);
    const base = await repo.importSnapshot();
    await repo.saveExercise(pull); // changed behind the base's back
    await expect(repo.applyImportResult(result(), base)).rejects.toBeInstanceOf(ImportBaseChangedError);
    expect((await repo.exercisesNow()).map(e => e.id).sort()).toEqual(['e1', 'e2']); // nothing written
    await repo.applyImportResult(result(), await repo.importSnapshot()); // unchanged base passes
    expect((await repo.exercisesNow()).map(e => e.id)).toEqual(['e2']);
  });

  it('importSnapshot_excludesRunningWorkout', async () => {
    await repo.saveExercise({ ...bench, archived: true });
    await repo.saveWorkout(workout('fin'));
    await repo.saveWorkout(workout('run', { finishedAt: null }));
    await repo.saveWorkout(workout('del'));
    await repo.deleteWorkout('del');
    await repo.setSecret('token', 'abc');
    const snap = await repo.importSnapshot();
    expect(snap.formatVersion).toBe(2);
    expect(snap.workouts.map(w => w.id)).toEqual(['fin']);
    expect(snap.exercises.map(e => [e.id, e.archived])).toEqual([['e1', true]]);
    expect(snap.deleted).toEqual([{ kind: 'workout', id: 'del', deletedAt: NOW_ISO }]);
    expect(snap.settings).toEqual(await repo.settingsNow());
    expect(JSON.stringify(snap)).not.toContain('abc');
  });

  it('applyImportResult_readdsExercisesOfRunningWorkoutCreatedAfterSnapshot', async () => {
    await repo.saveExercise(bench);
    const base = await repo.importSnapshot();
    // result computed from `base` has no e1 and tombstones it; meanwhile a running workout using e1 is started
    const res = result({ deleted: [{ kind: 'exercise', id: 'e1', deletedAt: T_IMPORT }, { kind: 'workout', id: 'gone', deletedAt: T_IMPORT }] });
    const other = new FitnessRepository(open(), () => NOW); // second handle on the same database
    await other.saveWorkout(workout('run', { finishedAt: null, exerciseOrder: ['e1'], sets: [] }));
    await repo.applyImportResult(res, base);
    const stored = await db.exercises.toArray();
    expect(stored.map(e => e.id).sort()).toEqual(['e1', 'e2']);
    expect(stored.find(e => e.id === 'e1')).toEqual(base.exercises[0]); // verbatim
    expect(await db.tombstones.toArray()).toEqual([{ kind: 'workout', id: 'gone', deletedAt: T_IMPORT }]);
    expect((await repo.runningWorkout())!.id).toBe('run');
  });
});
