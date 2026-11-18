import { useMemo } from 'react';
import { useRepo } from '../../app/RepoContext';
import { useExercises, useWorkouts } from '../../app/useLiveData';
import type { FitnessRepository } from '../../data/repository';
import type { Exercise, ExerciseKind, MuscleGroup } from '../../domain/model';
import { byName, checkName, exerciseIdsWithSets, groupActive, type NameError } from './exerciseRules';

export type SaveResult = { ok: true } | { ok: false; error: NameError | 'busy' | 'missing' };
export interface ExerciseInput { name: string; group: MuscleGroup; kind: ExerciseKind }

/**
 * All writes of the manager. `create`/`update`/`restore` share a synchronous in-flight guard: a second call while one
 * is running (double tap) is rejected with 'busy' before any await. Rules (name, kind lock) are enforced here too.
 */
export class ExerciseController {
  private busy = false;
  constructor(private readonly repo: FitnessRepository, private readonly newId: () => string) {}

  private async guarded(f: () => Promise<SaveResult>): Promise<SaveResult> {
    if (this.busy) return { ok: false, error: 'busy' };
    this.busy = true;
    try { return await f(); } finally { this.busy = false; }
  }

  create(name: string, group: MuscleGroup, kind: ExerciseKind): Promise<SaveResult> {
    return this.guarded(async () => {
      const error = checkName(name, await this.repo.exercisesNow());
      if (error) return { ok: false, error };
      await this.repo.saveExercise({ id: this.newId(), name: name.trim(), group, kind, archived: false, updatedAt: '' });
      return { ok: true };
    });
  }

  /** The kind is only applied while the exercise has no logged sets anywhere. */
  update(id: string, input: ExerciseInput): Promise<SaveResult> {
    return this.guarded(async () => {
      const all = await this.repo.exercisesNow();
      const current = all.find(e => e.id === id);
      if (!current) return { ok: false, error: 'missing' };
      const error = checkName(input.name, all, id);
      if (error) return { ok: false, error };
      const locked = exerciseIdsWithSets(await this.repo.workoutsNow()).has(id);
      await this.repo.saveExercise({ ...current, name: input.name.trim(), group: input.group, kind: locked ? current.kind : input.kind });
      return { ok: true };
    });
  }

  async archive(id: string): Promise<void> {
    await this.repo.archiveExercise(id);
  }

  /** Rejected when a non-archived exercise already has the same name. */
  restore(id: string): Promise<SaveResult> {
    return this.guarded(async () => {
      const all = await this.repo.exercisesNow();
      const current = all.find(e => e.id === id);
      if (!current) return { ok: false, error: 'missing' };
      const error = checkName(current.name, all, id);
      if (error === 'duplicate') return { ok: false, error };
      await this.repo.saveExercise({ ...current, archived: false });
      return { ok: true };
    });
  }
}

export function useExerciseManager(newId?: () => string) {
  const repo = useRepo();
  const idRef = useMemo(() => ({ current: newId }), []); // eslint-disable-line react-hooks/exhaustive-deps
  idRef.current = newId;
  const controller = useMemo(() => new ExerciseController(repo, () => (idRef.current ?? repo.newId)()), [repo, idRef]);
  const exercises = useExercises();
  const workouts = useWorkouts();
  const ready = exercises.ready && workouts.ready;
  const all = exercises.data;
  const wk = workouts.data;
  const derived = useMemo(() => ({
    groups: all ? groupActive(all) : [],
    archived: all ? all.filter(e => e.archived).sort(byName) : ([] as Exercise[]),
    withSets: wk ? exerciseIdsWithSets(wk) : new Set<string>(),
  }), [all, wk]);
  return {
    ready, loadError: !ready && (exercises.error !== null || workouts.error !== null),
    all: all ?? [], ...derived, controller,
  };
}
