import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ROUTES, useGuardedNavigate } from '../../app/nav';
import { useRepo } from '../../app/RepoContext';
import type { LocalDate } from '../../domain/model';
import { formatShortDate } from '../format';
import { Banner, ConfirmDialog } from '../workout/parts';
import { WorkoutEditorShell } from '../workout/WorkoutEditorShell';
import { useInputCommits } from '../workout/inputCommits';
import { useWorkoutController, type UseWorkoutControllerOptions } from '../workout/useWorkoutController';
import '../workout/workout.css';
import './history.css';

export interface WorkoutDetailScreenProps {
  now?: () => Date;
  today?: () => LocalDate;
  newId?: () => string;
  snackbarMs?: number;
  nowMs?: () => number;
  /** How long the "changed elsewhere" banner stays before leaving. */
  externalLeaveMs?: number;
  /** Test seam. */
  controllerFactory?: UseWorkoutControllerOptions['controllerFactory'];
}

/**
 * Edit screen of a finished workout. Exits: "Zurück" (flush -> leave() -> pop), browser back / route change (the
 * controller's `leaveOnDispose` runs the same cleanup once; the unmount flush of the fields runs before it) and
 * pagehide (the hook). Deleting skips the cleanup entirely.
 */
export default function WorkoutDetailScreen({ now, today, newId, snackbarMs = 6000, nowMs = Date.now, externalLeaveMs = 3500, controllerFactory }: WorkoutDetailScreenProps = {}) {
  const { id = '' } = useParams<{ id: string }>();
  const repo = useRepo();
  const { popIfCurrent } = useGuardedNavigate();
  const commits = useInputCommits();
  const { state, controller, initFailed } = useWorkoutController({
    workoutId: id, now, today, newId, controllerFactory, flushInputs: commits.flush, leaveOnDispose: true,
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const path = ROUTES.workoutDetail(id);

  // changed/deleted elsewhere: the saveError banner explains it, then leave
  useEffect(() => {
    if (state.closedReason !== 'external') return;
    const t = setTimeout(() => popIfCurrent(path), externalLeaveMs);
    return () => clearTimeout(t);
  }, [state.closedReason, externalLeaveMs, popIfCurrent, path]);

  const back = async () => {
    if (busyRef.current) return;
    commits.flush();
    busyRef.current = true;
    setBusy(true);
    let leave = true;
    try {
      await controller?.leave();
    } catch {
      // A failed save keeps the edits in memory and re-arms the controller: stay (the saveError banner explains) so
      // that another tap retries. Only "closed elsewhere" has nothing left to save.
      leave = controller?.getState().closedReason === 'external';
    }
    busyRef.current = false;
    setBusy(false);
    if (leave) popIfCurrent(path);
  };

  const deleteWorkout = async () => {
    if (busyRef.current || !controller) return;
    busyRef.current = true;
    setBusy(true);
    setConfirmDelete(false);
    setDeleteFailed(false);
    try {
      await controller.idle(); // queued saves must land before the delete, not after it
      controller.leaveOnDispose = false; // no cleanup for a workout that is being deleted
      controller.dispose();
      await repo.deleteWorkout(id);
      popIfCurrent(path);
    } catch {
      setDeleteFailed(true);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  /**
   * Explicit escape after a failed save: the unsaved changes are dropped (no queued save, no cleanup on unmount; a
   * write that is already in flight cannot be cancelled).
   */
  const leaveWithoutSaving = () => {
    if (busyRef.current) return;
    setConfirmDiscard(false);
    controller?.dispose({ dropPending: true });
    popIfCurrent(path);
  };

  const ready = state.status === 'ready';
  const workout = state.workout;
  const header = (
    <>
      <button type="button" className="history-back-inline" data-testid="btn_back" disabled={busy} onClick={() => void back()}>‹ Zurück</button>
      <header className="workout-header">
        <h1>Training bearbeiten</h1>
        {workout && <span className="history-detail-date" data-testid="detail_date">{formatShortDate(workout.date)}</span>}
      </header>
      {state.saveError && <Banner tone="error" testId="save_error">{state.saveError}</Banner>}
      {deleteFailed && <Banner tone="error" testId="delete_error">Löschen fehlgeschlagen. Bitte zurück zur Liste und dort erneut löschen.</Banner>}
      {initFailed && <Banner tone="error" testId="load_error">Training konnte nicht geladen werden.</Banner>}
      {state.status === 'loading' && !initFailed && <p className="workout-loading">Lädt …</p>}
      {state.status === 'notFound' && <p className="workout-loading" data-testid="not_found">Training nicht gefunden</p>}
    </>
  );
  const footer = (
    <>
      {workout && (
        <div className="workout-actions">
          {state.saveError && ready && (
            <button type="button" data-testid="btn_leave_without_saving" disabled={busy} onClick={() => setConfirmDiscard(true)}>Ohne Speichern verlassen</button>
          )}
          <button type="button" data-testid="btn_delete_workout" disabled={!ready || busy} onClick={() => setConfirmDelete(true)}>Training löschen</button>
        </div>
      )}
      {confirmDiscard && (
        <ConfirmDialog title="Ohne Speichern verlassen?" message="Nicht gespeicherte Änderungen gehen verloren."
          confirmLabel="Verlassen" confirmTestId="btn_confirm_leave"
          onCancel={() => setConfirmDiscard(false)} onConfirm={leaveWithoutSaving} />
      )}
      {confirmDelete && (
        <ConfirmDialog title="Training löschen?" message="Das Training wird dauerhaft gelöscht."
          confirmLabel="Löschen" confirmTestId="btn_confirm_delete"
          onCancel={() => setConfirmDelete(false)} onConfirm={() => void deleteWorkout()} />
      )}
    </>
  );
  return (
    <WorkoutEditorShell commits={commits} state={state} controller={controller}
      header={header} footer={footer} snackbarMs={snackbarMs} nowMs={nowMs} />
  );
}
