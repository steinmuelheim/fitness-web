export type LocalDate = string;
export type IsoInstant = string;
export type MuscleGroup = 'CHEST' | 'SHOULDER' | 'TRICEPS' | 'BACK' | 'BICEPS' | 'NECK' | 'LEGS' | 'CALVES' | 'ABS';
export type Section = 'PUSH' | 'PULL' | 'LEGS_CORE';

export const MUSCLE_GROUPS: readonly MuscleGroup[] = [
  'CHEST', 'SHOULDER', 'TRICEPS', 'BACK', 'BICEPS', 'NECK', 'LEGS', 'CALVES', 'ABS',
];

export const GROUP_META: Record<MuscleGroup, { label: string; section: Section }> = {
  CHEST: { label: 'Brust', section: 'PUSH' },
  SHOULDER: { label: 'Schulter', section: 'PUSH' },
  TRICEPS: { label: 'Trizeps', section: 'PUSH' },
  BACK: { label: 'Rücken', section: 'PULL' },
  BICEPS: { label: 'Bizeps', section: 'PULL' },
  NECK: { label: 'Nacken', section: 'PULL' },
  LEGS: { label: 'Beine', section: 'LEGS_CORE' },
  CALVES: { label: 'Waden', section: 'LEGS_CORE' },
  ABS: { label: 'Bauch', section: 'LEGS_CORE' },
};

export const SECTION_LABEL: Record<Section, string> = {
  PUSH: 'Push',
  PULL: 'Pull',
  LEGS_CORE: 'Beine & Core',
};

export type ExerciseKind = 'WEIGHT_REPS' | 'REPS_ONLY';

export interface Exercise { id: string; name: string; group: MuscleGroup; kind: ExerciseKind; archived: boolean; updatedAt: IsoInstant }
export interface LoggedSet { id: string; exerciseId: string; weightKg: number | null; reps: number; done: boolean }
export interface QuickEntry { groups: MuscleGroup[]; note: string | null }
export interface Workout {
  id: string; date: LocalDate; startedAt: IsoInstant; finishedAt: IsoInstant | null;
  exerciseOrder: string[]; sets: LoggedSet[]; quick: QuickEntry | null; updatedAt: IsoInstant;
}
export interface GroupSettings { goalPerWeek: number; minPauseDays: number }
export interface Settings {
  groups: Record<MuscleGroup, GroupSettings>;
  minSetsPerDay: number;
  minRestDaysPerWeek: number;
  updatedAt: IsoInstant;
}
export interface Tombstone { kind: 'workout' | 'exercise'; id: string; deletedAt: IsoInstant }

export const EPOCH: IsoInstant = '1970-01-01T00:00:00.000Z';

export function defaultSettings(): Settings {
  const groups = {} as Record<MuscleGroup, GroupSettings>;
  for (const g of MUSCLE_GROUPS) groups[g] = { goalPerWeek: 2, minPauseDays: 1 };
  return { groups, minSetsPerDay: 3, minRestDaysPerWeek: 1, updatedAt: EPOCH };
}

/**
 * The newest running (unfinished) workout: latest `startedAt`, ties broken by the smaller id. The single rule used by
 * the repository (resume on /training), the workout controller and Home, so they always agree on WHICH one.
 */
export function newestRunning<W extends Workout>(list: readonly W[]): W | null {
  let best: W | null = null;
  for (const w of list) {
    if (w.finishedAt !== null && w.finishedAt !== undefined) continue;
    if (best === null || w.startedAt > best.startedAt || (w.startedAt === best.startedAt && w.id < best.id)) best = w;
  }
  return best;
}
