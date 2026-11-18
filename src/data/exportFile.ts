import { EPOCH, MUSCLE_GROUPS } from '../domain/model';
import type {
  Exercise, ExerciseKind, GroupSettings, IsoInstant, LoggedSet, MuscleGroup,
  QuickEntry, Settings, Tombstone, Workout,
} from '../domain/model';

export interface ExportFile {
  formatVersion: 2;
  exercises: Exercise[];
  workouts: Workout[];
  settings: Settings;
  deleted: Tombstone[];
}

/** Pretty-printed, formatVersion first. The type has no field that could hold a secret. */
export function toJson(f: ExportFile): string {
  const out = {
    formatVersion: 2,
    exercises: f.exercises,
    workouts: f.workouts,
    settings: f.settings,
    deleted: f.deleted,
  };
  return JSON.stringify(out, null, 2);
}

export type ParseResult = { ok: true; file: ExportFile } | { ok: false; error: string };

class ParseError extends Error {}
const fail = (msg: string): never => {
  throw new ParseError(msg);
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function short(v: unknown): string {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  const t = s === undefined ? String(v) : s;
  return t.length > 40 ? `${t.slice(0, 40)}...` : t;
}

function obj(v: unknown, path: string): Obj {
  return isObj(v) ? v : fail(`${path}: Objekt erwartet`);
}
function arr(v: unknown, path: string): unknown[] {
  return Array.isArray(v) ? v : fail(`${path}: Liste erwartet`);
}
function str(v: unknown, path: string): string {
  return typeof v === 'string' ? v : fail(`${path}: Text erwartet`);
}
function id(v: unknown, path: string): string {
  return typeof v === 'string' && v.length > 0 ? v : fail(`${path}: nicht leere id erwartet`);
}
function bool(v: unknown, path: string): boolean {
  return typeof v === 'boolean' ? v : fail(`${path}: true/false erwartet`);
}
function int0(v: unknown, path: string): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0
    ? v
    : fail(`${path}: ganze Zahl >= 0 erwartet`);
}
function instant(v: unknown, path: string): string {
  if (typeof v !== 'string' || !Number.isFinite(Date.parse(v))) {
    return fail(`${path}: ungültiger Zeitpunkt (${short(v)})`);
  }
  return v;
}
function localDate(v: unknown, path: string): string {
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const [y, m, d] = v.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (y >= 1 && dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) return v;
  }
  return fail(`${path}: ungültiges Datum (${short(v)})`);
}
function group(v: unknown, path: string): MuscleGroup {
  return (MUSCLE_GROUPS as readonly unknown[]).includes(v)
    ? (v as MuscleGroup)
    : fail(`${path}: unbekannte Muskelgruppe (${short(v)})`);
}
function kind(v: unknown, path: string): ExerciseKind {
  return v === 'WEIGHT_REPS' || v === 'REPS_ONLY' ? v : fail(`${path}: unbekannte Art (${short(v)})`);
}
function stamp(o: Obj, path: string, v1: boolean): IsoInstant {
  return v1 ? EPOCH : instant(o.updatedAt, `${path}.updatedAt`);
}

function exercise(v: unknown, path: string, v1: boolean): Exercise {
  const o = obj(v, path);
  return {
    id: id(o.id, `${path}.id`),
    name: str(o.name, `${path}.name`),
    group: group(o.group, `${path}.group`),
    kind: kind(o.kind, `${path}.kind`),
    archived: bool(o.archived, `${path}.archived`),
    updatedAt: stamp(o, path, v1),
  };
}

function loggedSet(v: unknown, path: string): LoggedSet {
  const o = obj(v, path);
  const w = o.weightKg;
  if (w !== null && !(typeof w === 'number' && Number.isFinite(w) && w >= 0)) {
    fail(`${path}.weightKg: Zahl >= 0 oder null erwartet`);
  }
  return {
    id: id(o.id, `${path}.id`),
    exerciseId: id(o.exerciseId, `${path}.exerciseId`),
    weightKg: w as number | null,
    reps: int0(o.reps, `${path}.reps`),
    done: bool(o.done, `${path}.done`),
  };
}

function quickEntry(v: unknown, path: string): QuickEntry | null {
  if (v === null) return null;
  const o = obj(v, path);
  const note = o.note === undefined ? null : o.note;
  if (note !== null && typeof note !== 'string') fail(`${path}.note: Text oder null erwartet`);
  return {
    groups: arr(o.groups, `${path}.groups`).map((g, i) => group(g, `${path}.groups[${i}] group`)),
    note: note as string | null,
  };
}

function workout(v: unknown, path: string, v1: boolean): Workout {
  const o = obj(v, path);
  return {
    id: id(o.id, `${path}.id`),
    date: localDate(o.date, `${path}.date`),
    startedAt: instant(o.startedAt, `${path}.startedAt`),
    finishedAt: o.finishedAt === null || o.finishedAt === undefined ? null : instant(o.finishedAt, `${path}.finishedAt`),
    exerciseOrder: arr(o.exerciseOrder, `${path}.exerciseOrder`).map((e, i) => id(e, `${path}.exerciseOrder[${i}]`)),
    sets: arr(o.sets, `${path}.sets`).map((s, i) => loggedSet(s, `${path}.sets[${i}]`)),
    quick: quickEntry(o.quick === undefined ? null : o.quick, `${path}.quick`),
    updatedAt: stamp(o, path, v1),
  };
}

function settings(v: unknown, v1: boolean): Settings {
  const o = obj(v, 'settings');
  const g = obj(o.groups, 'settings.groups');
  for (const k of Object.keys(g)) group(k, `settings.groups.${k} group`);
  const groups = {} as Record<MuscleGroup, GroupSettings>;
  for (const mg of MUSCLE_GROUPS) {
    const gs = obj(g[mg], `settings.groups.${mg}`);
    groups[mg] = {
      goalPerWeek: int0(gs.goalPerWeek, `settings.groups.${mg}.goalPerWeek`),
      minPauseDays: int0(gs.minPauseDays, `settings.groups.${mg}.minPauseDays`),
    };
  }
  return {
    groups,
    minSetsPerDay: int0(o.minSetsPerDay, 'settings.minSetsPerDay'),
    minRestDaysPerWeek: int0(o.minRestDaysPerWeek, 'settings.minRestDaysPerWeek'),
    updatedAt: stamp(o, 'settings', v1),
  };
}

function tombstone(v: unknown, path: string): Tombstone {
  const o = obj(v, path);
  const k = o.kind;
  if (k !== 'workout' && k !== 'exercise') fail(`${path}.kind: unbekannte Art (${short(k)})`);
  return { kind: k as Tombstone['kind'], id: id(o.id, `${path}.id`), deletedAt: instant(o.deletedAt, `${path}.deletedAt`) };
}

/** Never throws. The format version is checked before the rest is validated. */
export function parseExport(json: string): ParseResult {
  try {
    let root: unknown;
    try {
      root = JSON.parse(json);
    } catch {
      return { ok: false, error: 'Keine gültige JSON-Datei' };
    }
    if (!isObj(root)) return { ok: false, error: 'Ungültige Exportdatei: Objekt erwartet' };
    const version = root.formatVersion;
    if (typeof version !== 'number') return { ok: false, error: 'Keine formatVersion in der Datei' };
    if (version !== 1 && version !== 2) {
      return { ok: false, error: `Nicht unterstützte formatVersion ${version} (erwartet 1 oder 2)` };
    }
    const v1 = version === 1;
    const file: ExportFile = {
      formatVersion: 2,
      exercises: arr(root.exercises, 'exercises').map((e, i) => exercise(e, `exercises[${i}]`, v1)),
      workouts: arr(root.workouts, 'workouts')
        .map((w, i) => workout(w, `workouts[${i}]`, v1))
        .filter((w) => w.finishedAt !== null),
      settings: settings(root.settings, v1),
      deleted: v1 ? [] : arr(root.deleted, 'deleted').map((t, i) => tombstone(t, `deleted[${i}]`)),
    };
    return { ok: true, file };
  } catch (e) {
    return { ok: false, error: e instanceof ParseError ? e.message : 'Ungültige Exportdatei' };
  }
}

function firstWins<T>(items: T[], key: (t: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const it of items) {
    const k = key(it);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(it);
    }
  }
  return out;
}

export function dedupeById(f: ExportFile): { file: ExportFile; dropped: number } {
  const exercises = firstWins(f.exercises, (e) => e.id);
  const workouts = firstWins(f.workouts, (w) => w.id);
  const deleted = firstWins(f.deleted, (t) => `${t.kind}:${t.id}`);
  const dropped =
    f.exercises.length - exercises.length + (f.workouts.length - workouts.length) + (f.deleted.length - deleted.length);
  return { file: { ...f, exercises, workouts, deleted }, dropped };
}

export interface ImportPlan { newExercises: number; newWorkouts: number; conflictingIds: number }

export function planImport(existing: ExportFile, incoming: ExportFile): ImportPlan {
  const exIds = new Set(existing.exercises.map((e) => e.id));
  const woIds = new Set(existing.workouts.map((w) => w.id));
  const newExercises = incoming.exercises.filter((e) => !exIds.has(e.id)).length;
  const newWorkouts = incoming.workouts.filter((w) => !woIds.has(w.id)).length;
  const conflictingIds = incoming.exercises.length - newExercises + (incoming.workouts.length - newWorkouts);
  return { newExercises, newWorkouts, conflictingIds };
}

/** Existing entries win on the same id; incoming tombstones never delete anything. */
export function mergeImport(existing: ExportFile, incoming: ExportFile): ExportFile {
  const exIds = new Set(existing.exercises.map((e) => e.id));
  const woIds = new Set(existing.workouts.map((w) => w.id));
  const exercises = [...existing.exercises, ...incoming.exercises.filter((e) => !exIds.has(e.id))];
  const workouts = [...existing.workouts, ...incoming.workouts.filter((w) => !woIds.has(w.id))];
  const live = new Set([
    ...exercises.map((e) => `exercise:${e.id}`),
    ...workouts.map((w) => `workout:${w.id}`),
  ]);
  const deleted = firstWins(
    [...existing.deleted, ...incoming.deleted.filter((t) => !live.has(`${t.kind}:${t.id}`))],
    (t) => `${t.kind}:${t.id}`,
  );
  return { formatVersion: 2, exercises, workouts, settings: existing.settings, deleted };
}

/** Incoming data replaces local data; local entries missing in the import become tombstones. */
export function replaceImport(existing: ExportFile, incoming: ExportFile, nowIso: IsoInstant): ExportFile {
  const exercises = incoming.exercises.map((e) => ({ ...e, updatedAt: nowIso }));
  const workouts = incoming.workouts.map((w) => ({ ...w, updatedAt: nowIso }));
  const exIds = new Set(exercises.map((e) => e.id));
  const woIds = new Set(workouts.map((w) => w.id));
  const newTombstones: Tombstone[] = [
    ...existing.exercises.filter((e) => !exIds.has(e.id)).map((e) => ({ kind: 'exercise' as const, id: e.id, deletedAt: nowIso })),
    ...existing.workouts.filter((w) => !woIds.has(w.id)).map((w) => ({ kind: 'workout' as const, id: w.id, deletedAt: nowIso })),
  ];
  const kept = existing.deleted.filter((t) => !(t.kind === 'exercise' ? exIds : woIds).has(t.id));
  const deleted = firstWins([...kept, ...newTombstones], (t) => `${t.kind}:${t.id}`);
  return { formatVersion: 2, exercises, workouts, settings: { ...incoming.settings, updatedAt: nowIso }, deleted };
}
