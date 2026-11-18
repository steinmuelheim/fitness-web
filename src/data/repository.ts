import { liveQuery } from 'dexie';
import {
  defaultSettings, EPOCH, MUSCLE_GROUPS,
  type Exercise, type ExerciseKind, type GroupSettings, type MuscleGroup, type Settings, type Tombstone, type Workout,
} from '../domain/model';
import { starterExercises } from '../domain/starterExercises';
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

const byStart = (a: Workout, b: Workout) =>
  a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

export class FitnessRepository {
  constructor(
    private readonly db: FitnessDb,
    private readonly now: () => Date = () => new Date(),
    // Reserved for callers that need ids from the repository.
    readonly newId: () => string = defaultUuid,
  ) {}

  private stamp(): string { return this.now().toISOString(); }

  private watch<T>(query: () => Promise<T>, cb: (v: T) => void): () => void {
    const sub = liveQuery(query).subscribe({ next: cb, error: () => { /* keep UI alive; next change retries */ } });
    return () => sub.unsubscribe();
  }

  // --- reads ---
  exercisesNow = async (): Promise<Exercise[]> => (await this.db.exercises.toArray()).map(readExercise);
  workoutsNow = async (): Promise<Workout[]> => (await this.db.workouts.toArray()).map(readWorkout).sort(byStart);
  settingsNow = async (): Promise<Settings> => readSettings(await this.db.settings.get(1));
  private tombstonesNow = (): Promise<Tombstone[]> => this.db.tombstones.toArray();

  observeExercises(cb: (e: Exercise[]) => void): () => void { return this.watch(this.exercisesNow, cb); }
  observeWorkouts(cb: (w: Workout[]) => void): () => void { return this.watch(this.workoutsNow, cb); }
  observeSettings(cb: (s: Settings) => void): () => void { return this.watch(this.settingsNow, cb); }
  observeTombstones(cb: (t: Tombstone[]) => void): () => void { return this.watch(this.tombstonesNow, cb); }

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

  async getSecret(key: string): Promise<string | null> {
    return (await this.db.secrets.get(key))?.value ?? null;
  }

  async setSecret(key: string, value: string | null): Promise<void> {
    if (value === null) await this.db.secrets.delete(key);
    else await this.db.secrets.put({ key, value });
  }
}
