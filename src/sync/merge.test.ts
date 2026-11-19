import { describe, expect, it } from 'vitest';
import { defaultSettings, EPOCH, type Exercise, type Settings, type Tombstone, type Workout } from '../domain/model';
import { mergeSync, type SyncData } from './merge';

const T = (m: number, ms = 0) => new Date(Date.UTC(2026, 10, 18, 10, m, 0, ms)).toISOString();

const ex = (id: string, updatedAt: string, o: Partial<Exercise> = {}): Exercise => ({
  id, name: `n-${id}`, group: 'CHEST', kind: 'WEIGHT_REPS', archived: false, updatedAt, ...o,
});
const wo = (id: string, updatedAt: string, o: Partial<Workout> = {}): Workout => ({
  id, date: '2026-11-18', startedAt: T(0), finishedAt: T(30), exerciseOrder: [], sets: [], quick: null, updatedAt, ...o,
});
const st = (updatedAt: string, minSetsPerDay = 3): Settings => ({ ...defaultSettings(), minSetsPerDay, updatedAt });
const tomb = (kind: Tombstone['kind'], id: string, deletedAt: string): Tombstone => ({ kind, id, deletedAt });
const data = (o: Partial<SyncData> = {}): SyncData => ({
  exercises: [], workouts: [], settings: defaultSettings(), deleted: [], ...o,
});

describe('mergeSync', () => {
  it('unionById', () => {
    const r = mergeSync(
      data({ exercises: [ex('a', T(1))], workouts: [wo('w1', T(1))] }),
      data({ exercises: [ex('b', T(1))], workouts: [wo('w2', T(1))] }),
    );
    expect(r.exercises.map((e) => e.id)).toEqual(['a', 'b']);
    expect(r.workouts.map((w) => w.id)).toEqual(['w1', 'w2']);
  });

  it('newerUpdatedAtWins', () => {
    const a = data({ exercises: [ex('a', '2026-11-18T10:00:00.000Z', { name: 'local' })] });
    const b = data({ exercises: [ex('a', '2026-11-18T09:59:59.999Z', { name: 'remote' })] });
    expect(mergeSync(a, b).exercises[0].name).toBe('local');
    expect(mergeSync(b, a).exercises[0].name).toBe('local');
    // same instant in different formats is a tie -> local
    const x = data({ workouts: [wo('w', '2026-11-18T10:00:00.000Z', { date: 'L' })] });
    const y = data({ workouts: [wo('w', '2026-11-18T12:00:00.000+02:00', { date: 'R' })] });
    expect(mergeSync(x, y).workouts[0].date).toBe('L');
    expect(mergeSync(y, x).workouts[0].date).toBe('R');
    // string order would say "+02:00 ... 11:59" < "...Z"; instants say the later one wins
    const p = data({ workouts: [wo('w', '2026-11-18T11:59:00.000+02:00', { date: 'P' })] });
    const q = data({ workouts: [wo('w', '2026-11-18T10:00:00.000Z', { date: 'Q' })] });
    expect(mergeSync(p, q).workouts[0].date).toBe('Q');
  });

  it('tieKeepsLocal', () => {
    const l = data({ exercises: [ex('a', T(1), { name: 'local' })] });
    const r = data({ exercises: [ex('a', T(1), { name: 'remote' })] });
    expect(mergeSync(l, r).exercises[0].name).toBe('local');
  });

  it('settingsWholeObjectByUpdatedAt', () => {
    const l = data({ settings: st(T(1), 5) });
    const r = data({ settings: st(T(2), 7) });
    expect(mergeSync(l, r).settings).toEqual(r.settings);
    expect(mergeSync(r, l).settings).toEqual(r.settings);
    const tie = mergeSync(data({ settings: st(T(1), 5) }), data({ settings: st(T(1), 7) }));
    expect(tie.settings.minSetsPerDay).toBe(5);
  });

  it('tombstoneRemovesOlderEntry', () => {
    const d = tomb('workout', 'w', T(5));
    const r = mergeSync(data({ workouts: [wo('w', T(1))] }), data({ deleted: [d] }));
    expect(r.workouts).toEqual([]);
    expect(r.deleted).toEqual([d]);
  });

  it('tombstoneEqualTimestampRemovesEntry', () => {
    const d = tomb('exercise', 'a', '2026-11-18T12:00:00.000+02:00');
    const r = mergeSync(data({ exercises: [ex('a', T(0))] }), data({ deleted: [d] }));
    expect(r.exercises).toEqual([]);
    expect(r.deleted).toEqual([d]);
  });

  it('editedAfterTombstone_survives_andTombstoneDropped', () => {
    const e = wo('w', T(9));
    const d = tomb('workout', 'w', T(5));
    for (const [l, r] of [
      [data({ workouts: [e] }), data({ deleted: [d] })],
      [data({ deleted: [d] }), data({ workouts: [e] })],
    ]) {
      const m = mergeSync(l, r);
      expect(m.workouts).toEqual([e]);
      expect(m.deleted).toEqual([]);
    }
  });

  it('deletedOnA_notResurrectedFromBStaleCopy', () => {
    const d = tomb('workout', 'w', T(5));
    const A = data({ deleted: [d] });
    const B = data({ workouts: [wo('w', T(1))] });
    for (const m of [mergeSync(A, B), mergeSync(B, A)]) {
      expect(m.workouts).toEqual([]);
      expect(m.deleted).toEqual([d]);
    }
  });

  it('deleteThenReEditOnOtherDevice_keepsEntry', () => {
    const A = data({ deleted: [tomb('workout', 'w', T(5))] });
    const B = data({ workouts: [wo('w', T(8), { date: 'edited' })] });
    for (const m of [mergeSync(A, B), mergeSync(B, A)]) {
      expect(m.workouts[0].date).toBe('edited');
      expect(m.deleted).toEqual([]);
    }
    // stale tombstone arriving again later does not delete it
    const again = mergeSync(mergeSync(A, B), A);
    expect(again.workouts).toHaveLength(1);
    expect(again.deleted).toEqual([]);
  });

  it('seedDefaultsEpoch_neverOverwriteRemoteRename', () => {
    const fresh = data({ exercises: [ex('s1', EPOCH, { name: 'Bankdrücken' })] });
    const remote = data({ exercises: [ex('s1', T(3), { name: 'Flachbank' })] });
    expect(mergeSync(fresh, remote).exercises[0].name).toBe('Flachbank');
    expect(mergeSync(remote, fresh).exercises[0].name).toBe('Flachbank');
  });

  it('seedExercisesEpoch_loseAgainstRemoteArchive', () => {
    const fresh = data({ exercises: [ex('s1', EPOCH)] });
    const remote = data({ exercises: [ex('s1', T(3), { archived: true })] });
    expect(mergeSync(fresh, remote).exercises[0].archived).toBe(true);
  });

  it('freshDeviceDefaultSettings_loseAgainstRemoteSettings', () => {
    const remote = data({ settings: st(T(4), 9) });
    expect(mergeSync(data(), remote).settings).toEqual(remote.settings);
  });

  it('localTunedSettings_beatOlderRemote', () => {
    const local = data({ settings: st(T(6), 4) });
    expect(mergeSync(local, data({ settings: st(T(2), 9) })).settings).toEqual(local.settings);
    expect(mergeSync(local, data()).settings).toEqual(local.settings);
  });

  it('tombstoneOnlyOnOneSide_keepsPropagating', () => {
    const d = tomb('exercise', 'gone', T(5));
    expect(mergeSync(data({ deleted: [d] }), data()).deleted).toEqual([d]);
    expect(mergeSync(data(), data({ deleted: [d] })).deleted).toEqual([d]);
    const newer = tomb('exercise', 'gone', T(7));
    expect(mergeSync(data({ deleted: [d] }), data({ deleted: [newer] })).deleted).toEqual([newer]);
  });

  it('runningWorkoutsInRemote_areIgnored', () => {
    const running = wo('run', T(1), { finishedAt: null });
    const r = mergeSync(data(), data({ workouts: [running, wo('done', T(1))] }));
    expect(r.workouts.map((w) => w.id)).toEqual(['done']);
    // a running remote copy must not override a finished local one either
    const fin = wo('x', T(1));
    const r2 = mergeSync(data({ workouts: [fin] }), data({ workouts: [wo('x', T(9), { finishedAt: null })] }));
    expect(r2.workouts).toEqual([fin]);
  });

  it('runningWorkoutsInLocal_areIgnored_andNeverOutput', () => {
    const r = mergeSync(data({ workouts: [wo('run', T(1), { finishedAt: null })] }), data());
    expect(r.workouts).toEqual([]);
  });

  it('idempotent_mergeTwiceSameResult', () => {
    const a = data({
      exercises: [ex('a', T(1)), ex('c', T(4))],
      workouts: [wo('w1', T(2)), wo('w3', T(1))],
      settings: st(T(3), 5),
      deleted: [tomb('workout', 'w2', T(6)), tomb('exercise', 'c', T(2))],
    });
    const b = data({
      exercises: [ex('a', T(2)), ex('b', T(1))],
      workouts: [wo('w2', T(1)), wo('w3', T(7))],
      settings: st(T(2), 6),
      deleted: [tomb('workout', 'w3', T(3))],
    });
    const m = mergeSync(a, b);
    expect(mergeSync(m, m)).toEqual(m);
    expect(mergeSync(m, b)).toEqual(m);
    expect(mergeSync(m, a)).toEqual(m);
    expect(mergeSync(b, m)).toEqual(m);
  });

  it('threeDevices_convergeInAnyOrder', () => {
    const A = data({
      exercises: [ex('a', T(1), { name: 'A1' }), ex('s', EPOCH)],
      workouts: [wo('w1', T(5)), wo('w2', T(1))],
      settings: st(T(2), 5),
      deleted: [tomb('workout', 'w3', T(4))],
    });
    const B = data({
      exercises: [ex('a', T(3), { name: 'B1' }), ex('s', T(6), { archived: true })],
      workouts: [wo('w2', T(7)), wo('w3', T(2))],
      settings: st(T(8), 6),
      deleted: [tomb('workout', 'w1', T(9))],
    });
    const C = data({
      exercises: [ex('a', T(2), { name: 'C1' }), ex('d', T(1))],
      workouts: [wo('w3', T(10)), wo('w1', T(3))],
      settings: st(T(4), 7),
      deleted: [tomb('exercise', 'd', T(2)), tomb('workout', 'w2', T(11))],
    });
    const orders: SyncData[][] = [[A, B, C], [A, C, B], [B, A, C], [B, C, A], [C, A, B], [C, B, A]];
    const results = orders.map(([x, y, z]) => mergeSync(mergeSync(x, y), z));
    for (const r of results) expect(r).toEqual(results[0]);
    const alt = mergeSync(A, mergeSync(B, C));
    expect(alt).toEqual(results[0]);
    // spot-check outcome
    expect(results[0].exercises.find((e) => e.id === 'a')?.name).toBe('B1');
    expect(results[0].workouts.map((w) => w.id)).toEqual(['w3']);
    expect(results[0].settings.minSetsPerDay).toBe(6);
  });

  it('inputsAreNotMutated', () => {
    const a = data({
      exercises: [ex('b', T(1)), ex('a', T(1))],
      workouts: [wo('w', T(1)), wo('run', T(1), { finishedAt: null })],
      deleted: [tomb('exercise', 'a', T(2))],
    });
    const b = data({ workouts: [wo('w', T(3))], deleted: [tomb('workout', 'q', T(1))] });
    const sa = structuredClone(a);
    const sb = structuredClone(b);
    const r = mergeSync(a, b);
    expect(a).toEqual(sa);
    expect(b).toEqual(sb);
    expect(r.workouts[0]).not.toBe(b.workouts[0]);
    expect(r.settings).not.toBe(a.settings);
    expect(r.exercises).not.toBe(a.exercises);
  });

  it('outputOrderIsDeterministic', () => {
    const a = data({
      exercises: [ex('c', T(1)), ex('a', T(1))],
      workouts: [wo('z', T(1)), wo('m', T(1))],
      deleted: [tomb('workout', 'a', T(1)), tomb('exercise', 'z', T(1))],
    });
    const b = data({
      exercises: [ex('b', T(1))],
      workouts: [wo('b', T(1))],
      deleted: [tomb('exercise', 'm', T(1))],
    });
    const r = mergeSync(a, b);
    expect(r.exercises.map((e) => e.id)).toEqual(['a', 'b', 'c']);
    expect(r.workouts.map((w) => w.id)).toEqual(['b', 'm', 'z']);
    expect(r.deleted.map((d) => `${d.kind}:${d.id}`)).toEqual(['exercise:m', 'exercise:z', 'workout:a']);
    expect(mergeSync(b, a)).toEqual(r);
  });

  it('exerciseAndWorkoutTombstonesDontCollide', () => {
    const r = mergeSync(
      data({ exercises: [ex('x', T(1))], deleted: [tomb('workout', 'x', T(5))] }),
      data({ workouts: [wo('x', T(1))], deleted: [tomb('exercise', 'y', T(5))] }),
    );
    expect(r.exercises.map((e) => e.id)).toEqual(['x']);
    expect(r.workouts).toEqual([]);
    expect(r.deleted.map((d) => `${d.kind}:${d.id}`)).toEqual(['exercise:y', 'workout:x']);
    // and the reverse: exercise tombstone does not remove workout of same id
    const r2 = mergeSync(
      data({ exercises: [ex('x', T(1))], workouts: [wo('x', T(1))], deleted: [tomb('exercise', 'x', T(5))] }),
      data(),
    );
    expect(r2.exercises).toEqual([]);
    expect(r2.workouts.map((w) => w.id)).toEqual(['x']);
  });

  it('mergeSync_exerciseTombstone_ignoredWhenSurvivingWorkoutReferencesIt', () => {
    const set = { id: 's', exerciseId: 'x', weightKg: 80, reps: 5, done: true };
    // remote deleted exercise x; local has a finished workout that uses x (in its sets) and one that only orders y
    const local = data({
      exercises: [ex('x', T(1)), ex('y', T(1)), ex('z', T(1))],
      workouts: [wo('w-sets', T(2), { exerciseOrder: ['x'], sets: [set] }), wo('w-order', T(2), { exerciseOrder: ['y'] })],
    });
    const remote = data({ deleted: [tomb('exercise', 'x', T(5)), tomb('exercise', 'y', T(5)), tomb('exercise', 'z', T(5))] });
    for (const r of [mergeSync(local, remote), mergeSync(remote, local)]) {
      expect(r.exercises.map((e) => e.id)).toEqual(['x', 'y']); // z had no reference: deleted
      expect(r.deleted).toEqual([tomb('exercise', 'z', T(5))]); // the ignored tombstones are dropped
    }
    // the workout arrives from the other side: same result
    const r2 = mergeSync(data({ exercises: [ex('x', T(1))], deleted: [tomb('exercise', 'x', T(5))] }),
      data({ workouts: [wo('w', T(2), { exerciseOrder: ['x'], sets: [set] })] }));
    expect(r2.exercises.map((e) => e.id)).toEqual(['x']);
    expect(r2.deleted).toEqual([]);
    // a reference from a deleted workout does not count
    const r3 = mergeSync(data({ exercises: [ex('x', T(1))], workouts: [wo('w', T(2), { exerciseOrder: ['x'], sets: [set] })] }),
      data({ deleted: [tomb('exercise', 'x', T(5)), tomb('workout', 'w', T(5))] }));
    expect(r3.exercises).toEqual([]);
    expect(r3.workouts).toEqual([]);
    // a RUNNING workout is not part of the merge (the repository protects it, see applySyncResult)
    const r4 = mergeSync(data({ exercises: [ex('x', T(1))], workouts: [wo('run', T(2), { finishedAt: null, exerciseOrder: ['x'] })] }),
      data({ deleted: [tomb('exercise', 'x', T(5))] }));
    expect(r4.exercises).toEqual([]);
    // idempotent
    const once = mergeSync(local, remote);
    expect(mergeSync(once, once)).toEqual(once);
  });

  it('mergeSync_exerciseTombstone_appliedWhenNoReference', () => {
    const r = mergeSync(
      data({ exercises: [ex('x', T(1)), ex('y', T(1))], workouts: [wo('w', T(2), { exerciseOrder: ['y'] })] }),
      data({ deleted: [tomb('exercise', 'x', T(5))] }),
    );
    expect(r.exercises.map((e) => e.id)).toEqual(['y']);
    expect(r.deleted).toEqual([tomb('exercise', 'x', T(5))]);
    // a WORKOUT tombstone is never kept alive by references
    const r2 = mergeSync(data({ workouts: [wo('w', T(1), { exerciseOrder: ['x'] })] }), data({ deleted: [tomb('workout', 'w', T(5))] }));
    expect(r2.workouts).toEqual([]);
    expect(r2.deleted).toEqual([tomb('workout', 'w', T(5))]);
  });
});

