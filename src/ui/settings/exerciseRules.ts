import { MUSCLE_GROUPS, type Exercise, type MuscleGroup, type Workout } from '../../domain/model';

/** Stored/displayed name: NFC, runs of whitespace collapsed to one space, trimmed. */
export const displayName = (name: string): string => name.normalize('NFC').replace(/\s+/g, ' ').trim();
/** Comparison key for duplicate checks. */
export const nameKey = (name: string): string => displayName(name).toLocaleLowerCase('de');

export type NameError = 'blank' | 'duplicate';
export const NAME_ERROR_TEXT: Record<NameError, string> = {
  blank: 'Name darf nicht leer sein',
  duplicate: 'Name existiert bereits',
};

/**
 * Trimmed name must not be blank, and must not equal (case-insensitive) the name of another NON-archived exercise.
 * `selfId` excludes the exercise being edited/restored.
 */
export function checkName(name: string, exercises: readonly Exercise[], selfId?: string): NameError | null {
  const n = displayName(name);
  if (n === '') return 'blank';
  const key = nameKey(n);
  return exercises.some(e => !e.archived && e.id !== selfId && nameKey(e.name) === key) ? 'duplicate' : null;
}

/** Ids of exercises with at least one logged set in ANY workout (finished, running, ...): their kind is locked. */
export function exerciseIdsWithSets(workouts: readonly Workout[]): Set<string> {
  const ids = new Set<string>();
  for (const w of workouts) for (const s of w.sets) ids.add(s.exerciseId);
  return ids;
}

export const byName = (a: Exercise, b: Exercise) =>
  a.name.localeCompare(b.name, 'de') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Non-archived exercises per muscle group (MUSCLE_GROUPS order, empty groups omitted), alphabetical within a group. */
export function groupActive(exercises: readonly Exercise[]): { group: MuscleGroup; items: Exercise[] }[] {
  return MUSCLE_GROUPS
    .map(group => ({ group, items: exercises.filter(e => !e.archived && e.group === group).sort(byName) }))
    .filter(g => g.items.length > 0);
}
