import { describe, expect, it } from 'vitest';
import { EPOCH, MUSCLE_GROUPS, defaultSettings } from '../domain/model';
import type { Exercise, Settings, Workout } from '../domain/model';
import {
  dedupeById, mergeImport, parseExport, planImport, planReplace, replaceImport, toJson,
} from './exportFile';
import type { ExportFile } from './exportFile';
import { mergeSync } from '../sync/merge';

const NOW = '2026-12-01T00:00:00.000Z';
const T = '2026-11-10T17:00:00.000Z';
const bench: Exercise = { id: 'e1', name: 'Bankdrücken', group: 'CHEST', kind: 'WEIGHT_REPS', archived: false, updatedAt: T };
const pushups: Exercise = { id: 'e2', name: 'Liegestütze', group: 'CHEST', kind: 'REPS_ONLY', archived: true, updatedAt: T };
const full: Workout = {
  id: 'w1', date: '2026-11-10', startedAt: T, finishedAt: '2026-11-10T18:00:00.000Z',
  exerciseOrder: ['e1', 'e2'],
  sets: [
    { id: 's1', exerciseId: 'e1', weightKg: 80.5, reps: 8, done: true },
    { id: 's2', exerciseId: 'e2', weightKg: null, reps: 20, done: false },
  ],
  quick: null, updatedAt: T,
};
const quick: Workout = {
  id: 'w2', date: '2026-11-09', startedAt: '2026-11-09T10:00:00.000Z', finishedAt: '2026-11-09T10:30:00.000Z',
  exerciseOrder: [], sets: [], quick: { groups: ['BACK', 'BICEPS'], note: 'Klimmzüge im Park' }, updatedAt: T,
};
const groups = {} as Settings['groups'];
for (const g of MUSCLE_GROUPS) groups[g] = { goalPerWeek: 3, minPauseDays: 2 };
const settings: Settings = { groups, minSetsPerDay: 5, minRestDaysPerWeek: 2, updatedAt: T };

function file(p: Partial<ExportFile> = {}): ExportFile {
  return {
    formatVersion: 2, exercises: [bench, pushups], workouts: [full, quick], settings,
    deleted: [{ kind: 'workout', id: 'w9', deletedAt: T }], ...p,
  };
}
function ok(json: string): ExportFile {
  const r = parseExport(json);
  if (!r.ok) throw new Error(r.error);
  return r.file;
}
function err(json: string): string {
  const r = parseExport(json);
  if (r.ok) throw new Error('expected failure');
  return r.error;
}
function mutate(fn: (o: any) => void): string {
  const o = JSON.parse(toJson(file()));
  fn(o);
  return JSON.stringify(o);
}

describe('exportFile', () => {
  it('roundTrip_keepsEverything', () => {
    const f = file();
    expect(ok(toJson(f))).toEqual(f);
  });

  it('roundTrip_isStable', () => {
    const j = toJson(file());
    expect(toJson(ok(j))).toBe(j);
  });

  it('json_containsFormatVersion', () => {
    const j = toJson(file());
    expect(j).toContain('"formatVersion": 2');
    expect(j.indexOf('formatVersion')).toBeLessThan(j.indexOf('exercises'));
    expect(j).toContain('\n  "exercises"');
  });

  it('unknownFormatVersion_isRejected', () => {
    expect(err(toJson(file()).replace('"formatVersion": 2', '"formatVersion": 99'))).toContain('99');
    expect(err('{"formatVersion": 99, "exercises": "kaputt", "workouts": 5}')).toContain('99');
  });

  it('malformedJson_returnsFailure_doesNotThrow', () => {
    for (const s of ['{ not json', '', '[]', '"x"', 'null', '42', '{"exercises": []}']) {
      expect(parseExport(s).ok).toBe(false);
    }
  });

  it('unknownEnumValue_returnsFailure', () => {
    expect(err(mutate((o) => { o.exercises[1].kind = 'TIMED'; }))).toContain('kind');
    expect(err(mutate((o) => { o.exercises[0].group = 'FOREARMS'; }))).toContain('group');
    expect(err(mutate((o) => { o.settings.groups.FOREARMS = o.settings.groups.CALVES; delete o.settings.groups.CALVES; })))
      .toContain('FOREARMS');
    expect(err(mutate((o) => { o.workouts[1].quick.groups = ['FOREARMS']; }))).toContain('group');
  });

  it('planImport_countsConflicts', () => {
    const existing = file({ exercises: [bench], workouts: [full] });
    const incoming = file();
    expect(planImport(existing, incoming)).toEqual({ newExercises: 1, newWorkouts: 1, conflictingIds: 2 });
  });

  it('merge_keepsExisting', () => {
    const existing = file({ exercises: [bench], workouts: [full], settings: defaultSettings(), deleted: [] });
    const incoming = file({
      exercises: [{ ...bench, name: 'Anders' }, pushups],
      workouts: [{ ...full, finishedAt: '2026-11-10T19:00:00.000Z' }, quick],
    });
    const m = mergeImport(existing, incoming, NOW);
    expect(m.exercises).toEqual([bench, pushups]);
    expect(m.workouts).toEqual([full, quick]);
    expect(m.settings).toEqual(defaultSettings());
  });

  it('merge_neverRemovesExistingEntries', () => {
    const existing = file({ deleted: [] });
    const incoming = file({
      exercises: [], workouts: [],
      deleted: [{ kind: 'workout', id: 'w1', deletedAt: T }, { kind: 'exercise', id: 'e1', deletedAt: T }],
    });
    const m = mergeImport(existing, incoming, NOW);
    expect(m.exercises).toEqual(existing.exercises);
    expect(m.workouts).toEqual(existing.workouts);
  });

  it('v1File_isAccepted_withEpochUpdatedAt', () => {
    const v1 = {
      formatVersion: 1,
      exercises: [{ id: 'e1', name: 'A', group: 'CHEST', kind: 'WEIGHT_REPS', archived: false }],
      workouts: [{
        id: 'w1', date: '2026-11-10', startedAt: T, finishedAt: T, exerciseOrder: ['e1'],
        sets: [{ id: 's1', exerciseId: 'e1', weightKg: 50, reps: 5, done: true }], quick: null,
      }],
      settings: {
        groups: Object.fromEntries(MUSCLE_GROUPS.map((g) => [g, { goalPerWeek: 2, minPauseDays: 1 }])),
        minSetsPerDay: 3, minRestDaysPerWeek: 1,
      },
    };
    const f = ok(JSON.stringify(v1));
    expect(f.formatVersion).toBe(2);
    expect(f.exercises[0].updatedAt).toBe(EPOCH);
    expect(f.workouts[0].updatedAt).toBe(EPOCH);
    expect(f.settings.updatedAt).toBe(EPOCH);
    expect(f.deleted).toEqual([]);
  });

  it('importDropsRunningWorkouts', () => {
    const running: Workout = { ...full, id: 'w3', finishedAt: null };
    const f = ok(toJson(file({ workouts: [full, running, quick] })));
    expect(f.workouts.map((w) => w.id)).toEqual(['w1', 'w2']);
  });

  it('invalidDate_isRejected', () => {
    for (const d of ['2026-13-45', 'abc', '2026-02-30', '2026-1-1']) {
      expect(err(mutate((o) => { o.workouts[0].date = d; }))).toContain('date');
    }
  });

  it('invalidInstant_isRejected', () => {
    expect(err(mutate((o) => { o.workouts[0].startedAt = 'gestern'; }))).toContain('startedAt');
    expect(err(mutate((o) => { o.exercises[0].updatedAt = 5; }))).toContain('updatedAt');
    expect(err(mutate((o) => { o.deleted[0].deletedAt = 'x'; }))).toContain('deletedAt');
  });

  it('negativeOrNonFiniteWeight_isRejected', () => {
    expect(err(mutate((o) => { o.workouts[0].sets[0].weightKg = -1; }))).toContain('weightKg');
    expect(err(mutate((o) => { o.workouts[0].sets[0].weightKg = '5'; }))).toContain('weightKg');
    expect(err(toJson(file()).replace('80.5', '1e999'))).toContain('weightKg');
    expect(err(mutate((o) => { o.workouts[0].sets[0].reps = 1.5; }))).toContain('reps');
    expect(err(mutate((o) => { o.workouts[0].sets[0].done = 'ja'; }))).toContain('done');
    expect(err(mutate((o) => { o.workouts[0].id = ''; }))).toContain('id');
  });

  it('dedupe_firstWins_andCountsDropped', () => {
    const f = file({
      exercises: [bench, { ...bench, name: 'X' }, pushups],
      workouts: [full, { ...full, date: '2026-01-01' }, quick, quick],
      deleted: [
        { kind: 'workout', id: 'a', deletedAt: T },
        { kind: 'workout', id: 'a', deletedAt: EPOCH },
        { kind: 'exercise', id: 'a', deletedAt: T },
      ],
    });
    const { file: d, dropped } = dedupeById(f);
    expect(dropped).toBe(4);
    expect(d.exercises).toEqual([bench, pushups]);
    expect(d.workouts).toEqual([full, quick]);
    expect(d.deleted).toHaveLength(2);
    expect(d.deleted[0].deletedAt).toBe(T);
  });

  it('replace_createsTombstonesForMissingLocalEntries', () => {
    const existing = file({ deleted: [] });
    const incoming = file({ exercises: [bench], workouts: [full], deleted: [] });
    const r = replaceImport(existing, incoming, NOW);
    expect(r.exercises.map((e) => e.id)).toEqual(['e1']);
    expect(r.workouts.map((w) => w.id)).toEqual(['w1']);
    expect(r.deleted).toContainEqual({ kind: 'exercise', id: 'e2', deletedAt: NOW });
    expect(r.deleted).toContainEqual({ kind: 'workout', id: 'w2', deletedAt: NOW });
  });

  it('replace_stampsImportedEntriesWithNow', () => {
    const r = replaceImport(file({ deleted: [] }), file({ deleted: [] }), NOW);
    expect(r.exercises.every((e) => e.updatedAt === NOW)).toBe(true);
    expect(r.workouts.every((w) => w.updatedAt === NOW)).toBe(true);
    expect(r.settings.updatedAt).toBe(NOW);
    expect(r.settings.minSetsPerDay).toBe(5);
  });

  it('replace_dropsTombstonesForReimportedIds', () => {
    const existing = file({
      exercises: [], workouts: [],
      deleted: [
        { kind: 'workout', id: 'w1', deletedAt: T },
        { kind: 'workout', id: 'w77', deletedAt: T },
      ],
    });
    const incoming = file({ deleted: [] });
    const r = replaceImport(existing, incoming, NOW);
    expect(r.deleted).toEqual([{ kind: 'workout', id: 'w77', deletedAt: T }]);
  });

  it('export_neverContainsSecrets', () => {
    const t = toJson(file()).toLowerCase();
    for (const w of ['token', 'secret', 'password']) expect(t).not.toContain(w);
  });

  it('merge_resurrectsEntryWithExistingTombstone_dropsTombstone_andRestamps', () => {
    const existing = file({
      exercises: [], workouts: [],
      deleted: [{ kind: 'workout', id: 'w1', deletedAt: T }, { kind: 'exercise', id: 'e1', deletedAt: T }],
    });
    const incoming = file({ deleted: [] });
    const m = mergeImport(existing, incoming, NOW);
    expect(m.workouts.find((w) => w.id === 'w1')?.updatedAt).toBe(NOW);
    expect(m.exercises.find((e) => e.id === 'e1')?.updatedAt).toBe(NOW);
    expect(m.workouts.find((w) => w.id === 'w2')?.updatedAt).toBe(T);
    expect(m.exercises.find((e) => e.id === 'e2')?.updatedAt).toBe(T);
    expect(m.deleted.some((t) => t.id === 'w1' || t.id === 'e1')).toBe(false);
  });

  it('merge_leavesNoIdBothLiveAndTombstoned', () => {
    const tombs = (...ids: string[]) => ids.map((id) => ({ kind: 'workout' as const, id, deletedAt: T }));
    const cases: [ExportFile, ExportFile][] = [
      [file({ workouts: [full], deleted: tombs('w2', 'w1') }), file({ deleted: tombs('w1', 'w2') })],
      [file({ workouts: [], deleted: tombs('w1') }), file({ workouts: [full, quick], deleted: tombs('w2') })],
      [file({ deleted: [] }), file({ deleted: tombs('w1', 'w2') })],
    ];
    for (const [ex, inc] of cases) {
      const m = mergeImport(ex, inc, NOW);
      for (const t of m.deleted) {
        const list = t.kind === 'workout' ? m.workouts : m.exercises;
        expect(list.some((x) => x.id === t.id)).toBe(false);
      }
    }
  });

  it('merge_incomingTombstoneForLiveExistingEntry_isIgnored', () => {
    const existing = file({ deleted: [] });
    const incoming = file({ exercises: [], workouts: [], deleted: [{ kind: 'workout', id: 'w1', deletedAt: T }] });
    const m = mergeImport(existing, incoming, NOW);
    expect(m.workouts.map((w) => w.id)).toEqual(['w1', 'w2']);
    expect(m.deleted).toEqual([]);
  });

  it('merge_dedupesIncomingDuplicates', () => {
    const incoming = file({ exercises: [bench, { ...bench, name: 'X' }], workouts: [full, { ...full, date: '2026-01-01' }] });
    const m = mergeImport(file({ exercises: [], workouts: [], deleted: [] }), incoming, NOW);
    expect(m.exercises).toEqual([bench]);
    expect(m.workouts).toEqual([full]);
  });

  it('replace_dedupesIncomingDuplicates', () => {
    const incoming = file({ exercises: [bench, { ...bench, name: 'X' }], workouts: [full, full], deleted: [] });
    const r = replaceImport(file({ deleted: [] }), incoming, NOW);
    expect(r.exercises).toHaveLength(1);
    expect(r.exercises[0].name).toBe('Bankdrücken');
    expect(r.workouts).toHaveLength(1);
  });

  it('parse_rejectsDuplicateSetIdsInWorkout', () => {
    const e = err(mutate((o) => { o.workouts[0].sets[1].id = 's1'; }));
    expect(e).toContain('w1');
    expect(e).toContain('doppelte');
  });

  it('parse_normalisesDuplicateExerciseOrder', () => {
    const f = ok(mutate((o) => { o.workouts[0].exerciseOrder = ['e2', 'e1', 'e2', 'e1']; }));
    expect(f.workouts[0].exerciseOrder).toEqual(['e2', 'e1']);
  });

  it('planReplace_countsRemovalsAndAdditions', () => {
    const existing = file({ exercises: [bench], workouts: [full] });
    const incoming = file({ exercises: [bench, pushups, pushups], workouts: [quick] });
    expect(planReplace(existing, incoming)).toEqual({
      removeExercises: 0, removeWorkouts: 1, addExercises: 1, addWorkouts: 1,
    });
  });

  it('planReplace_partialExport_showsLargeRemovalCount', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ ...full, id: `m${i}` }));
    const p = planReplace(file({ workouts: many }), file({ workouts: [many[0]] }));
    expect(p.removeWorkouts).toBe(49);
    expect(p.addWorkouts).toBe(0);
  });

  it('parse_v1MissingSettingsGroup_isRejected', () => {
    const v1 = {
      formatVersion: 1, exercises: [], workouts: [],
      settings: {
        groups: Object.fromEntries(MUSCLE_GROUPS.filter((g) => g !== 'ABS').map((g) => [g, { goalPerWeek: 2, minPauseDays: 1 }])),
        minSetsPerDay: 3, minRestDaysPerWeek: 1,
      },
    };
    expect(err(JSON.stringify(v1))).toContain('ABS');
  });
});

describe('replace keeps exercises of the running workout', () => {
  const keep = new Set(['e1']);
  const incoming = file({ exercises: [pushups], workouts: [], deleted: [{ kind: 'exercise', id: 'e1', deletedAt: T }] });
  it('replaceImport_keepsExercisesUsedByRunningWorkout', () => {
    const r = replaceImport(file({ exercises: [bench], workouts: [] }), incoming, NOW, { keepExerciseIds: keep });
    expect(r.exercises.find((e) => e.id === 'e1')).toEqual(bench); // stored copy, not re-stamped
    expect(r.exercises.find((e) => e.id === 'e2')!.updatedAt).toBe(NOW);
    expect(r.deleted.some((t) => t.kind === 'exercise' && t.id === 'e1')).toBe(false);
    // without the keep set it would be tombstoned
    const plain = replaceImport(file({ exercises: [bench], workouts: [] }), incoming, NOW);
    expect(plain.exercises.map((e) => e.id)).toEqual(['e2']);
    expect(plain.deleted.some((t) => t.kind === 'exercise' && t.id === 'e1')).toBe(true);
  });
  it('planReplace_excludesKeptExercisesFromRemoveCount', () => {
    const existing = file({ exercises: [bench, pushups], workouts: [] });
    const inc = file({ exercises: [], workouts: [] });
    expect(planReplace(existing, inc).removeExercises).toBe(2);
    expect(planReplace(existing, inc, { keepExerciseIds: keep }).removeExercises).toBe(1);
  });
  it('parseExport_bom', () => {
    expect(parseExport('\uFEFF' + toJson(file())).ok).toBe(true);
  });
  it('import_replace_syncDoesNotDeleteKeptExercises', () => {
    const local = replaceImport(file({ exercises: [bench], workouts: [] }), file({ exercises: [pushups], workouts: [] }), NOW, { keepExerciseIds: keep });
    const remote = { exercises: [bench], workouts: [], settings, deleted: [] };
    const merged = mergeSync(local, remote);
    expect(merged.exercises.map((e) => e.id).sort()).toEqual(['e1', 'e2']);
    expect(local.deleted.filter((t) => t.kind === 'exercise')).toEqual([]);
  });
});
