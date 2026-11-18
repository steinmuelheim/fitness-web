import { useMemo } from 'react';
import { useRepo } from '../../app/RepoContext';
import { useExercises, useWorkouts } from '../../app/useLiveData';
import type { FitnessRepository } from '../../data/repository';
import type { Exercise, ExerciseKind, MuscleGroup } from '../../domain/model';
import { byName, checkName, displayName, exerciseIdsWithSets, groupActive, type NameError } from './exerciseRules';

export type SaveResult = { ok: true } | { ok: false; error: NameError | 'busy' | 'missing' | 'kind_locked' };
export interface ExerciseInput { name: string; group: MuscleGroup; kind: ExerciseKind }

/**
 * All writes of the manager. `create`/`update`/`restore` share a synchronous in-flight guard: a second call while one
 * is running (double tap) is rejected with 'busy' before any await. The rules (name, kind lock) run as pure functions
 * INSIDE the repository's transaction, so they are evaluated on the data that is actually overwritten.
 */
export class ExerciseController {
  private busy = false;
  constructor(private readonly repo: FitnessRepository, private readonly newId: () => string) {}

  private async guarded(f: () => Promise<SaveResult>): Promise<SaveResult> {
    if (this.busy) return { ok: false, error: 'busy' };
    this.busy = true;
    try { return await f(); } finally { this.busy = false; }
  }

  private static result(r: { ok: true } | { ok: false; error: string }): SaveResult {
    return r.ok ? { ok: true } : { ok: false, error: r.error === 'not_found' ? 'missing' : (r.error as NameError | 'kind_locked') };
  }

  create(name: string, group: MuscleGroup, kind: ExerciseKind): Promise<SaveResult> {
    return this.guarded(async () => ExerciseController.result(await this.repo.createExercise(others => {
      const error = checkName(name, others);
      if (error) return { error };
      return { id: this.newId(), name: displayName(name), group, kind, archived: false, updatedAt: '' };
    })));
  }

  /**
   * Only the given fields are changed. Whole save is refused with 'kind_locked' when the kind would change while the
   * exercise has logged sets (nothing else is saved then); decided inside the transaction.
   */
  update(id: string, patch: Partial<ExerciseInput>): Promise<SaveResult> {
    return this.guarded(async () => ExerciseController.result(await this.repo.updateExercise(id, (cur, { hasSets, others }) => {
      if (patch.name !== undefined) {
        const error = checkName(patch.name, others);
        if (error) return { error };
      }
      if (patch.kind !== undefined && patch.kind !== cur.kind && hasSets) return { error: 'kind_locked' };
      return {
        ...cur,
        name: patch.name !== undefined ? displayName(patch.name) : cur.name,
        group: patch.group ?? cur.group,
        kind: patch.kind ?? cur.kind,
      };
    })));
  }

  async archive(id: string): Promise<void> {
    await this.repo.archiveExercise(id);
  }

  /** Rejected when a non-archived exercise already has the same name. */
  restore(id: string): Promise<SaveResult> {
    return this.guarded(async () => ExerciseController.result(await this.repo.updateExercise(id, (cur, { others }) => {
      const error = checkName(cur.name, others);
      return error === 'duplicate' ? { error } : { ...cur, archived: false };
    })));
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
