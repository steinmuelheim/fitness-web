import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { useRepo } from '../../app/RepoContext';
import { useGuardedNavigate } from '../../app/nav';
import type { FitnessRepository } from '../../data/repository';
import type { LocalDate } from '../../domain/model';
import { WorkoutController, type WorkoutControllerOptions, type WorkoutState } from './workoutController';

export interface UseWorkoutControllerOptions {
  /** Edit mode for this finished workout; without it: the running workout (resume or create). */
  workoutId?: string;
  now?: () => Date;
  today?: () => LocalDate;
  newId?: () => string;
  /**
   * Edit mode: run the leave() cleanup when the screen unmounts (browser back, route change). Safe under StrictMode
   * (the simulated unmount happens while loading, and a leave without changes writes nothing). Callers that delete
   * the workout set `controller.leaveOnDispose = false` before disposing.
   */
  leaveOnDispose?: boolean;
  /** Commits pending field edits (see inputCommits); called before leave(). */
  flushInputs?: () => void;
  /** Test seam. */
  controllerFactory?: (repo: FitnessRepository, opts: WorkoutControllerOptions) => WorkoutController;
}

const LOADING: WorkoutState = {
  status: 'loading', mode: 'live', workout: null, exercises: new Map(), lastTime: {}, historyLoaded: false,
  staleSince: null, elapsedStartedAt: null, canUndo: false, saveError: null, closedReason: null,
};
const noopSubscribe = () => () => undefined;

/**
 * Owns ONE WorkoutController per mount. The controller is created in an effect (StrictMode: mount -> unmount ->
 * mount gives two controllers, the first one disposed without cleanup) and disposed on unmount. Disposing never
 * cleans up an edited workout: edit screens call `leaveAndNavigateBack()` / rely on the `pagehide` listener.
 */
export function useWorkoutController(opts: UseWorkoutControllerOptions = {}) {
  const repo = useRepo();
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const [controller, setController] = useState<WorkoutController | null>(null);
  const [initFailed, setInitFailed] = useState(false);
  const { pathname } = useLocation();
  const { popIfCurrent } = useGuardedNavigate();
  const { workoutId } = opts;

  useEffect(() => {
    const o = optsRef.current;
    const factory = o.controllerFactory ?? ((r, x) => new WorkoutController(r, x));
    const c = factory(repo, { workoutId: o.workoutId, now: o.now, today: o.today, newId: o.newId });
    if (o.workoutId !== undefined) c.leaveOnDispose = o.leaveOnDispose === true;
    let active = true;
    setController(c);
    setInitFailed(false);
    c.init().catch(() => { if (active) setInitFailed(true); });
    return () => { active = false; c.dispose(); };
  }, [repo, workoutId]);

  // Edit mode: closing the tab / page switch is a real exit (best effort; the cleanup is idempotent).
  useEffect(() => {
    if (!controller || workoutId === undefined) return;
    const onHide = () => { optsRef.current.flushInputs?.(); void controller.leave().catch(() => undefined); };
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, [controller, workoutId]);

  const subscribe = useCallback(
    (cb: () => void) => (controller ? controller.subscribe(cb) : noopSubscribe()),
    [controller],
  );
  const state = useSyncExternalStore(
    subscribe,
    () => (controller ? controller.getState() : LOADING),
  );

  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const leaveAndNavigateBack = useCallback(async () => {
    optsRef.current.flushInputs?.();
    try { await controller?.leave(); } catch { /* closed elsewhere: just go back */ }
    popIfCurrent(pathRef.current);
  }, [controller, popIfCurrent]);

  return { state, controller, initFailed, leaveAndNavigateBack };
}
