import { useMemo, useRef, useState } from 'react';
import { useRepo } from '../../app/RepoContext';
import { useSettings as useLiveSettings } from '../../app/useLiveData';
import type { FitnessRepository } from '../../data/repository';
import type { GroupSettings, MuscleGroup, Settings } from '../../domain/model';

export interface Bounds { min: number; max: number }
export const GOAL_BOUNDS: Bounds = { min: 0, max: 7 };
export const PAUSE_BOUNDS: Bounds = { min: 0, max: 6 };
export const MIN_SETS_BOUNDS: Bounds = { min: 1, max: 10 };
export const REST_DAYS_BOUNDS: Bounds = { min: 0, max: 6 };

const clamp = (v: number, b: Bounds) => Math.min(b.max, Math.max(b.min, v));

/**
 * Applies relative changes to the LATEST STORED settings, one after another (serial queue), and clamps to the bounds:
 * rapid taps are never lost and a stale UI cannot push a value out of range. A failed write rejects its own promise
 * but does not stop later changes.
 */
export class SettingsController {
  private tail: Promise<unknown> = Promise.resolve();
  constructor(private readonly repo: FitnessRepository) {}

  private update(transform: (s: Settings) => Settings): Promise<void> {
    const run = this.tail.then(async () => { await this.repo.saveSettings(transform(await this.repo.settingsNow())); });
    this.tail = run.catch(() => undefined);
    return run;
  }

  private withGroup(s: Settings, g: MuscleGroup, f: (gs: GroupSettings) => GroupSettings): Settings {
    return { ...s, groups: { ...s.groups, [g]: f(s.groups[g]) } };
  }

  changeGoal(g: MuscleGroup, delta: number) {
    return this.update(s => this.withGroup(s, g, gs => ({ ...gs, goalPerWeek: clamp(gs.goalPerWeek + delta, GOAL_BOUNDS) })));
  }
  changePause(g: MuscleGroup, delta: number) {
    return this.update(s => this.withGroup(s, g, gs => ({ ...gs, minPauseDays: clamp(gs.minPauseDays + delta, PAUSE_BOUNDS) })));
  }
  changeMinSets(delta: number) {
    return this.update(s => ({ ...s, minSetsPerDay: clamp(s.minSetsPerDay + delta, MIN_SETS_BOUNDS) }));
  }
  changeRestDays(delta: number) {
    return this.update(s => ({ ...s, minRestDaysPerWeek: clamp(s.minRestDaysPerWeek + delta, REST_DAYS_BOUNDS) }));
  }
}

export function useSettingsScreen() {
  const repo = useRepo();
  const controller = useMemo(() => new SettingsController(repo), [repo]);
  const live = useLiveSettings();
  const [failed, setFailed] = useState(false);
  const mounted = useRef(true);
  mounted.current = true;

  /** Fire-and-forget wrapper used by the stepper buttons. */
  const run = (p: Promise<void>) => {
    p.then(() => { if (mounted.current) setFailed(false); }, () => { if (mounted.current) setFailed(true); });
  };
  return {
    settings: live.ready ? live.data ?? null : null,
    loadError: live.error !== null && !live.ready,
    saveFailed: failed,
    changeGoal: (g: MuscleGroup, d: number) => run(controller.changeGoal(g, d)),
    changePause: (g: MuscleGroup, d: number) => run(controller.changePause(g, d)),
    changeMinSets: (d: number) => run(controller.changeMinSets(d)),
    changeRestDays: (d: number) => run(controller.changeRestDays(d)),
  };
}
