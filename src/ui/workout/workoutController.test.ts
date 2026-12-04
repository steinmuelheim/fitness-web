import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Dexie from 'dexie';
import { doneSetsOn } from '../../domain/counting';
import { defaultSettings, EPOCH, type Exercise, type LoggedSet, type Workout } from '../../domain/model';
import { bestsByWeight } from '../../domain/records';
import { FitnessDb } from '../../data/db';
import { FitnessRepository } from '../../data/repository';
import { computeHomeState } from '../home/homeState';
import { WorkoutController } from './workoutController';

const TODAY = '2026-11-12';
const NOW = new Date('2026-11-12T10:00:00.000Z');
const NOW_ISO = NOW.toISOString();

const bench: Exercise = { id: 'bench', name: 'Bankdrücken', group: 'CHEST', kind: 'WEIGHT_REPS', archived: false, updatedAt: EPOCH };
const dips: Exercise = { id: 'dips', name: 'Dips', group: 'TRICEPS', kind: 'REPS_ONLY', archived: false, updatedAt: EPOCH };
const old: Exercise = { id: 'old', name: 'Alt', group: 'BACK', kind: 'WEIGHT_REPS', archived: true, updatedAt: EPOCH };

const set = (id: string, ex: string, w: number | null, reps: number, done = true): LoggedSet =>
  ({ id, exerciseId: ex, weightKg: w, reps, done });
const finished = (id: string, date: string, sets: LoggedSet[], o: Partial<Workout> = {}): Workout => ({
  id, date, startedAt: `${date}T10:00:00.000Z`, finishedAt: `${date}T11:00:00.000Z`,
  exerciseOrder: [...new Set(sets.map(s => s.exerciseId))], sets, quick: null, updatedAt: EPOCH, ...o,
});

let counter = 0;
let ids = 0;
let dbName = '';
let db: FitnessDb;
let repo: FitnessRepository;
let repoNow: Date;
const opened: FitnessDb[] = [];
const ctrls: WorkoutController[] = [];

const open = () => { const d = new FitnessDb(dbName); opened.push(d); return d; };

beforeEach(() => {
  dbName = `wc-${++counter}-${Math.random().toString(36).slice(2)}`;
  db = open();
  repoNow = NOW;
  repo = new FitnessRepository(db, () => repoNow);
});
afterEach(async () => {
  for (const c of ctrls.splice(0)) { c.dispose(); await c.idle(); }
  for (const d of opened.splice(0)) d.close();
  await Dexie.delete(dbName);
});

interface MakeOpts { workoutId?: string; today?: () => string; now?: () => Date; repo?: FitnessRepository }
const make = (o: MakeOpts = {}) => {
  const c = new WorkoutController(o.repo ?? repo, {
    workoutId: o.workoutId, now: o.now ?? (() => NOW), today: o.today ?? (() => TODAY), newId: () => `id${ids++}`,
  });
  ctrls.push(c);
  return c;
};
const ready = async (o: MakeOpts = {}) => { const c = make(o); await c.init(); return c; };
const squat: Exercise = { ...bench, id: 'squat', name: 'Kniebeuge' };
const withExercises = async () => { await repo.saveExercise(bench); await repo.saveExercise(dips); await repo.saveExercise(old); };
const running = async () => repo.runningWorkout();
const stored = async (id: string) => (await repo.workoutsNow()).find(w => w.id === id);
const w = (c: WorkoutController) => c.getState().workout!;
const setsOf = (c: WorkoutController, ex: string) => w(c).sets.filter(s => s.exerciseId === ex);
const hints = (c: WorkoutController) => {
  const record: string[] = [];
  const rejected: string[] = [];
  c.events.onRecordHint(m => record.push(m));
  c.events.onTickRejected(m => rejected.push(m));
  return { record, rejected };
};
/** Adds a done set with the given values to the exercise (exercise must be in the workout). */
const logDone = (c: WorkoutController, ex: string, weightKg: number | null, reps: number): string => {
  c.addSet(ex);
  const s = setsOf(c, ex).at(-1)!;
  c.updateSet(s.id, { weightKg, reps });
  c.toggleDone(s.id);
  return s.id;
};

describe('live mode', () => {
  it('init_createsAndPersistsRunningWorkout', async () => {
    await withExercises();
    const c = await ready();
    const s = c.getState();
    expect(s.status).toBe('ready');
    expect(s.mode).toBe('live');
    expect(s.historyLoaded).toBe(true);
    expect(s.elapsedStartedAt).toBe(NOW_ISO);
    expect(s.exercises.get('bench')).toEqual({ ...bench, updatedAt: NOW_ISO });
    expect(s.workout).toMatchObject({ date: TODAY, startedAt: NOW_ISO, finishedAt: null, exerciseOrder: [], sets: [], quick: null });
    const r = await running();
    expect(r?.id).toBe(s.workout!.id);
    expect(r?.updatedAt).toBe(NOW_ISO);
  });

  it('init_resumesRunningInsteadOfCreatingSecond', async () => {
    await withExercises();
    const first = w(await ready());
    const second = w(await ready());
    expect(second.id).toBe(first.id);
    expect(await repo.workoutsNow()).toHaveLength(1);
  });

  it('twoControllersTwoDbHandles_oneRunningWorkout', async () => {
    await withExercises();
    const repo2 = new FitnessRepository(open(), () => NOW);
    const a = make();
    const b = make({ repo: repo2 });
    await Promise.all([a.init(), b.init()]);
    expect(w(a).id).toBe(w(b).id);
    expect((await repo.workoutsNow()).filter(x => x.finishedAt === null)).toHaveLength(1);
  });

  it('everyChange_isPersisted', async () => {
    await withExercises();
    const c = await ready();
    const restored = async () => { await c.idle(); const n = await ready(); const x = w(n); n.dispose(); return x; };

    c.addExercise('bench');
    expect((await restored()).exerciseOrder).toEqual(['bench']);
    const s1 = setsOf(c, 'bench')[0];
    c.updateSet(s1.id, { weightKg: 82.5, reps: 6 });
    expect((await restored()).sets).toEqual([set(s1.id, 'bench', 82.5, 6, false)]);
    c.toggleDone(s1.id);
    expect((await restored()).sets).toEqual([set(s1.id, 'bench', 82.5, 6)]);
    c.addSet('bench');
    expect((await restored()).sets).toHaveLength(2);
    const s2 = setsOf(c, 'bench')[1];
    c.deleteSet(s2.id);
    expect((await restored()).sets.map(s => s.id)).toEqual([s1.id]);
    expect(c.undoDeleteSet()).toBe(true);
    expect((await restored()).sets.map(s => s.id)).toEqual([s1.id, s2.id]);
    c.addExercise('dips');
    expect((await restored()).exerciseOrder).toEqual(['bench', 'dips']);
    expect(c.removeExercise('dips')).toBe('removed');
    const r = await restored();
    expect(r.exerciseOrder).toEqual(['bench']);
    expect(r).toEqual({ ...w(c), updatedAt: r.updatedAt });
  });

  it('rapidUpdates_lastValueWins_inOrder', async () => {
    await withExercises();
    const writes: number[] = [];
    const spy = vi.spyOn(repo, 'writeOwnWorkout');
    const c = await ready();
    c.addExercise('bench');
    const id = setsOf(c, 'bench')[0].id;
    for (let i = 1; i <= 50; i++) c.updateSet(id, { weightKg: i, reps: i });
    await c.idle();
    for (const call of spy.mock.calls) { const n = call[2]; if (n) writes.push(n.sets[0]?.reps ?? 0); }
    expect(writes.at(-1)).toBe(50);
    expect([...writes].sort((a, b) => a - b)).toEqual(writes); // never an older state after a newer one
    expect(writes.length).toBeLessThan(50); // coalesced
    expect((await running())!.sets[0]).toEqual(set(id, 'bench', 50, 50, false));
    // and once more with a slow store: every write still lands in order
    c.updateSet(id, { weightKg: 60, reps: 7 });
    c.updateSet(id, { reps: 8 });
    await c.idle();
    expect((await running())!.sets[0]).toEqual(set(id, 'bench', 60, 8, false));
  });

  it('addExercise_addsPrefilledFirstSet_onlyOnce', async () => {
    await withExercises();
    await repo.saveWorkout(finished('old', '2026-11-05', [set('o1', 'bench', 80, 5), set('o2', 'dips', null, 12)]));
    const c = await ready();
    c.addExercise('bench'); c.addExercise('dips');
    const sets = w(c).sets;
    expect(sets.map(s => [s.exerciseId, s.weightKg, s.reps, s.done])).toEqual([['bench', 80, 5, false], ['dips', null, 12, false]]);
    c.addExercise('bench');
    expect(w(c).sets).toHaveLength(2);
    expect(w(c).exerciseOrder).toEqual(['bench', 'dips']);
  });

  it('addExercise_withoutHistory_addsEmptySet', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench');
    expect(w(c).sets).toEqual([{ id: expect.any(String), exerciseId: 'bench', weightKg: null, reps: 0, done: false }]);
  });

  it('addExercise_ignoresUnknownAndArchived', async () => {
    await withExercises();
    const c = await ready();
    const before = c.getState();
    c.addExercise('ghost'); c.addExercise('old');
    expect(c.getState()).toBe(before);
    await c.idle();
    expect((await running())!.exerciseOrder).toEqual([]);
  });

  it('addSet_prefillsFromLastTimeThenSession', async () => {
    await withExercises(); await repo.saveExercise(squat);
    await repo.saveWorkout(finished('old', '2026-11-05', [set('o1', 'bench', 80, 5), set('o2', 'bench', 82.5, 4)]));
    const c = await ready();
    c.addExercise('bench'); c.addSet('bench'); c.addSet('bench');
    let sets = setsOf(c, 'bench');
    // same index of last time, beyond it the last set of last time
    expect(sets.map(s => [s.weightKg, s.reps])).toEqual([[80, 5], [82.5, 4], [82.5, 4]]);
    c.updateSet(sets[2].id, { weightKg: 90, reps: 3 });
    c.addSet('bench'); // last time wins over the previous set of this session
    sets = setsOf(c, 'bench');
    expect([sets[3].weightKg, sets[3].reps]).toEqual([82.5, 4]);
    // without last time: previous session set, else empty
    c.addExercise('dips');
    expect(setsOf(c, 'dips')[0]).toMatchObject({ weightKg: null, reps: 0 });
    c.removeExercise('bench');
    c.addExercise('bench');
    expect(setsOf(c, 'bench').map(s => [s.weightKg, s.reps])).toEqual([[80, 5]]);
    c.deleteSet(setsOf(c, 'bench')[0].id);
    c.addSet('bench');
    expect(setsOf(c, 'bench').map(s => [s.weightKg, s.reps])).toEqual([[80, 5]]);
    // no last time at all: previous set of this session
    c.addExercise('squat');
    const sq = setsOf(c, 'squat')[0];
    c.updateSet(sq.id, { weightKg: 100, reps: 3 });
    c.addSet('squat');
    expect(setsOf(c, 'squat')[1]).toMatchObject({ weightKg: 100, reps: 3 });
  });

  it('addSet_prefillUsesSameIndexOfLastTime_thenLastSet', async () => {
    await withExercises();
    await repo.saveWorkout(finished('old', '2026-11-05', [set('o1', 'bench', 80, 5), set('o2', 'bench', 82.5, 4), set('o3', 'dips', null, 20), set('o4', 'dips', null, 15)]));
    const c = await ready();
    c.addExercise('dips');
    const first = setsOf(c, 'dips')[0];
    expect([first.weightKg, first.reps]).toEqual([null, 20]);
    c.addSet('dips'); // last time index 1
    expect(setsOf(c, 'dips')[1]).toMatchObject({ weightKg: null, reps: 15 });
  });

  it('records_heaviestDoneSetOfFinishedWorkouts_tieMostReps', async () => {
    await withExercises(); await repo.saveExercise(squat);
    await repo.saveWorkout(finished('w1', '2026-11-01', [set('a', 'bench', 70, 8), set('a2', 'bench', 80, 4)]));
    await repo.saveWorkout(finished('w2', '2026-11-08', [set('b', 'bench', 80, 6), set('c', 'bench', 100, 4, false)]));
    await repo.saveWorkout(finished('w3', '2026-11-10', [set('d', 'dips', null, 20), set('d2', 'dips', null, 25)]));
    const c = await ready();
    c.addExercise('bench'); c.addExercise('dips'); c.addExercise('squat');
    let r = c.getState().records;
    expect(r.bench).toMatchObject({ weightKg: 80, reps: 6 });
    // done sets of the running workout count (live), undone ones do not
    const b0 = setsOf(c, 'bench')[0].id;
    c.updateSet(b0, { weightKg: 120, reps: 1 });
    expect(c.getState().records.bench).toMatchObject({ weightKg: 80, reps: 6 });
    c.toggleDone(b0);
    r = c.getState().records;
    expect(r.bench).toMatchObject({ weightKg: 120, reps: 1 });
    expect(r.dips).toMatchObject({ reps: 25 });
    expect(r.squat).toBeNull();
    expect(r.nothing).toBeUndefined();
  });

  it('tickingSetWithoutWeight_isIgnored', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench'); c.addExercise('dips');
    const b = setsOf(c, 'bench')[0];
    const d = setsOf(c, 'dips')[0];
    c.updateSet(b.id, { weightKg: null, reps: 5 });
    c.toggleDone(b.id);
    c.toggleDone(d.id);
    c.updateSet(b.id, { weightKg: 60, reps: 0 });
    c.toggleDone(b.id);
    await c.idle();
    expect(w(c).sets.some(s => s.done)).toBe(false);
    expect((await running())!.sets.some(s => s.done)).toBe(false);
    c.updateSet(d.id, { reps: 12 });
    c.toggleDone(d.id);
    await c.idle();
    expect((await running())!.sets.find(s => s.id === d.id)?.done).toBe(true);
  });

  it('tickingSetWithoutWeight_isRejected_withHint', async () => {
    await withExercises();
    const c = await ready();
    const h = hints(c);
    c.addExercise('bench');
    const b = setsOf(c, 'bench')[0];
    c.updateSet(b.id, { reps: 5 });
    const before = c.getState();
    c.toggleDone(b.id);
    expect(h.rejected).toEqual(['Gewicht und Wdh. eingeben']);
    expect(c.getState()).toBe(before);
    expect(setsOf(c, 'bench')[0].done).toBe(false);
  });

  it('tickingRepsOnlyWithoutReps_isRejected_withRepsHint', async () => {
    await withExercises();
    const c = await ready();
    const h = hints(c);
    c.addExercise('bench'); c.addExercise('dips');
    c.toggleDone(setsOf(c, 'bench')[0].id);
    c.toggleDone(setsOf(c, 'dips')[0].id);
    expect(h.rejected).toEqual(['Gewicht und Wdh. eingeben', 'Wdh. eingeben']);
    expect(w(c).sets.some(s => s.done)).toBe(false);
  });

  it('doneSet_editedToInvalid_keepsLastValidAndStaysDone', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench'); c.addExercise('dips');
    const id = setsOf(c, 'bench')[0].id;
    c.updateSet(id, { weightKg: 80, reps: 5 }); c.toggleDone(id);
    const d = setsOf(c, 'dips')[0].id;
    c.updateSet(d, { reps: 10 }); c.toggleDone(d);
    await c.idle();
    c.updateSet(id, { weightKg: null }); // weight field emptied
    c.updateSet(id, { reps: 0 }); // reps field emptied
    c.updateSet(id, { weightKg: null, reps: 0 });
    c.updateSet(d, { reps: 0 });
    await c.idle();
    expect(setsOf(c, 'bench')).toEqual([set(id, 'bench', 80, 5)]);
    expect(setsOf(c, 'dips')).toEqual([set(d, 'dips', null, 10)]);
    expect((await running())!.sets).toEqual([set(id, 'bench', 80, 5), set(d, 'dips', null, 10)]);
    c.updateSet(id, { weightKg: 82.5, reps: 5 });
    await c.idle();
    expect((await running())!.sets[0]).toEqual(set(id, 'bench', 82.5, 5));
    expect(await c.finish()).toBe('saved');
    expect((await repo.workoutsNow())[0].sets[0]).toEqual(set(id, 'bench', 82.5, 5));
  });

  it('undoneSet_mayHoldPartialValues', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench');
    const id = setsOf(c, 'bench')[0].id;
    c.updateSet(id, { weightKg: null, reps: 0 });
    await c.idle();
    expect((await running())!.sets[0]).toEqual(set(id, 'bench', null, 0, false));
    c.updateSet(id, { weightKg: 60 });
    await c.idle();
    expect((await running())!.sets[0]).toEqual(set(id, 'bench', 60, 0, false));
  });

  it('updateSet_ignoresMalformedValues_andRepsOnlyWeight', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench'); c.addExercise('dips');
    const b = setsOf(c, 'bench')[0].id;
    const d = setsOf(c, 'dips')[0].id;
    c.updateSet(b, { weightKg: 50, reps: 5 });
    const before = c.getState();
    c.updateSet(b, { weightKg: -1 });
    c.updateSet(b, { weightKg: Number.NaN });
    c.updateSet(b, { reps: 1.5 });
    c.updateSet(b, { reps: -2 });
    c.updateSet(b, { weightKg: 50, reps: 5 }); // unchanged
    c.updateSet('nope', { reps: 3 });
    expect(c.getState()).toBe(before);
    c.updateSet(d, { weightKg: 20, reps: 8 });
    expect(setsOf(c, 'dips')[0]).toEqual(set(d, 'dips', null, 8, false));
  });

  it('toggleDone_onRecordSet_emitsHint', async () => {
    await withExercises();
    await repo.saveWorkout(finished('old', '2026-11-05', [set('o1', 'bench', 80, 5), set('o2', 'dips', null, 10)]));
    const c = await ready();
    const h = hints(c);
    c.addExercise('bench'); c.addExercise('dips');
    const s = setsOf(c, 'bench')[0].id;
    c.updateSet(s, { weightKg: 85, reps: 5 });
    c.toggleDone(s);
    const d = setsOf(c, 'dips')[0].id;
    c.updateSet(d, { reps: 12 });
    c.toggleDone(d);
    expect(h.record).toEqual(['Neuer Rekord: Bankdrücken 85 kg × 5', 'Neuer Rekord: Dips 12 Wdh.']);
    expect(setsOf(c, 'bench')[0].done).toBe(true);
  });

  it('toggleDone_notBetter_emitsNoHint', async () => {
    await withExercises();
    await repo.saveWorkout(finished('old', '2026-11-05', [set('o1', 'bench', 80, 5)]));
    const c = await ready();
    const h = hints(c);
    c.addExercise('bench');
    const s = setsOf(c, 'bench')[0].id;
    c.updateSet(s, { weightKg: 80, reps: 5 });
    c.toggleDone(s);
    expect(setsOf(c, 'bench')[0].done).toBe(true);
    expect(h.record).toEqual([]);
  });

  it('recordCelebration_emittedOnRecordTickOnly', async () => {
    await withExercises();
    await repo.saveWorkout(finished('old', '2026-11-05', [set('o1', 'bench', 80, 5), set('o2', 'dips', null, 10)]));
    const c = await ready();
    const got: { exerciseId: string; text: string }[] = [];
    c.events.onRecordCelebration(x => got.push(x));
    c.addExercise('bench'); c.addExercise('dips');
    const s = setsOf(c, 'bench')[0].id;
    c.updateSet(s, { weightKg: 85, reps: 6 });
    expect(got).toEqual([]); // editing does not celebrate
    c.toggleDone(s);
    const d = setsOf(c, 'dips')[0].id;
    c.updateSet(d, { reps: 12 });
    c.toggleDone(d);
    expect(got).toEqual([{ exerciseId: 'bench', text: '85 kg × 6' }, { exerciseId: 'dips', text: '12 Wdh.' }]);
    c.toggleDone(s); // untick
    c.updateSet(s, { reps: 7 });
    expect(got).toHaveLength(2);
  });

  it('recordCelebration_onlyWhenBeatingTheShownRecord', async () => {
    await withExercises();
    await repo.saveWorkout(finished('old', '2026-11-05', [set('o1', 'bench', 100, 5), set('o2', 'bench', 60, 8)]));
    const c = await ready();
    const got: { text: string }[] = [];
    c.events.onRecordCelebration(x => got.push(x));
    const h = hints(c);
    c.addExercise('bench');
    const s1 = setsOf(c, 'bench')[0].id;
    c.updateSet(s1, { weightKg: 60, reps: 10 });
    c.toggleDone(s1); // record hint (more reps at 60) but the card shows 100 x 5
    expect(h.record).toHaveLength(1);
    expect(got).toEqual([]);
    c.addSet('bench');
    const s2 = setsOf(c, 'bench')[1].id;
    c.updateSet(s2, { weightKg: 105, reps: 1 });
    c.toggleDone(s2);
    expect(got.map(x => x.text)).toEqual(['105 kg × 1']);
    expect(c.getState().records.bench).toMatchObject({ weightKg: 105, reps: 1 }); // live record line
    c.addSet('bench');
    const s3 = setsOf(c, 'bench')[2].id;
    c.updateSet(s3, { weightKg: 105, reps: 1 });
    c.toggleDone(s3); // equal to the shown record
    expect(got).toHaveLength(1);
    c.toggleDone(s2); // untick lowers the record again
    expect(c.getState().records.bench).toMatchObject({ weightKg: 105, reps: 1 }); // s3 still done
    c.toggleDone(s3);
    expect(c.getState().records.bench).toMatchObject({ weightKg: 100, reps: 5 });
  });

  it('recordCelebration_100x6_beatsEqualWeight', async () => {
    await withExercises();
    await repo.saveWorkout(finished('old', '2026-11-05', [set('o1', 'bench', 100, 5)]));
    const c = await ready();
    const got: { text: string }[] = [];
    c.events.onRecordCelebration(x => got.push(x));
    c.addExercise('bench');
    const s = setsOf(c, 'bench')[0].id;
    c.updateSet(s, { weightKg: 100, reps: 6 });
    c.toggleDone(s);
    expect(got.map(x => x.text)).toEqual(['100 kg × 6']);
  });

  it('deletingDoneSet_lowersLiveRecord', async () => {
    await withExercises();
    await repo.saveWorkout(finished('old', '2026-11-05', [set('o1', 'bench', 80, 5)]));
    const c = await ready();
    c.addExercise('bench');
    const s = setsOf(c, 'bench')[0].id;
    c.updateSet(s, { weightKg: 85, reps: 5 });
    c.toggleDone(s);
    expect(c.getState().records.bench).toMatchObject({ weightKg: 85 });
    c.deleteSet(s);
    expect(c.getState().records.bench).toMatchObject({ weightKg: 80 });
  });

  it('recordCelebration_notOnFirstEverSet', async () => {
    await withExercises();
    const c = await ready();
    const got: unknown[] = [];
    c.events.onRecordCelebration(x => got.push(x));
    c.addExercise('bench');
    const s = setsOf(c, 'bench')[0].id;
    c.updateSet(s, { weightKg: 100, reps: 8 });
    c.toggleDone(s);
    expect(got).toEqual([]);
  });

  it('firstSetOfNewExercise_emitsNoHint', async () => {
    await withExercises();
    const c = await ready();
    const h = hints(c);
    c.addExercise('bench');
    const s = setsOf(c, 'bench')[0].id;
    c.updateSet(s, { weightKg: 100, reps: 8 });
    c.toggleDone(s);
    expect(h.record).toEqual([]);
    expect(setsOf(c, 'bench')[0].done).toBe(true);
  });

  it('recordHint_usesOtherWorkoutsAndOtherSetsInThisWorkout', async () => {
    await withExercises();
    await repo.saveWorkout(finished('old', '2026-11-05', [set('o1', 'bench', 80, 5)]));
    const c = await ready();
    const h = hints(c);
    c.addExercise('bench');
    c.deleteSet(setsOf(c, 'bench')[0].id);
    logDone(c, 'bench', 90, 5); // beats the other workout
    logDone(c, 'bench', 85, 8); // lighter than 90 from this workout, more reps than nothing at 85: no record
    logDone(c, 'bench', 90, 5); // equal to the other set in this workout: no record
    logDone(c, 'bench', 90, 6); // beats the other set in this workout
    expect(h.record).toEqual(['Neuer Rekord: Bankdrücken 90 kg × 5', 'Neuer Rekord: Bankdrücken 90 kg × 6']);
    // unticking and ticking again the record set compares against the others only (still a record)
    const last = setsOf(c, 'bench').at(-1)!.id;
    c.toggleDone(last); c.toggleDone(last);
    expect(h.record).toHaveLength(3);
  });

  it('toggleDone_twiceQuickly_derivesFromCurrentState', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench');
    const id = setsOf(c, 'bench')[0].id;
    c.updateSet(id, { weightKg: 50, reps: 5 });
    c.toggleDone(id); c.toggleDone(id);
    expect(setsOf(c, 'bench')[0].done).toBe(false);
    c.toggleDone(id); c.toggleDone(id); c.toggleDone(id);
    await c.idle();
    expect(setsOf(c, 'bench')[0].done).toBe(true);
    expect((await running())!.sets[0].done).toBe(true);
  });

  it('deleteSetAndExercise_updateCounts', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench'); c.addExercise('dips'); c.addSet('bench');
    for (const s of w(c).sets) { c.updateSet(s.id, { weightKg: s.exerciseId === 'bench' ? 60 : null, reps: 10 }); c.toggleDone(s.id); }
    const map = new Map([['bench', bench], ['dips', dips]]);
    await c.idle();
    expect(doneSetsOn(TODAY, [(await running())!], map)).toEqual(new Map([['CHEST', 2], ['TRICEPS', 1]]));
    c.deleteSet(setsOf(c, 'bench')[0].id);
    await c.idle();
    expect(doneSetsOn(TODAY, [(await running())!], map)).toEqual(new Map([['CHEST', 1], ['TRICEPS', 1]]));
    expect(c.removeExercise('bench', { confirmed: true })).toBe('removed');
    await c.idle();
    const r = (await running())!;
    expect(r.exerciseOrder).toEqual(['dips']);
    expect(doneSetsOn(TODAY, [r], map)).toEqual(new Map([['TRICEPS', 1]]));
  });

  it('deleteSet_thenUndo_restoresSameSetAtSamePosition', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench'); c.addSet('bench'); c.addSet('bench');
    const ids = w(c).sets.map(s => s.id);
    c.updateSet(ids[1], { weightKg: 85, reps: 4 }); c.toggleDone(ids[1]);
    const middle = w(c).sets[1];
    expect(c.getState().canUndo).toBe(false);
    c.deleteSet(middle.id);
    expect(c.getState().canUndo).toBe(true);
    await c.idle();
    expect((await running())!.sets.map(s => s.id)).toEqual([ids[0], ids[2]]);
    expect(c.undoDeleteSet()).toBe(true);
    expect(w(c).sets[1]).toEqual(middle);
    expect(c.getState().canUndo).toBe(false);
    await c.idle();
    const r = (await running())!;
    expect(r.sets.map(s => s.id)).toEqual(ids);
    expect(r.sets[1]).toEqual(middle);
    expect(c.undoDeleteSet()).toBe(false);
    expect(w(c).sets).toHaveLength(3);
  });

  it('undo_stackHoldsTenNewestFirst', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench');
    for (let i = 0; i < 11; i++) c.addSet('bench');
    const ids = w(c).sets.map(s => s.id);
    for (const id of ids) c.deleteSet(id);
    for (let i = 0; i < 10; i++) expect(c.undoDeleteSet()).toBe(true);
    expect(c.undoDeleteSet()).toBe(false);
    expect(w(c).sets.map(s => s.id)).toEqual(ids.slice(2));
  });

  it('undo_afterExerciseRemoved_returnsFalse', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench'); c.addExercise('dips');
    const benchSet = setsOf(c, 'bench')[0];
    c.deleteSet(benchSet.id);
    c.removeExercise('bench');
    expect(c.getState().canUndo).toBe(false);
    expect(c.undoDeleteSet()).toBe(false);
    c.addExercise('bench'); // re-added: the old set must not come back into it
    expect(c.undoDeleteSet()).toBe(false);
    await c.idle();
    const r = (await running())!;
    expect(r.exerciseOrder).toEqual(['dips', 'bench']);
    expect(r.sets.some(s => s.id === benchSet.id)).toBe(false);
  });

  it('removeExercise_withDoneSets_needsConfirmation', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench');
    const id = setsOf(c, 'bench')[0].id;
    c.updateSet(id, { weightKg: 50, reps: 5 }); c.toggleDone(id);
    const before = c.getState();
    expect(c.removeExercise('bench')).toBe('needsConfirmation');
    expect(c.getState()).toBe(before);
    expect(c.removeExercise('bench', { confirmed: true })).toBe('removed');
    expect(w(c).exerciseOrder).toEqual([]);
    expect(w(c).sets).toEqual([]);
    await c.idle();
    expect((await running())!.sets).toEqual([]);
  });

  it('removeExercise_withoutDoneSets_removesImmediately', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench'); c.addSet('bench'); c.addExercise('dips');
    expect(c.removeExercise('bench')).toBe('removed');
    expect(w(c).exerciseOrder).toEqual(['dips']);
    expect(w(c).sets.map(s => s.exerciseId)).toEqual(['dips']);
    await c.idle();
    expect((await running())!.exerciseOrder).toEqual(['dips']);
  });

  it('finish_dropsUndoneSets_andEmptyExercises_andSavesWithStartDate', async () => {
    await withExercises();
    const c = await ready({ now: () => NOW });
    c.addExercise('bench'); c.addExercise('dips'); c.addSet('bench');
    const [b1, b2] = setsOf(c, 'bench');
    c.updateSet(b1.id, { weightKg: 80, reps: 5 }); c.updateSet(b2.id, { weightKg: 80, reps: 5 });
    c.toggleDone(b1.id);
    const id = w(c).id;
    expect(await c.finish()).toBe('saved');
    expect(c.getState().status).toBe('closed');
    expect(c.getState().closedReason).toBe('finished');
    const saved = (await repo.workoutsNow()).find(x => x.id === id)!;
    expect(saved).toMatchObject({ date: TODAY, startedAt: NOW_ISO, finishedAt: NOW_ISO, exerciseOrder: ['bench'] });
    expect(saved.sets).toEqual([set(b1.id, 'bench', 80, 5)]);
    expect(await running()).toBeNull();
  });

  it('finish_afterMidnight_keepsStartDate', async () => {
    await withExercises();
    let day = TODAY;
    let clock = NOW;
    const c = await ready({ today: () => day, now: () => clock });
    c.addExercise('bench');
    const id = setsOf(c, 'bench')[0].id;
    c.updateSet(id, { weightKg: 80, reps: 5 }); c.toggleDone(id);
    day = '2026-11-13';
    clock = new Date('2026-11-13T00:30:00.000Z');
    c.refresh();
    expect(c.getState().staleSince).toBe(TODAY);
    expect(await c.finish()).toBe('saved');
    const saved = (await repo.workoutsNow())[0];
    expect(saved.date).toBe(TODAY);
    expect(saved.startedAt).toBe(NOW_ISO);
    expect(saved.finishedAt).toBe('2026-11-13T00:30:00.000Z');
  });

  it('finish_withZeroDoneSets_deletesWorkout_noTombstone', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench');
    await c.idle();
    expect(await c.finish()).toBe('deleted');
    expect(c.getState().closedReason).toBe('deleted');
    expect(await repo.workoutsNow()).toEqual([]);
    expect(await db.tombstones.toArray()).toEqual([]);
  });

  it('finish_isIdempotent', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench');
    const id = setsOf(c, 'bench')[0].id;
    c.updateSet(id, { weightKg: 80, reps: 5 }); c.toggleDone(id);
    const spy = vi.spyOn(repo, 'writeOwnWorkout');
    const p1 = c.finish();
    const p2 = c.finish();
    expect(p2).toBe(p1);
    expect(await p1).toBe('saved');
    expect(await c.finish()).toBe('saved');
    await c.discard();
    await c.idle();
    expect(spy.mock.calls.filter(x => x[2]?.finishedAt !== null)).toHaveLength(1);
    expect(spy.mock.calls.some(x => x[2] === null)).toBe(false);
    expect(await repo.workoutsNow()).toHaveLength(1);
  });

  it('finish_afterQueuedSaves_doesNotResurrectOrLoseData', async () => {
    await withExercises();
    // slow store: every guarded write waits for an explicit release, so saves pile up before finish()
    class SlowRepo extends FitnessRepository {
      gates: (() => void)[] = [];
      override async writeOwnWorkout(...a: Parameters<FitnessRepository['writeOwnWorkout']>) {
        await new Promise<void>(r => this.gates.push(r));
        return super.writeOwnWorkout(...a);
      }
    }
    const slow = new SlowRepo(db, () => NOW);
    /** Releases gated writes one by one until `p` settles. */
    const pump = async <T>(p: Promise<T>): Promise<T> => {
      let settled = false;
      p.then(() => { settled = true; }, () => { settled = true; });
      while (true) {
        await vi.waitFor(() => { if (!settled && slow.gates.length === 0) throw new Error('waiting for a write'); });
        if (settled) return p;
        slow.gates.shift()!();
      }
    };

    // zero done sets: deleted, and none of the queued saves runs after the delete
    const c = make({ repo: slow });
    await c.init();
    c.addExercise('bench');
    const id = setsOf(c, 'bench')[0].id;
    for (let i = 1; i <= 5; i++) c.updateSet(id, { weightKg: i, reps: i });
    const result = c.finish();
    c.addSet('bench'); // ignored: closing
    expect(await pump(result)).toBe('deleted');
    await pump(c.idle());
    expect(slow.gates).toHaveLength(0);
    expect(await repo.workoutsNow()).toEqual([]);

    // done set: the last value typed before finish() is in the finished workout
    const c2 = make({ repo: slow });
    await c2.init();
    c2.addExercise('bench');
    const s = setsOf(c2, 'bench')[0].id;
    c2.updateSet(s, { weightKg: 70, reps: 3 }); c2.toggleDone(s);
    for (let i = 1; i <= 5; i++) c2.updateSet(s, { weightKg: 70 + i, reps: 3 });
    expect(await pump(c2.finish())).toBe('saved');
    await pump(c2.idle());
    const all = await repo.workoutsNow();
    expect(all).toHaveLength(1);
    expect(all[0].finishedAt).toBe(NOW_ISO);
    expect(all[0].sets).toEqual([set(s, 'bench', 75, 3)]);
  });

  it('discard_deletesRunningWorkout_noTombstone', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench');
    const id = setsOf(c, 'bench')[0].id;
    c.updateSet(id, { weightKg: 80, reps: 5 }); c.toggleDone(id);
    await c.idle();
    await c.discard();
    expect(c.getState().status).toBe('closed');
    expect(c.getState().closedReason).toBe('discarded');
    expect(await repo.workoutsNow()).toEqual([]);
    expect(await db.tombstones.toArray()).toEqual([]);
    await c.discard();
    expect(await c.finish()).toBe('deleted');
  });

  it('noSaveAfterClosed', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench');
    const id = setsOf(c, 'bench')[0].id;
    c.updateSet(id, { weightKg: 80, reps: 5 }); c.toggleDone(id);
    await c.finish();
    const spy = vi.spyOn(repo, 'writeOwnWorkout');
    const save = vi.spyOn(repo, 'saveWorkout');
    const before = c.getState();
    c.addExercise('dips'); c.addSet('bench'); c.updateSet(id, { reps: 9 }); c.toggleDone(id); c.deleteSet(id);
    expect(c.undoDeleteSet()).toBe(false);
    expect(c.removeExercise('bench', { confirmed: true })).toBe('removed');
    expect(await c.createExercise('Neu', 'BACK', 'WEIGHT_REPS')).toMatchObject({ ok: false, error: 'closed' });
    await c.leave();
    c.dispose();
    await c.idle();
    expect(c.getState()).toEqual(before);
    expect(spy).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect((await repo.workoutsNow())[0].sets).toEqual([set(id, 'bench', 80, 5)]);
    expect((await repo.exercisesNow()).some(e => e.name === 'Neu')).toBe(false);
  });

  it('dispose_flushesPendingChanges', async () => {
    await withExercises();
    const c = await ready();
    c.addExercise('bench');
    const id = setsOf(c, 'bench')[0].id;
    c.updateSet(id, { weightKg: 77, reps: 7 });
    c.dispose(); // e.g. navigating away right after typing
    c.addSet('bench'); // ignored after dispose
    await c.idle();
    expect((await running())!.sets).toEqual([set(id, 'bench', 77, 7, false)]);
    expect(c.getState().status).toBe('closed');
  });

  it('staleSince_onlyWhenOlderThanToday', async () => {
    await withExercises();
    const fresh = await ready();
    expect(fresh.getState().staleSince).toBeNull();
    await fresh.discard();
    await repo.saveWorkout({ id: 'old', date: '2026-11-09', startedAt: '2026-11-09T09:00:00.000Z', finishedAt: null, exerciseOrder: ['bench'], sets: [set('o1', 'bench', 80, 5, false)], quick: null, updatedAt: EPOCH });
    const c = await ready();
    expect(w(c).id).toBe('old');
    expect(w(c).date).toBe('2026-11-09');
    expect(c.getState().staleSince).toBe('2026-11-09');
    expect(c.getState().elapsedStartedAt).toBe('2026-11-09T09:00:00.000Z');
  });

  it('createExercise_trimsAndRejectsBlank_andAddsToWorkout', async () => {
    const c = await ready();
    expect(await c.createExercise('   ', 'BACK', 'WEIGHT_REPS')).toEqual({ ok: false, error: 'blank', message: 'Name darf nicht leer sein' });
    const created = await c.createExercise('  Kabelzug ', 'BACK', 'REPS_ONLY');
    const ex = created.ok ? created.exercise : null;
    expect(ex).toEqual({ id: expect.any(String), name: 'Kabelzug', group: 'BACK', kind: 'REPS_ONLY', archived: false, updatedAt: expect.any(String) });
    expect(c.getState().exercises.get(ex!.id)?.name).toBe('Kabelzug');
    expect(w(c).exerciseOrder).toEqual([ex!.id]);
    expect(setsOf(c, ex!.id)).toEqual([{ id: expect.any(String), exerciseId: ex!.id, weightKg: null, reps: 0, done: false }]);
    await c.idle();
    expect((await repo.exercisesNow()).map(e => [e.id, e.name, e.group, e.kind, e.archived, e.updatedAt]))
      .toEqual([[ex!.id, 'Kabelzug', 'BACK', 'REPS_ONLY', false, NOW_ISO]]);
    expect((await running())!.exerciseOrder).toEqual([ex!.id]);
    // a double tap creates only one exercise
    const [a, b] = await Promise.all([c.createExercise('Zug', 'BACK', 'WEIGHT_REPS'), c.createExercise('Zug', 'BACK', 'WEIGHT_REPS')]);
    expect([a, b].filter(x => x.ok)).toHaveLength(1);
    expect((await repo.exercisesNow()).filter(e => e.name === 'Zug')).toHaveLength(1);
  });

  it('saveFailure_setsSaveError_andRetriesOnNextChange', async () => {
    await withExercises();
    class FlakyRepo extends FitnessRepository {
      fail = false;
      override async writeOwnWorkout(...a: Parameters<FitnessRepository['writeOwnWorkout']>) {
        if (this.fail) throw new Error('disk full');
        return super.writeOwnWorkout(...a);
      }
    }
    const flaky = new FlakyRepo(db, () => NOW);
    const c = make({ repo: flaky });
    await c.init();
    c.addExercise('bench');
    await c.idle();
    expect(c.getState().saveError).toBeNull();
    const id = setsOf(c, 'bench')[0].id;
    flaky.fail = true;
    c.updateSet(id, { weightKg: 80, reps: 5 });
    await c.idle();
    expect(c.getState().saveError).toEqual(expect.any(String));
    expect(setsOf(c, 'bench')[0]).toEqual(set(id, 'bench', 80, 5, false)); // in-memory state intact
    expect((await running())!.sets[0]).toEqual(set(id, 'bench', null, 0, false));
    // a failing finish keeps the controller open and the data in memory
    c.toggleDone(id);
    await expect(c.finish()).rejects.toThrow();
    expect(c.getState().status).toBe('ready');
    flaky.fail = false;
    c.addSet('bench');
    await c.idle();
    expect(c.getState().saveError).toBeNull();
    expect((await running())!.sets).toEqual([set(id, 'bench', 80, 5), set(setsOf(c, 'bench')[1].id, 'bench', 80, 5, false)]);
    expect(await c.finish()).toBe('saved');
    expect((await repo.workoutsNow())[0].sets).toEqual([set(id, 'bench', 80, 5)]);
  });

  it('dispose_afterFailedSave_retriesTheUnsavedState', async () => {
    await withExercises();
    class FlakyRepo extends FitnessRepository {
      fail = false;
      override async writeOwnWorkout(...a: Parameters<FitnessRepository['writeOwnWorkout']>) {
        if (this.fail) throw new Error('busy');
        return super.writeOwnWorkout(...a);
      }
    }
    const flaky = new FlakyRepo(db, () => NOW);
    const c = make({ repo: flaky });
    await c.init();
    flaky.fail = true;
    c.addExercise('bench');
    await c.idle();
    expect(c.getState().saveError).not.toBeNull();
    flaky.fail = false;
    c.dispose(); // leaving the screen: the unsaved change is written once more
    await c.idle();
    expect((await running())!.exerciseOrder).toEqual(['bench']);
  });

  it('liveWorkout_behaviourUnchanged', async () => {
    await withExercises();
    await repo.saveWorkout(finished('old', '2026-11-05', [set('a', 'bench', 80, 5)]));
    const c = await ready();
    expect(c.getState().status).toBe('ready');
    expect(w(c).finishedAt).toBeNull();
    c.addExercise('bench'); c.addExercise('dips');
    expect(c.getState().records.bench).toMatchObject({ weightKg: 80, reps: 5 });
    const id = setsOf(c, 'bench')[0].id;
    c.updateSet(id, { weightKg: 80, reps: 5 }); c.toggleDone(id);
    const wid = w(c).id;
    expect(await c.finish()).toBe('saved');
    const saved = (await repo.workoutsNow()).find(x => x.id === wid)!;
    expect(saved.finishedAt).toBe(NOW_ISO);
    expect(saved.exerciseOrder).toEqual(['bench']);
    expect(saved.sets).toHaveLength(1);
    expect((await stored('old'))?.sets).toEqual([set('a', 'bench', 80, 5)]);
  });

  /** A repository whose guarded writes can be held back until released. */
  class GatedRepo extends FitnessRepository {
    gated = false;
    gates: (() => void)[] = [];
    override async writeOwnWorkout(...a: Parameters<FitnessRepository['writeOwnWorkout']>) {
      if (this.gated) await new Promise<void>(r => this.gates.push(r));
      return super.writeOwnWorkout(...a);
    }
  }
  /** Resolves after the controller received `n` more state notifications (e.g. an observed DB change). */
  const notifications = (c: WorkoutController) => {
    let count = 0;
    c.subscribe(() => { count++; });
    return { get: () => count };
  };

  it('concurrentWriter_inFlightWriteRefused_noTakeover', async () => {
    await withExercises();
    const gatedRepo = new GatedRepo(db, () => NOW);
    const a = make({ repo: gatedRepo });
    await a.init();
    a.addExercise('bench');
    await a.idle();
    const b = await ready({ repo: new FitnessRepository(open(), () => NOW) }); // second tab, same running workout
    const sid = setsOf(a, 'bench')[0].id;
    const seen = notifications(a);

    gatedRepo.gated = true;
    a.updateSet(sid, { weightKg: 100 }); // A's write is in flight (held back)
    await vi.waitFor(() => expect(gatedRepo.gates).toHaveLength(1));
    const before = seen.get();
    b.updateSet(sid, { reps: 7 }); // the other tab stores X while A is writing
    await b.idle();
    await vi.waitFor(() => expect(seen.get()).toBeGreaterThan(before)); // A observed X
    expect(a.getState().status).toBe('ready'); // observing X neither closes nor takes it over
    gatedRepo.gated = false;
    gatedRepo.gates.shift()!();
    await a.idle();

    // A's write is refused (X was written since A's last write): X stays, A closes and never adopts X
    expect((await running())!.sets[0]).toEqual(set(sid, 'bench', null, 7, false));
    expect(setsOf(a, 'bench')[0]).toEqual(set(sid, 'bench', 100, 0, false));
    expect(a.getState()).toMatchObject({
      status: 'closed', closedReason: 'external',
      saveError: 'Dieses Training wurde in einem anderen Tab oder durch den Abgleich geändert. Bitte neu öffnen.',
    });
    a.updateSet(sid, { reps: 9 });
    await a.idle();
    expect((await running())!.sets[0]).toEqual(set(sid, 'bench', null, 7, false));
    expect(b.getState().status).toBe('ready'); // the writer that came first keeps working
    b.updateSet(sid, { reps: 8 });
    await b.idle();
    expect((await running())!.sets[0]).toEqual(set(sid, 'bench', null, 8, false));
  });

  it('staleTab_cannotOverwriteNewerWorkout_closesExternal', async () => {
    await withExercises();
    const a = await ready();
    a.addExercise('bench');
    await a.idle();
    const repoB = new FitnessRepository(open(), () => NOW); // constant clock: same-millisecond stamps
    const writeB = vi.spyOn(repoB, 'writeOwnWorkout');
    const b = await ready({ repo: repoB }); // tab B, loaded before A's tick
    const sid = setsOf(a, 'bench')[0].id;
    a.updateSet(sid, { weightKg: 80, reps: 5 });
    a.toggleDone(sid);
    await a.idle(); // A's save landed
    const afterA = (await running())!;
    expect(afterA.sets).toEqual([set(sid, 'bench', 80, 5)]);

    b.addExercise('dips'); // B's next write would replace the workout with its stale copy
    await b.idle();
    expect(await writeB.mock.results[0].value).toEqual({ status: 'mismatch', reason: 'stamp' });
    expect(await running()).toEqual(afterA); // A's done set intact, nothing of B's stale copy
    expect(b.getState()).toMatchObject({
      status: 'closed', closedReason: 'external',
      saveError: 'Dieses Training wurde in einem anderen Tab oder durch den Abgleich geändert. Bitte neu öffnen.',
    });
    // no retries, no further writes; finishing/discarding from the stale tab is refused too
    b.addSet('dips');
    await expect(b.finish()).rejects.toThrow();
    await b.discard();
    await b.idle();
    expect(writeB).toHaveBeenCalledTimes(1);
    expect(await running()).toEqual(afterA);
    // tab A is unaffected
    a.addSet('bench');
    await a.idle();
    expect(a.getState().status).toBe('ready');
    expect((await running())!.sets).toHaveLength(2);
  });

  it('staleTab_discardIsRefused_whenOtherTabWroteMeanwhile', async () => {
    await withExercises();
    const a = await ready();
    const b = await ready({ repo: new FitnessRepository(open(), () => NOW) });
    a.addExercise('bench');
    const sid = setsOf(a, 'bench')[0].id;
    a.updateSet(sid, { weightKg: 80, reps: 5 }); a.toggleDone(sid);
    await a.idle();
    await expect(b.discard()).rejects.toThrow('anderen Tab');
    expect((await running())!.sets).toEqual([set(sid, 'bench', 80, 5)]);
  });

  it('sameControllerConsecutiveWrites_neverMismatch', async () => {
    await withExercises();
    const write = vi.spyOn(repo, 'writeOwnWorkout'); // repo clock is constant: all stamps fall into one millisecond
    const c = await ready();
    c.addExercise('bench');
    const sid = setsOf(c, 'bench')[0].id;
    for (let i = 1; i <= 50; i++) {
      c.updateSet(sid, { weightKg: i, reps: i });
      if (i % 5 === 0) await c.idle(); // mix coalesced bursts and single writes
      else await Promise.resolve();
    }
    c.toggleDone(sid);
    await c.idle();
    const results = await Promise.all(write.mock.results.map(r => r.value));
    expect(results.length).toBeGreaterThan(10);
    expect(results.every(r => r.status === 'written')).toBe(true);
    const stamps = results.map(r => r.updatedAt);
    expect(new Set(stamps).size).toBe(stamps.length); // distinct and increasing despite the constant clock
    expect([...stamps].sort()).toEqual(stamps);
    expect(c.getState()).toMatchObject({ status: 'ready', saveError: null });
    expect(await c.finish()).toBe('saved');
    expect((await repo.workoutsNow())[0].sets).toEqual([set(sid, 'bench', 50, 50)]);
  });

  it('remountWhilePreviousSaveInFlight_noFalseMismatch', async () => {
    await withExercises();
    const gatedRepo = new GatedRepo(db, () => NOW);
    const first = make({ repo: gatedRepo });
    await first.init();
    first.addExercise('bench');
    await first.idle();
    gatedRepo.gated = true;
    first.addSet('bench');
    first.dispose(); // leaving the screen: the save is still on its way
    const second = make({ repo: gatedRepo }); // same tab (same repository), screen opened again at once
    const init = second.init();
    await vi.waitFor(() => expect(gatedRepo.gates).toHaveLength(1));
    gatedRepo.gated = false;
    gatedRepo.gates.shift()!();
    await init;
    expect(setsOf(second, 'bench')).toHaveLength(2); // loaded after the previous controller's write landed
    second.addSet('bench');
    await second.idle();
    expect(second.getState()).toMatchObject({ status: 'ready', saveError: null });
    expect((await running())!.sets).toHaveLength(3);
  });

  it('emptyStaleRunningWorkout_isRedatedToToday', async () => {
    await withExercises();
    const leftOpen = { id: 'old', date: '2026-11-09', startedAt: '2026-11-09T09:00:00.000Z', finishedAt: null, exerciseOrder: ['bench'], sets: [], quick: null, updatedAt: EPOCH };
    await repo.saveWorkout(leftOpen);
    const c = await ready();
    expect(w(c)).toMatchObject({ id: 'old', date: TODAY, startedAt: NOW_ISO, exerciseOrder: ['bench'], sets: [] });
    expect(c.getState().staleSince).toBeNull();
    expect(c.getState().elapsedStartedAt).toBe(NOW_ISO);
    expect(await running()).toEqual(w(c)); // stored as well (one transaction with the lookup)
    expect(await repo.workoutsNow()).toHaveLength(1);
    // the re-dated workout keeps working with the compare-and-swap stamp it got
    c.addSet('bench');
    await c.idle();
    expect(c.getState().status).toBe('ready');
    expect((await running())!.sets).toHaveLength(1);
  });

  it('staleRunningWorkoutWithSets_keepsDate_andShowsHint', async () => {
    await withExercises();
    const withSets = { id: 'old', date: '2026-11-09', startedAt: '2026-11-09T09:00:00.000Z', finishedAt: null, exerciseOrder: ['bench'], sets: [set('o1', 'bench', 80, 5, false)], quick: null, updatedAt: EPOCH };
    await repo.saveWorkout(withSets);
    const before = await running();
    const write = vi.spyOn(repo, 'writeOwnWorkout');
    const c = await ready();
    expect(w(c)).toMatchObject({ id: 'old', date: '2026-11-09', startedAt: '2026-11-09T09:00:00.000Z' });
    expect(c.getState().staleSince).toBe('2026-11-09');
    expect(await running()).toEqual(before); // untouched, not even re-stamped
    expect(write).not.toHaveBeenCalled();
  });

  it('externalDeleteDuringInflightWrite_isDetectedAfterDrain', async () => {
    await withExercises();
    // the write lands, but its promise is held back: the controller is "not idle" while the deletion is observed
    class LateRepo extends FitnessRepository {
      hold = false;
      gates: (() => void)[] = [];
      override async writeOwnWorkout(...a: Parameters<FitnessRepository['writeOwnWorkout']>) {
        const r = await super.writeOwnWorkout(...a);
        if (this.hold) await new Promise<void>(res => this.gates.push(res));
        return r;
      }
    }
    const late = new LateRepo(db, () => NOW);
    const c = make({ repo: late });
    await c.init();
    c.addExercise('bench');
    await c.idle();
    const seen = notifications(c);
    late.hold = true;
    c.addSet('bench');
    await vi.waitFor(() => expect(late.gates).toHaveLength(1));
    const before = seen.get();
    await new FitnessRepository(open(), () => NOW).deleteWorkout(w(c).id); // other tab discards it
    await vi.waitFor(() => expect(seen.get()).toBeGreaterThan(before)); // observed while the write was pending
    expect(c.getState().status).toBe('ready');
    late.hold = false;
    late.gates.shift()!();
    await c.idle();
    expect(c.getState()).toMatchObject({ status: 'closed', closedReason: 'external' });
    expect(await running()).toBeNull();
  });

  it('revertAfterFailedSave_clearsSaveError', async () => {
    await withExercises();
    class FlakyRepo extends FitnessRepository {
      fail = false;
      override async writeOwnWorkout(...a: Parameters<FitnessRepository['writeOwnWorkout']>) {
        if (this.fail) throw new Error('disk full');
        return super.writeOwnWorkout(...a);
      }
    }
    const flaky = new FlakyRepo(db, () => NOW);
    const c = make({ repo: flaky });
    await c.init();
    c.addExercise('bench');
    await c.idle();
    const id = setsOf(c, 'bench')[0].id;
    flaky.fail = true;
    c.updateSet(id, { weightKg: 80 });
    await c.idle();
    expect(c.getState().saveError).toEqual(expect.any(String));
    flaky.fail = false;
    const write = vi.spyOn(flaky, 'writeOwnWorkout');
    c.updateSet(id, { weightKg: null }); // back to exactly what is stored: nothing to write
    await c.idle();
    expect(write).not.toHaveBeenCalled();
    expect(c.getState().saveError).toBeNull();
  });

  it('workoutNewExercise_usesNameRules_duplicateRejected_andNormalised', async () => {
    await withExercises(); // Bankdrücken (active), Alt (archived)
    const c = await ready();
    const dup = { ok: false, error: 'duplicate', message: 'Name existiert bereits' };
    expect(await c.createExercise('  bankdrücken ', 'CHEST', 'WEIGHT_REPS')).toEqual(dup);
    expect(await c.createExercise('Bankdru\u0308cken', 'CHEST', 'WEIGHT_REPS')).toEqual(dup); // NFD spelling
    expect(await c.createExercise(' \t ', 'CHEST', 'WEIGHT_REPS')).toEqual({ ok: false, error: 'blank', message: 'Name darf nicht leer sein' });
    const r = await c.createExercise('  Kabel \t  Ru\u0308cken ', 'BACK', 'WEIGHT_REPS'); // NFD + runs of whitespace
    expect(r).toMatchObject({ ok: true, exercise: { name: 'Kabel Rücken', group: 'BACK', kind: 'WEIGHT_REPS', archived: false } });
    expect(await c.createExercise('alt', 'BACK', 'WEIGHT_REPS')).toMatchObject({ ok: true }); // archived names are free
    expect(await c.createExercise('KABEL RÜCKEN', 'BACK', 'WEIGHT_REPS')).toEqual(dup);
    await c.idle();
    const names = (await repo.exercisesNow()).map(e => e.name).sort();
    expect(names).toEqual(['Alt', 'Bankdrücken', 'Dips', 'Kabel Rücken', 'alt'].sort());
    expect(w(c).exerciseOrder).toHaveLength(2); // only the created ones were added
  });

  it('leaveWithoutSaving_dropsPendingSave', async () => {
    await withExercises();
    await repo.saveWorkout(finished('w', '2026-11-05', [set('a', 'bench', 80, 5)]));
    const before = (await stored('w'))!;
    const flaky = new (class extends FitnessRepository {
      fail = true;
      override async writeOwnWorkout(...a: Parameters<FitnessRepository['writeOwnWorkout']>) {
        if (this.fail) throw new Error('disk full');
        return super.writeOwnWorkout(...a);
      }
    })(db, () => NOW);
    const c = make({ repo: flaky, workoutId: 'w' });
    c.leaveOnDispose = true;
    await c.init();
    c.updateSet('a', { weightKg: 90 }); // fails: saveError
    await c.idle();
    expect(c.getState().saveError).toEqual(expect.any(String));
    flaky.fail = false;
    const write = vi.spyOn(flaky, 'writeOwnWorkout');
    c.updateSet('a', { reps: 6 }); // queued behind nothing yet: drop it in the same tick
    c.dispose({ dropPending: true });
    await c.idle();
    expect(write).not.toHaveBeenCalled(); // neither the queued save, nor a dispose save, nor the leave cleanup
    expect(await stored('w')).toEqual(before);
    expect(c.getState()).toMatchObject({ status: 'closed', closedReason: 'disposed' });
  });

  it('finishedElsewhere_whileOwnWriteInFlight_closesOnlyAfterTheWriteIsRefused', async () => {
    await withExercises();
    const gatedRepo = new GatedRepo(db, () => NOW);
    const a = make({ repo: gatedRepo });
    await a.init();
    a.addExercise('bench');
    await a.idle();
    const b = await ready({ repo: new FitnessRepository(open(), () => NOW) }); // other tab
    const sid = setsOf(b, 'bench')[0].id;
    b.updateSet(sid, { weightKg: 80, reps: 5 }); b.toggleDone(sid);
    await b.idle();
    a.dispose(); // a's copy is stale now; a2 is this tab's screen opened after b's writes (only the finish matters)
    const a2 = make({ repo: gatedRepo });
    await a2.init();
    const seen = notifications(a2);
    gatedRepo.gated = true;
    a2.addSet('bench'); // a2's write is queued/in flight (held back)
    await vi.waitFor(() => expect(gatedRepo.gates).toHaveLength(1));
    const before = seen.get();
    expect(await b.finish()).toBe('saved'); // finished in the other tab meanwhile
    await vi.waitFor(() => expect(seen.get()).toBeGreaterThan(before)); // a2 observed the finished copy
    expect(a2.getState().status).toBe('ready'); // not idle: the observation alone does not close (idle guard)
    gatedRepo.gated = false;
    gatedRepo.gates.shift()!();
    await a2.idle();
    expect(a2.getState()).toMatchObject({
      status: 'closed', closedReason: 'external', saveError: 'Dieses Training wurde inzwischen an anderer Stelle beendet oder gelöscht.',
    });
    const all = await repo.workoutsNow();
    expect(all).toHaveLength(1);
    expect(all[0].finishedAt).toBe(NOW_ISO);
    expect(all[0].sets).toEqual([set(sid, 'bench', 80, 5)]);
  });

  it('externalFinishOrDelete_closesWithReason_andRefusesWrites', async () => {
    await withExercises();
    // path 1: the guarded write is refused (the change comes before the observation)
    const a = await ready();
    const repo2 = new FitnessRepository(open(), () => NOW);
    const write2 = vi.spyOn(repo2, 'writeOwnWorkout');
    const b = await ready({ repo: repo2 });
    a.addExercise('bench');
    const id = setsOf(a, 'bench')[0].id;
    a.updateSet(id, { weightKg: 80, reps: 5 }); a.toggleDone(id);
    expect(await a.finish()).toBe('saved');
    b.addExercise('dips'); // stale in-memory copy, same tick as the finish
    await b.idle();
    expect(write2).toHaveBeenCalledTimes(1);
    expect(await write2.mock.results[0].value).toEqual({ status: 'mismatch', reason: 'state' });
    expect(b.getState()).toMatchObject({ status: 'closed', closedReason: 'external', saveError: expect.any(String) });
    const all = await repo.workoutsNow();
    expect(all).toHaveLength(1);
    expect(all[0].finishedAt).toBe(NOW_ISO);
    expect(all[0].sets).toEqual([set(id, 'bench', 80, 5)]);
    await expect(b.finish()).rejects.toThrow();
    await b.discard();
    b.addSet('dips');
    await b.idle();
    expect(write2).toHaveBeenCalledTimes(1);
    expect(await repo.workoutsNow()).toHaveLength(1);

    // path 2: the observation closes an idle controller; it never writes afterwards
    const c = await ready();
    const repo3 = new FitnessRepository(open(), () => NOW);
    const write3 = vi.spyOn(repo3, 'writeOwnWorkout');
    const d = await ready({ repo: repo3 });
    c.addExercise('bench');
    await c.idle();
    await c.discard();
    await vi.waitFor(() => expect(d.getState().closedReason).toBe('external'));
    d.addExercise('dips');
    await d.leave();
    await d.idle();
    expect(write3).not.toHaveBeenCalled();
    expect(await running()).toBeNull();
  });
});

describe('edit mode', () => {
  const seedEdit = async () => {
    await withExercises();
    const original = finished('w', '2026-11-05', [set('a', 'bench', 80, 5), set('b', 'bench', 80, 6, false)]);
    await repo.saveWorkout(original);
    return (await stored('w'))!;
  };

  it('edit_notFound_forMissingRunningOrQuick_andWritesNothing', async () => {
    await withExercises();
    await repo.saveWorkout({ ...finished('quick', '2026-11-04', []), quick: { groups: ['LEGS'], note: null } });
    const run = await ready(); // creates a running workout
    const runId = w(run).id;
    run.dispose();
    await run.idle();
    const before = await repo.workoutsNow();
    const write = vi.spyOn(repo, 'writeOwnWorkout');
    const save = vi.spyOn(repo, 'saveWorkout');
    const del = vi.spyOn(repo, 'deleteWorkout');
    const saveEx = vi.spyOn(repo, 'saveExercise');
    for (const id of ['nope', runId, 'quick']) {
      const c = await ready({ workoutId: id });
      expect(c.getState().status).toBe('notFound');
      expect(c.getState().mode).toBe('edit');
      expect(c.getState().workout).toBeNull();
      c.addExercise('bench'); c.addSet('bench'); c.toggleDone('x'); c.deleteSet('x'); c.removeExercise('bench', { confirmed: true });
      expect(await c.createExercise('Neu', 'BACK', 'WEIGHT_REPS')).toMatchObject({ ok: false, error: 'closed' });
      await c.leave();
      await c.discard();
      await expect(c.finish()).rejects.toThrow();
      c.leaveOnDispose = true;
      c.dispose();
      await c.idle();
    }
    expect(write).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
    expect(saveEx).not.toHaveBeenCalled();
    expect(await repo.workoutsNow()).toEqual(before);
  });

  it('edit_everyChangePersisted_updatedAtStampedByRepo', async () => {
    const original = await seedEdit();
    const c = await ready({ workoutId: 'w', now: () => new Date('2026-11-12T23:00:00.000Z') });
    expect(c.getState()).toMatchObject({ status: 'ready', mode: 'edit', staleSince: null, elapsedStartedAt: null });
    const later = (n: number) => { repoNow = new Date(NOW.getTime() + n * 1000); };
    const check = async (n: number) => {
      await c.idle();
      const s = (await stored('w'))!;
      expect(s.updatedAt).toBe(new Date(NOW.getTime() + n * 1000).toISOString());
      expect([s.date, s.startedAt, s.finishedAt]).toEqual([original.date, original.startedAt, original.finishedAt]);
      expect(s).toEqual({ ...w(c), updatedAt: s.updatedAt });
      return s;
    };
    later(1); c.updateSet('a', { reps: 8 });
    expect((await check(1)).sets[0]).toEqual(set('a', 'bench', 80, 8));
    later(2); c.toggleDone('a');
    expect((await check(2)).sets[0].done).toBe(false);
    later(3); c.toggleDone('a');
    expect((await check(3)).sets[0].done).toBe(true);
    later(4); c.addSet('bench');
    expect((await check(4)).sets).toHaveLength(3);
    later(5); c.deleteSet('a');
    expect((await check(5)).sets.map(s => s.id)).not.toContain('a');
    later(6); c.undoDeleteSet();
    expect((await check(6)).sets[0].id).toBe('a');
    later(7); c.addExercise('dips');
    expect((await check(7)).exerciseOrder).toEqual(['bench', 'dips']);
    later(8); c.removeExercise('dips');
    expect((await check(8)).exerciseOrder).toEqual(['bench']);
  });

  it('edit_lastTimeAndRecordHint_onlyEarlierWorkouts', async () => {
    await withExercises();
    await repo.saveWorkout(finished('before', '2026-11-01', [set('x', 'bench', 70, 5)]));
    await repo.saveWorkout(finished('w', '2026-11-05', [set('a', 'bench', 60, 5, false)]));
    await repo.saveWorkout(finished('sameDayLater', '2026-11-05', [set('y', 'bench', 200, 5)], { startedAt: '2026-11-05T12:00:00.000Z' }));
    await repo.saveWorkout(finished('after', '2026-11-08', [set('z', 'bench', 150, 5)]));
    const c = await ready({ workoutId: 'w' });
    const h = hints(c);
    expect(c.getState().records.bench).toMatchObject({ weightKg: 70, reps: 5 });
    c.updateSet('a', { weightKg: 75 });
    c.toggleDone('a');
    expect(h.record).toEqual(['Neuer Rekord: Bankdrücken 75 kg × 5']);
    c.addSet('bench');
    expect(setsOf(c, 'bench')[1]).toMatchObject({ weightKg: 70, reps: 5, done: false });
    c.addExercise('dips');
    expect(c.getState().records.dips).toBeNull();
  });

  it('edit_leave_dropsUndoneAndEmpty_keepsTimestamps', async () => {
    const original = await seedEdit();
    const c = await ready({ workoutId: 'w', now: () => new Date('2026-11-12T23:00:00.000Z') });
    c.addExercise('dips');
    await c.idle();
    const dirty = (await stored('w'))!;
    expect(dirty.exerciseOrder).toEqual(['bench', 'dips']);
    expect(dirty.sets).toHaveLength(3);
    expect(dirty.finishedAt).toBe(original.finishedAt);
    await c.leave();
    expect(c.getState().status).toBe('closed');
    expect(c.getState().closedReason).toBe('left');
    const clean = (await stored('w'))!;
    expect(clean.sets).toEqual([set('a', 'bench', 80, 5)]);
    expect(clean.exerciseOrder).toEqual(['bench']);
    expect([clean.date, clean.startedAt, clean.finishedAt]).toEqual([original.date, original.startedAt, original.finishedAt]);
  });

  it('edit_leave_withNoDoneSet_deletesWithTombstone', async () => {
    await seedEdit();
    const c = await ready({ workoutId: 'w' });
    c.toggleDone('a');
    await c.idle();
    expect((await stored('w'))!.sets[0].done).toBe(false);
    await c.leave();
    expect(c.getState().closedReason).toBe('deleted');
    expect(await stored('w')).toBeUndefined();
    // constant clock: the toggle's write was stamped NOW + 1 ms; the tombstone is never older than what it deletes
    expect(await db.tombstones.toArray()).toEqual([{ kind: 'workout', id: 'w', deletedAt: '2026-11-12T10:00:00.001Z' }]);
    await c.finish(); c.toggleDone('a'); c.addSet('bench');
    await c.idle();
    expect(await repo.workoutsNow()).toEqual([]);
  });

  it('edit_leave_isIdempotent_andDisposeFallbackRunsOnce', async () => {
    await seedEdit();
    const write = vi.spyOn(repo, 'writeOwnWorkout');
    // normal leave, then dispose: one cleanup write
    const a = await ready({ workoutId: 'w' });
    a.toggleDone('b'); a.toggleDone('b'); // touched (net zero): the cleanup is due
    a.leaveOnDispose = true;
    const p1 = a.leave();
    const p2 = a.leave();
    await Promise.all([p1, p2]);
    a.dispose();
    await a.idle();
    expect(write).toHaveBeenCalledTimes(1);
    const clean = (await stored('w'))!;
    expect(clean.sets).toEqual([set('a', 'bench', 80, 5)]);

    // only dispose (e.g. pagehide): the fallback cleans up exactly once
    await repo.saveWorkout({ ...clean, sets: [...clean.sets, set('u', 'bench', 1, 1, false)] }); // needs cleanup again
    write.mockClear();
    const b = await ready({ workoutId: 'w' });
    b.addExercise('dips');
    b.leaveOnDispose = true;
    b.dispose();
    b.dispose();
    await b.leave();
    await b.idle();
    const cleanupWrites = write.mock.calls.filter(x => x[2] !== null && x[2].exerciseOrder.length === 1);
    expect(cleanupWrites).toHaveLength(1);
    expect((await stored('w'))!.exerciseOrder).toEqual(['bench']);
    expect(b.getState().status).toBe('closed');

    // dispose without the flag (e.g. a React StrictMode remount) does not clean up
    write.mockClear();
    const c = await ready({ workoutId: 'w' });
    c.addExercise('dips');
    c.dispose();
    await c.idle();
    expect((await stored('w'))!.exerciseOrder).toEqual(['bench', 'dips']);
  });

  it('edit_unknownExerciseIdInOrder_isPreservedAndDoesNotCrash', async () => {
    await withExercises();
    await repo.saveWorkout(finished('w', '2026-11-05', [set('g1', 'ghost', 40, 5), set('g2', 'ghost', 40, 5, false), set('a', 'bench', 80, 5)], { exerciseOrder: ['ghost', 'bench', 'ghost2'] }));
    const c = await ready({ workoutId: 'w' });
    const h = hints(c);
    expect(c.getState().exercises.has('ghost')).toBe(false);
    expect(Object.keys(c.getState().records).sort()).toEqual(['bench', 'ghost', 'ghost2']);
    c.toggleDone('g1'); // untick works
    c.toggleDone('g1'); // tick works (reps > 0; kind unknown)
    expect(h.rejected).toEqual([]);
    expect(h.record).toEqual([]);
    c.updateSet('g1', { weightKg: 42 });
    c.addSet('ghost');
    expect(setsOf(c, 'ghost')).toHaveLength(3);
    await c.idle();
    expect((await stored('w'))!.exerciseOrder).toEqual(['ghost', 'bench', 'ghost2']);
    await c.leave();
    const s = (await stored('w'))!;
    expect(s.exerciseOrder).toEqual(['ghost', 'bench']);
    expect(s.sets).toEqual([set('g1', 'ghost', 42, 5), set('a', 'bench', 80, 5)]);
  });

  it('edit_deleteRecordSet_homeRecordFallsBack', async () => {
    await repo.saveExercise(bench);
    await repo.saveWorkout(finished('old', '2026-11-01', [set('a', 'bench', 80, 5)]));
    await repo.saveWorkout(finished('rec', '2026-11-08', [set('b', 'bench', 100, 3), set('c', 'bench', 60, 5)]));
    const home = async () => computeHomeState(TODAY, await repo.workoutsNow(), await repo.exercisesNow(), defaultSettings());
    expect((await home()).records[0].top.weightKg).toBe(100);
    const c = await ready({ workoutId: 'rec' });
    c.deleteSet('b');
    await c.idle();
    expect((await home()).records[0].top.weightKg).toBe(80);
    expect(bestsByWeight(bench, await repo.workoutsNow())[0].weightKg).toBe(80);
    await c.leave();
    expect((await home()).records[0].top.weightKg).toBe(80);
    expect((await stored('rec'))!.sets.map(s => s.id)).toEqual(['c']);
  });

  /** Spies on every repository write. */
  const spyWrites = () => [
    vi.spyOn(repo, 'writeOwnWorkout'), vi.spyOn(repo, 'saveWorkout'), vi.spyOn(repo, 'deleteWorkout'),
    vi.spyOn(repo, 'saveExercise'), vi.spyOn(repo, 'replaceAllForTests'), vi.spyOn(repo, 'applySyncResult'),
  ];
  const cleanFinished = () => finished('w', '2026-11-05', [set('a', 'bench', 80, 5), set('b', 'bench', 82.5, 3)]);

  it('edit_leaveWithoutChanges_writesNothing_andKeepsUpdatedAt', async () => {
    await withExercises();
    await repo.saveWorkout(cleanFinished());
    const original = (await stored('w'))!;
    const spies = spyWrites();
    repoNow = new Date('2026-11-18T10:00:00.000Z');
    const c = await ready({ workoutId: 'w' });
    await c.leave();
    expect(c.getState()).toMatchObject({ status: 'closed', closedReason: 'left' });
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    expect(await stored('w')).toEqual(original);
    expect(original.updatedAt).toBe(NOW_ISO);
  });

  it('edit_leaveAfterNoopToggle_writesNothing', async () => {
    await withExercises();
    await repo.saveWorkout(cleanFinished());
    const original = (await stored('w'))!;
    const spies = spyWrites();
    repoNow = new Date('2026-11-18T10:00:00.000Z');
    const c = await ready({ workoutId: 'w' });
    c.toggleDone('a'); c.toggleDone('a'); // untick and tick again: net zero
    c.updateSet('b', { weightKg: 90 }); c.updateSet('b', { weightKg: 82.5 });
    await c.idle();
    await c.leave();
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    expect(await stored('w')).toEqual(original);
  });

  const untidy = () => finished('w', '2026-11-05', [set('a', 'bench', 80, 5), set('u', 'bench', 80, 5, false)], { exerciseOrder: ['bench', 'dips'] });

  it('edit_viewUntidyWorkout_leaveWritesNothing_updatedAtUnchanged', async () => {
    await withExercises();
    await repo.saveWorkout(untidy());
    const original = (await stored('w'))!;
    const spies = spyWrites();
    repoNow = new Date('2026-11-18T10:00:00.000Z');
    const viaLeave = await ready({ workoutId: 'w' });
    await viaLeave.leave();
    const viaFinish = await ready({ workoutId: 'w' });
    await viaFinish.finish();
    const viaDispose = await ready({ workoutId: 'w' });
    viaDispose.leaveOnDispose = true;
    viaDispose.dispose();
    await viaDispose.idle();
    for (const c of [viaLeave, viaFinish]) expect(c.getState()).toMatchObject({ status: 'closed', closedReason: 'left' });
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    expect(await stored('w')).toEqual(original);
  });

  it('edit_touchThenLeave_cleansUntidyWorkout', async () => {
    await withExercises();
    await repo.saveWorkout(untidy());
    const original = (await stored('w'))!;
    repoNow = new Date('2026-11-18T10:00:00.000Z');
    const c = await ready({ workoutId: 'w' });
    c.updateSet('a', { reps: 6 });
    await c.leave();
    const s = (await stored('w'))!;
    expect(s.sets).toEqual([set('a', 'bench', 80, 6)]);
    expect(s.exerciseOrder).toEqual(['bench']);
    expect([s.date, s.startedAt, s.finishedAt]).toEqual([original.date, original.startedAt, original.finishedAt]);
    expect(s.updatedAt).toBe('2026-11-18T10:00:00.000Z');
  });

  it('edit_viewUntidyWorkoutWithNoDoneSets_leaveDoesNotDelete', async () => {
    await withExercises();
    await repo.saveWorkout(finished('w', '2026-11-05', [set('u', 'bench', 80, 5, false)]));
    const original = (await stored('w'))!;
    const spies = spyWrites();
    const c = await ready({ workoutId: 'w' });
    await c.leave();
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    expect(await stored('w')).toEqual(original);
    expect(await new Promise(r => { const off = repo.observeTombstones(t => { off(); r(t); }); })).toEqual([]);
  });

  it('edit_netZeroToggle_leaveWritesNothing', async () => {
    await withExercises();
    await repo.saveWorkout(cleanFinished());
    const original = (await stored('w'))!;
    const spies = spyWrites();
    const c = await ready({ workoutId: 'w' });
    c.toggleDone('a'); c.toggleDone('a');
    await c.leave();
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    expect(await stored('w')).toEqual(original);
  });

  it('edit_leaveWithCleanupNeeded_stillWrites', async () => {
    await seedEdit(); // has an undone set
    repoNow = new Date('2026-11-18T10:00:00.000Z');
    const write = vi.spyOn(repo, 'writeOwnWorkout');
    const c = await ready({ workoutId: 'w' });
    c.toggleDone('b'); c.toggleDone('b'); // touched
    await c.leave();
    expect(write).toHaveBeenCalledTimes(1);
    const s = (await stored('w'))!;
    expect(s.sets).toEqual([set('a', 'bench', 80, 5)]);
    expect(s.updatedAt).toBe('2026-11-18T10:00:00.000Z');
  });

  it('edit_staleCopyOnThisDevice_doesNotOverwriteNewerSyncedEdit', async () => {
    await withExercises();
    await repo.saveWorkout(cleanFinished());
    const c = await ready({ workoutId: 'w' });
    // after loading, a sync (other connection) stores a newer edit of the same workout
    const synced = new FitnessRepository(open(), () => new Date('2026-11-18T10:00:00.000Z'));
    await synced.saveWorkout({ ...cleanFinished(), sets: [set('a', 'bench', 85, 5)] });
    const newer = (await stored('w'))!;
    const write = vi.spyOn(repo, 'writeOwnWorkout');
    await c.leave();
    expect(write).not.toHaveBeenCalled();
    expect(await stored('w')).toEqual(newer);
  });

  it('editMode_staleScreen_doesNotOverwriteSyncedEdit', async () => {
    await withExercises();
    await repo.saveWorkout(cleanFinished());
    const c = await ready({ workoutId: 'w' }); // edit screen open
    // a sync (other connection, as the sync service does it) applies a newer edit made on another device
    const syncRepo = new FitnessRepository(open(), () => NOW);
    const snapshot = await syncRepo.syncSnapshot();
    const remote = { ...cleanFinished(), sets: [set('a', 'bench', 85, 5)], updatedAt: '2026-11-12T10:30:00.000Z' }; // newer than the local copy
    await syncRepo.applySyncResult(snapshot, { ...snapshot, workouts: [remote] });
    const synced = (await stored('w'))!;
    expect(synced).toEqual(remote);
    const write = vi.spyOn(repo, 'writeOwnWorkout');
    c.addSet('bench'); // the next keystroke of the stale screen
    await c.idle();
    expect(await write.mock.results[0].value).toEqual({ status: 'mismatch', reason: 'stamp' });
    expect(c.getState()).toMatchObject({
      status: 'closed', closedReason: 'external',
      saveError: 'Dieses Training wurde in einem anderen Tab oder durch den Abgleich geändert. Bitte neu öffnen.',
    });
    await c.leave(); // leaving/cleanup writes nothing either
    c.dispose();
    await c.idle();
    expect(write).toHaveBeenCalledTimes(1);
    expect(await stored('w')).toEqual(synced);
  });

  it('edit_deletedElsewhere_isNotResurrected', async () => {
    await seedEdit();
    const c = await ready({ workoutId: 'w' });
    await repo.deleteWorkout('w'); // e.g. sync applied a remote deletion
    c.addSet('bench');
    await c.idle();
    expect(c.getState().closedReason).toBe('external');
    expect(await stored('w')).toBeUndefined();
  });
});

describe('state', () => {
  it('state_isImmutable_newObjectPerChange_andSubscribeNotifies', async () => {
    await withExercises();
    const c = make();
    expect(c.getState()).toMatchObject({ status: 'loading', mode: 'live', workout: null, historyLoaded: false, saveError: null });
    let calls = 0;
    const unsub = c.subscribe(() => calls++);
    await c.init();
    const s1 = c.getState();
    c.addExercise('bench');
    const s2 = c.getState();
    expect(s2).not.toBe(s1);
    expect(s1.workout!.exerciseOrder).toEqual([]);
    expect(calls).toBeGreaterThan(0);
    unsub();
    const n = calls;
    c.addSet('bench');
    expect(calls).toBe(n);
  });

  it('methodsBeforeInit_areNoOps', async () => {
    await withExercises();
    const c = make();
    c.addExercise('bench');
    expect(c.removeExercise('bench')).toBe('removed');
    expect(c.undoDeleteSet()).toBe(false);
    await c.init();
    expect(w(c).exerciseOrder).toEqual([]);
  });
});
