import { liveQuery } from 'dexie';
import {
  defaultSettings, EPOCH, MUSCLE_GROUPS,
  type Exercise, type ExerciseKind, type GroupSettings, type MuscleGroup, type Settings, type Tombstone, type Workout,
} from '../domain/model';
import { starterExercises } from '../domain/starterExercises';
import type { SyncData } from '../sync/merge';
import type { ExportFile } from './exportFile';
import type { FitnessDb, SettingsRow } from './db';

const isGroup = (g: unknown): g is MuscleGroup => typeof g === 'string' && (MUSCLE_GROUPS as readonly string[]).includes(g);
const isKind = (k: unknown): k is ExerciseKind => k === 'WEIGHT_REPS' || k === 'REPS_ONLY';

function defaultUuid(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function readExercise(e: Exercise): Exercise {
  return { ...e, group: isGroup(e.group) ? e.group : 'CHEST', kind: isKind(e.kind) ? e.kind : 'WEIGHT_REPS' };
}

function readWorkout(w: Workout): Workout {
  const q = w.quick;
  return {
    ...w,
    exerciseOrder: Array.isArray(w.exerciseOrder) ? w.exerciseOrder : [],
    sets: Array.isArray(w.sets) ? w.sets : [],
    quick: q ? { groups: Array.isArray(q.groups) ? q.groups.filter(isGroup) : [], note: q.note ?? null } : null,
  };
}

function readSettings(row: SettingsRow | undefined): Settings {
  if (!row) return defaultSettings();
  const def = defaultSettings();
  const groups = {} as Record<MuscleGroup, GroupSettings>;
  for (const g of MUSCLE_GROUPS) {
    const s = (row.groups as Record<string, GroupSettings> | undefined)?.[g];
    groups[g] = s && typeof s.goalPerWeek === 'number' && typeof s.minPauseDays === 'number'
      ? { goalPerWeek: s.goalPerWeek, minPauseDays: s.minPauseDays }
      : def.groups[g];
  }
  return {
    groups,
    minSetsPerDay: typeof row.minSetsPerDay === 'number' ? row.minSetsPerDay : def.minSetsPerDay,
    minRestDaysPerWeek: typeof row.minRestDaysPerWeek === 'number' ? row.minRestDaysPerWeek : def.minRestDaysPerWeek,
    updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : EPOCH,
  };
}

function newestUnfinished(list: Workout[]): Workout | null {
  const running = list.filter(w => w.finishedAt === null || w.finishedAt === undefined);
  running.sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return running[0] ? readWorkout(running[0]) : null;
}

const isFinished = (w: Workout): boolean => w.finishedAt !== null && w.finishedAt !== undefined;
const tombKey = (kind: Tombstone['kind'], id: string): string => `${kind}\u0000${id}`;
/** Instant in ms; unparseable values sort before everything real (same rule as mergeSync). */
const ms = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? -Infinity : t;
};

/** Every exercise a running workout refers to (sets and order). */
const runningExerciseIdsOf = (running: Workout[]): Set<string> =>
  new Set(running.flatMap(w => [...w.exerciseOrder, ...w.sets.map(s => s.exerciseId)]));

const byStart = (a: Workout, b: Workout) =>
  a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** Thrown by `applyImportResult` when the stored data differs from the `base` the result was computed from. */
export class ImportBaseChangedError extends Error {
  constructor() { super('Die Daten haben sich während des Imports geändert.'); this.name = 'ImportBaseChangedError'; }
}

export class FitnessRepository {
  constructor(
    private readonly db: FitnessDb,
    private readonly now: () => Date = () => new Date(),
    // Reserved for callers that need ids from the repository.
    readonly newId: () => string = defaultUuid,
  ) {}

  private stamp(): string { return this.now().toISOString(); }

  private watch<T>(query: () => Promise<T>, cb: (v: T) => void, onError?: (e: unknown) => void): () => void {
    // A liveQuery subscription ends after an error; callers that pass onError can re-subscribe.
    const sub = liveQuery(query).subscribe({ next: cb, error: e => { onError?.(e); } });
    return () => sub.unsubscribe();
  }

  // --- reads ---
  exercisesNow = async (): Promise<Exercise[]> => (await this.db.exercises.toArray()).map(readExercise);
  workoutsNow = async (): Promise<Workout[]> => (await this.db.workouts.toArray()).map(readWorkout).sort(byStart);
  settingsNow = async (): Promise<Settings> => readSettings(await this.db.settings.get(1));
  private tombstonesNow = (): Promise<Tombstone[]> => this.db.tombstones.toArray();

  observeExercises(cb: (e: Exercise[]) => void, onError?: (e: unknown) => void): () => void { return this.watch(this.exercisesNow, cb, onError); }
  observeWorkouts(cb: (w: Workout[]) => void, onError?: (e: unknown) => void): () => void { return this.watch(this.workoutsNow, cb, onError); }
  observeSettings(cb: (s: Settings) => void, onError?: (e: unknown) => void): () => void { return this.watch(this.settingsNow, cb, onError); }
  observeTombstones(cb: (t: Tombstone[]) => void, onError?: (e: unknown) => void): () => void { return this.watch(this.tombstonesNow, cb, onError); }

  // --- writes ---
  async saveWorkout(w: Workout): Promise<void> {
    await this.db.workouts.put({ ...w, updatedAt: this.stamp() });
  }

  async deleteWorkout(id: string): Promise<void> {
    await this.db.transaction('rw', this.db.workouts, this.db.tombstones, async () => {
      const w = await this.db.workouts.get(id);
      if (!w) return;
      await this.db.workouts.delete(id);
      if (w.finishedAt !== null && w.finishedAt !== undefined) {
        await this.db.tombstones.put({ kind: 'workout', id, deletedAt: this.stamp() });
      }
    });
  }

  async saveExercise(e: Exercise): Promise<void> {
    await this.db.exercises.put({ ...e, updatedAt: this.stamp() });
  }

  async saveExercises(list: Exercise[]): Promise<void> {
    const at = this.stamp();
    await this.db.exercises.bulkPut(list.map(e => ({ ...e, updatedAt: at })));
  }

  async archiveExercise(id: string): Promise<void> {
    await this.db.transaction('rw', this.db.exercises, async () => {
      const e = await this.db.exercises.get(id);
      if (e) await this.db.exercises.put({ ...e, archived: true, updatedAt: this.stamp() });
    });
  }

  /** Read -> pure fn -> write in ONE rw transaction (no lost update across tabs / sync); stamps updatedAt, returns the stored value. */
  async updateSettings(fn: (s: Settings) => Settings): Promise<Settings> {
    return this.db.transaction('rw', this.db.settings, async () => {
      const next = fn(readSettings(await this.db.settings.get(1)));
      const row = { ...next, id: 1 as const, updatedAt: this.stamp() };
      await this.db.settings.put(row);
      return readSettings(row);
    });
  }

  /**
   * Atomic exercise update: `fn` sees the stored exercise plus data read INSIDE the same transaction
   * (`hasSets`: any workout has a set of it; `others`: all other exercises). Returns {error} to refuse.
   */
  async updateExercise(
    id: string,
    fn: (e: Exercise, ctx: { hasSets: boolean; others: Exercise[] }) => Exercise | { error: string },
  ): Promise<{ ok: true; exercise: Exercise } | { ok: false; error: string }> {
    return this.db.transaction('rw', this.db.exercises, this.db.workouts, async () => {
      const cur = await this.db.exercises.get(id);
      if (!cur) return { ok: false as const, error: 'not_found' };
      const all = await this.db.exercises.toArray();
      const workouts = (await this.db.workouts.toArray()).map(readWorkout);
      const hasSets = workouts.some(w => w.sets.some(x => x.exerciseId === id));
      const e = readExercise(cur);
      const res = fn(e, { hasSets, others: all.filter(x => x.id !== id).map(readExercise) });
      if ('error' in res) return { ok: false as const, error: res.error };
      const stored = { ...res, id, updatedAt: this.stamp() };
      await this.db.exercises.put(stored);
      return { ok: true as const, exercise: stored };
    });
  }

  /** Atomic insert: `build` sees all existing exercises read inside the same transaction (duplicate check). */
  async createExercise(
    build: (others: Exercise[]) => Exercise | { error: string },
  ): Promise<{ ok: true; exercise: Exercise } | { ok: false; error: string }> {
    return this.db.transaction('rw', this.db.exercises, async () => {
      const res = build((await this.db.exercises.toArray()).map(readExercise));
      if ('error' in res) return { ok: false as const, error: res.error };
      const stored = { ...res, updatedAt: this.stamp() };
      await this.db.exercises.put(stored);
      return { ok: true as const, exercise: stored };
    });
  }

  async saveSettings(s: Settings): Promise<void> {
    await this.db.settings.put({ ...s, id: 1, updatedAt: this.stamp() });
  }

  async runningWorkout(): Promise<Workout | null> {
    return newestUnfinished(await this.db.workouts.toArray());
  }

  /** Read and create inside ONE rw transaction; IndexedDB serializes overlapping rw transactions, also across tabs. */
  async runningOrCreate(create: () => Workout): Promise<Workout> {
    return this.db.transaction('rw', this.db.workouts, async () => {
      const existing = newestUnfinished(await this.db.workouts.toArray());
      if (existing) return existing;
      const w = { ...create(), updatedAt: this.stamp() };
      await this.db.workouts.put(w);
      return readWorkout(w);
    });
  }

  /**
   * Guarded write for an open workout screen, in ONE rw transaction: only if the stored workout `id` exists and
   * is running (`expect: 'running'`) or finished (`'finished'`), it is replaced by `next` (updatedAt stamped) or,
   * with `next === null`, deleted (tombstone only if the stored copy is finished). Otherwise nothing is written,
   * so a screen can never resurrect a workout that was finished or deleted elsewhere (other tab, sync).
   */
  async writeOwnWorkout(id: string, expect: 'running' | 'finished', next: Workout | null): Promise<'written' | 'missing' | 'mismatch'> {
    if (next !== null && next.id !== id) throw new Error('writeOwnWorkout: id mismatch');
    return this.db.transaction('rw', this.db.workouts, this.db.tombstones, async () => {
      const stored = await this.db.workouts.get(id);
      if (!stored) return 'missing';
      const finished = isFinished(stored);
      if (finished !== (expect === 'finished')) return 'mismatch';
      if (next === null) {
        await this.db.workouts.delete(id);
        if (finished) await this.db.tombstones.put({ kind: 'workout', id, deletedAt: this.stamp() });
      } else {
        await this.db.workouts.put({ ...next, updatedAt: this.stamp() });
      }
      return 'written';
    });
  }

  exerciseCount(): Promise<number> { return this.db.exercises.count(); }

  async replaceAll(data: { exercises: Exercise[]; workouts: Workout[]; settings: Settings; tombstones: Tombstone[] }): Promise<void> {
    const { db } = this;
    await db.transaction('rw', db.exercises, db.workouts, db.settings, db.tombstones, async () => {
      await Promise.all([db.exercises.clear(), db.workouts.clear(), db.settings.clear(), db.tombstones.clear()]);
      await db.exercises.bulkPut(data.exercises);
      await db.workouts.bulkPut(data.workouts);
      await db.settings.put({ ...data.settings, id: 1 });
      await db.tombstones.bulkPut(data.tombstones);
    });
  }

  async seedIfEmpty(): Promise<void> {
    await this.db.transaction('rw', this.db.exercises, async () => {
      if ((await this.db.exercises.count()) > 0) return;
      await this.db.exercises.bulkPut(starterExercises.map(e => ({ ...e }))); // copies, updatedAt stays EPOCH
    });
  }

  // --- sync support ---

  /** Must run inside a transaction that covers exercises, workouts, settings and tombstones. */
  private async readSnapshot(): Promise<SyncData> {
    const { db } = this;
    const [exercises, workouts, settings, deleted] = await Promise.all([
      db.exercises.toArray(), db.workouts.toArray(), db.settings.get(1), db.tombstones.toArray(),
    ]);
    return {
      exercises: exercises.map(readExercise),
      workouts: workouts.filter(isFinished).map(readWorkout).sort(byStart),
      settings: readSettings(settings),
      deleted: deleted.map(t => ({ kind: t.kind, id: t.id, deletedAt: t.deletedAt })),
    };
  }

  /** One consistent read: finished workouts, exercises, settings, tombstones. Never the running workout, secrets or meta. */
  async syncSnapshot(): Promise<SyncData> {
    const { db } = this;
    return db.transaction('r', db.exercises, db.workouts, db.settings, db.tombstones, () => this.readSnapshot());
  }

  // --- import support ---

  /** The current data as an export file (same single-transaction read as `syncSnapshot`; no running workout, secrets or meta). */
  async importSnapshot(): Promise<ExportFile> {
    return { formatVersion: 2, ...(await this.syncSnapshot()) };
  }

  /** Snapshot plus what the RUNNING workouts reference, read in one transaction. */
  async importContext(): Promise<{ snapshot: ExportFile; runningExerciseIds: Set<string>; runningWorkoutIds: Set<string> }> {
    const { db } = this;
    return db.transaction('r', db.exercises, db.workouts, db.settings, db.tombstones, async () => {
      const snapshot: ExportFile = { formatVersion: 2, ...(await this.readSnapshot()) };
      const running = (await db.workouts.toArray()).filter(w => !isFinished(w)).map(readWorkout);
      return { snapshot, runningExerciseIds: runningExerciseIdsOf(running), runningWorkoutIds: new Set(running.map(w => w.id)) };
    });
  }

  /**
   * Stores an import result in ONE rw transaction: replaces exercises, FINISHED workouts, tombstones and the settings
   * row with `result`, verbatim (updatedAt is NOT stamped here). Running workouts are neither deleted nor overwritten;
   * a result entry whose id collides with a stored running workout, and unfinished result entries, are skipped.
   * Never touches secrets or meta. Any failure rolls everything back.
   * With `base` (the snapshot `result` was computed from) the write only happens if the stored data still equals it;
   * otherwise it throws ImportBaseChangedError and writes nothing, so data created meanwhile (other tab, sync) is never lost.
   */
  async applyImportResult(result: ExportFile, base?: ExportFile): Promise<void> {
    const { db } = this;
    await db.transaction('rw', db.exercises, db.workouts, db.settings, db.tombstones, async () => {
      if (base) {
        const key = (d: SyncData) => JSON.stringify([d.exercises, d.workouts, d.settings, d.deleted]);
        if (key(await this.readSnapshot()) !== key(base)) {
          throw new ImportBaseChangedError();
        }
      }
      const stored = await db.workouts.toArray();
      const running = stored.filter(w => !isFinished(w));
      const runningIds = new Set(running.map(w => w.id));
      // Exercises a running workout uses survive in any case (also if it was created after `base` was read):
      // re-added verbatim from the stored table, and no tombstone of the result may cover them.
      const protectedIds = runningExerciseIdsOf(running.map(readWorkout));
      const have = new Set(result.exercises.map(e => e.id));
      const readd = (await db.exercises.toArray()).filter(e => protectedIds.has(e.id) && !have.has(e.id));
      const deleted = result.deleted.filter(t => !(t.kind === 'exercise' && protectedIds.has(t.id)));
      await db.workouts.bulkDelete(stored.filter(isFinished).map(w => w.id));
      await db.workouts.bulkPut(result.workouts.filter(w => isFinished(w) && !runningIds.has(w.id)));
      await db.exercises.clear();
      await db.exercises.bulkPut([...result.exercises, ...readd]);
      await db.tombstones.clear();
      await db.tombstones.bulkPut(deleted);
      await db.settings.clear();
      await db.settings.put({ ...result.settings, id: 1 });
    });
  }

  /**
   * Stores a sync merge result in ONE rw transaction without overwriting local changes made
   * after `snapshot` was read. Never stamps updatedAt; never touches running workouts, secrets or meta.
   * - An entry is only written if the stored copy is exactly what the snapshot saw (same updatedAt,
   *   or absent in both), it is not a running workout, and no stored tombstone covers it.
   *   Everything else stays as it is and is picked up by the next sync.
   * - A finished entry is deleted only if the snapshot saw it unchanged and it is absent from `merged`.
   * - Settings are written only if unchanged since the snapshot.
   * - Tombstones: stored ∪ merged (newer deletedAt wins), minus those whose entry was written and is newer.
   */
  async applySyncResult(snapshot: SyncData, merged: SyncData): Promise<void> {
    const { db } = this;
    await db.transaction('rw', db.exercises, db.workouts, db.settings, db.tombstones, async () => {
      const [curEx, curWo, curSt, curTb] = await Promise.all([
        db.exercises.toArray(), db.workouts.toArray(), db.settings.get(1), db.tombstones.toArray(),
      ]);

      const tombs = new Map<string, Tombstone>();
      for (const t of [...curTb, ...merged.deleted]) {
        const k = tombKey(t.kind, t.id);
        const cur = tombs.get(k);
        if (!cur || ms(t.deletedAt) > ms(cur.deletedAt)) tombs.set(k, { kind: t.kind, id: t.id, deletedAt: t.deletedAt });
      }
      const written = new Map<string, string>(); // tombKey -> updatedAt of the written entry

      const plan = <T extends { id: string; updatedAt: string }>(
        kind: Tombstone['kind'], current: T[], snap: T[], incoming: T[], locked: (e: T) => boolean,
      ): { put: T[]; del: string[] } => {
        const curById = new Map(current.map(e => [e.id, e]));
        const snapById = new Map(snap.map(e => [e.id, e]));
        const mergedIds = new Set(incoming.map(e => e.id));
        const put: T[] = [];
        for (const e of incoming) {
          const cur = curById.get(e.id);
          const was = snapById.get(e.id);
          if (cur && locked(cur)) continue;
          const unchanged = was ? cur !== undefined && cur.updatedAt === was.updatedAt : cur === undefined;
          if (!unchanged) continue;
          const t = tombs.get(tombKey(kind, e.id));
          if (t && ms(e.updatedAt) <= ms(t.deletedAt)) continue;
          put.push(structuredClone(e));
          written.set(tombKey(kind, e.id), e.updatedAt);
        }
        const del: string[] = [];
        for (const cur of current) {
          if (locked(cur) || mergedIds.has(cur.id)) continue;
          const was = snapById.get(cur.id);
          if (was && was.updatedAt === cur.updatedAt) del.push(cur.id);
        }
        return { put, del };
      };

      const ex = plan<Exercise>('exercise', curEx, snapshot.exercises, merged.exercises, () => false);
      const wo = plan<Workout>('workout', curWo, snapshot.workouts, merged.workouts, w => !isFinished(w));

      const finalTombs = [...tombs.values()].filter(t => {
        const at = written.get(tombKey(t.kind, t.id));
        return at === undefined || ms(at) <= ms(t.deletedAt);
      });

      await db.exercises.bulkDelete(ex.del);
      await db.exercises.bulkPut(ex.put);
      await db.workouts.bulkDelete(wo.del);
      await db.workouts.bulkPut(wo.put);
      if (readSettings(curSt).updatedAt === snapshot.settings.updatedAt) {
        await db.settings.put({ ...structuredClone(merged.settings), id: 1 });
      }
      await db.tombstones.clear();
      await db.tombstones.bulkPut(finalTombs);
    });
  }

  async getMeta(key: string): Promise<string | null> {
    return (await this.db.meta.get(key))?.value ?? null;
  }

  async setMeta(key: string, value: string | null): Promise<void> {
    if (value === null) await this.db.meta.delete(key);
    else await this.db.meta.put({ key, value });
  }

  async getSecret(key: string): Promise<string | null> {
    return (await this.db.secrets.get(key))?.value ?? null;
  }

  async setSecret(key: string, value: string | null): Promise<void> {
    if (value === null) await this.db.secrets.delete(key);
    else await this.db.secrets.put({ key, value });
  }
}
