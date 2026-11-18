import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { ROUTES, useGuardedNavigate } from '../../app/nav';
import { weekdayShort } from '../../domain/dates';
import type { ExerciseKind, IsoInstant, LocalDate, MuscleGroup } from '../../domain/model';
import { AddExerciseDialog, Banner, ConfirmDialog, SnackbarHost, useSnackbar } from './parts';
import { ExerciseList } from './ExerciseList';
import { InputCommitContext, useInputCommits } from './inputCommits';
import { useWorkoutController, type UseWorkoutControllerOptions } from './useWorkoutController';
import './workout.css';

/** "HH:MM h" since the start (never negative). */
export function formatElapsed(startedAt: IsoInstant, now: Date): string {
  const minutes = Math.max(0, Math.floor((now.getTime() - Date.parse(startedAt)) / 60_000));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(minutes / 60))}:${p(minutes % 60)} h`;
}

export function staleBannerText(since: LocalDate): string {
  const [, m, d] = since.split('-');
  return `Dieses Training läuft seit ${weekdayShort(since)} ${d}.${m}.`;
}

const CLOCK_MS = 30_000;

export interface WorkoutScreenProps {
  now?: () => Date;
  today?: () => LocalDate;
  newId?: () => string;
  /** Snackbar display time. */
  snackbarMs?: number;
  /** Clock for the accidental-double-tap guard on delete (ms). */
  nowMs?: () => number;
  /** Test seam. */
  controllerFactory?: UseWorkoutControllerOptions['controllerFactory'];
  /** How long the "closed elsewhere" banner stays before leaving. */
  externalLeaveMs?: number;
}

export default function WorkoutScreen({ now, today, newId, snackbarMs = 6000, externalLeaveMs = 3500, controllerFactory, nowMs = Date.now }: WorkoutScreenProps = {}) {
  const { popIfCurrent } = useGuardedNavigate();
  const commits = useInputCommits();
  const { state, controller, initFailed } = useWorkoutController({ now, today, newId, controllerFactory, flushInputs: commits.flush });
  const snack = useSnackbar(snackbarMs);
  const nowRef = useRef(now ?? (() => new Date()));
  nowRef.current = now ?? (() => new Date());
  const [clock, setClock] = useState(() => nowRef.current());
  const [picker, setPicker] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);

  // elapsed header + stale banner after midnight
  useEffect(() => {
    const t = setInterval(() => { setClock(nowRef.current()); controller?.refresh(); }, CLOCK_MS);
    return () => clearInterval(t);
  }, [controller]);

  useEffect(() => {
    if (!controller) return;
    const off = [
      controller.events.onRecordHint(m => snack.show({ message: m })),
      controller.events.onTickRejected(m => snack.show({ message: m })),
    ];
    return () => off.forEach(f => f());
  }, [controller, snack.show]);

  // The undo snackbar is shown whenever something can be undone (fresh timer after each delete/undo) and goes
  // away when the controller has nothing left to undo.
  const { hide, show } = snack;
  const [undoStamp, setUndoStamp] = useState(0);
  const undoAction = useRef<() => void>(() => undefined);
  undoAction.current = () => { controller?.undoDeleteSet(); setUndoStamp(n => n + 1); };
  useEffect(() => {
    if (!state.canUndo) { hide('undo'); return; }
    show({
      key: 'undo', priority: true, message: 'Satz gelöscht',
      action: { label: 'Rückgängig', testId: 'btn_undo', onAction: () => undoAction.current() },
    });
  }, [state.canUndo, undoStamp, hide, show]);

  // finished/deleted elsewhere: the saveError banner explains it, then leave
  useEffect(() => {
    if (state.closedReason !== 'external') return;
    const t = setTimeout(() => popIfCurrent(ROUTES.workout), externalLeaveMs);
    return () => clearTimeout(t);
  }, [state.closedReason, externalLeaveMs, popIfCurrent]);

  const ready = state.status === 'ready';
  const exit = async (action: () => Promise<unknown>) => {
    if (leavingRef.current) return;
    commits.flush();
    leavingRef.current = true;
    setLeaving(true);
    try {
      await action();
      popIfCurrent(ROUTES.workout);
    } catch {
      leavingRef.current = false; // e.g. closed elsewhere or save failed: the banner explains, allow another try
      setLeaving(false);
    }
  };

  // iOS does not blur an input when a button is tapped: flush on control taps only (not on scroll touches or
  // taps into the focused field).
  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if ((e.target as Element).closest?.('button, [role="button"], a, summary, label')) commits.flush();
  };

  const lastDelete = useRef(-Infinity);
  const onDeleteSet = (setId: string) => {
    const t = nowMs();
    if (t - lastDelete.current < 400) return; // the next row slides under the finger after a delete
    lastDelete.current = t;
    controller?.deleteSet(setId);
    setUndoStamp(n => n + 1);
  };

  const workout = state.workout;
  return (
    <InputCommitContext.Provider value={commits}>
    <main className="workout" onPointerDownCapture={onPointerDown}>
      <header className="workout-header">
        <h1>Training</h1>
        {state.elapsedStartedAt && (
          <span className="workout-elapsed" data-testid="elapsed">{formatElapsed(state.elapsedStartedAt, clock)}</span>
        )}
      </header>
      {state.staleSince && <Banner tone="warn" testId="stale_banner">{staleBannerText(state.staleSince)}</Banner>}
      {state.saveError && <Banner tone="error" testId="save_error">{state.saveError}</Banner>}
      {initFailed && <Banner tone="error" testId="load_error">Training konnte nicht geladen werden.</Banner>}
      {state.status === 'loading' && !initFailed && <p className="workout-loading">Lädt …</p>}
      {state.status === 'notFound' && <p className="workout-loading">Training nicht gefunden</p>}
      {(state.status === 'notFound' || initFailed) && (
        <div className="workout-actions">
          <button type="button" data-testid="btn_back" onClick={() => popIfCurrent(ROUTES.workout)}>Zurück</button>
        </div>
      )}
      {workout && (
        <>
          <ExerciseList state={state} controller={controller} showUnknown={false} onDeleteSet={onDeleteSet} />
          <button type="button" data-testid="btn_add_exercise" disabled={!ready} onClick={() => setPicker(true)}>+ Übung hinzufügen</button>
        </>
      )}
      {state.status !== 'notFound' && !initFailed && (
        <div className="workout-actions">
          <button type="button" className="primary" data-testid="btn_finish" disabled={!ready || leaving}
            onClick={() => void exit(() => controller!.finish())}>Training beenden</button>
          <button type="button" data-testid="btn_discard" disabled={!ready || leaving}
            onClick={() => setConfirmDiscard(true)}>Training verwerfen</button>
        </div>
      )}
      {picker && controller && (
        <AddExerciseDialog exercises={[...state.exercises.values()]} inWorkout={workout?.exerciseOrder ?? []}
          onClose={() => setPicker(false)}
          onPick={id => { controller.addExercise(id); setPicker(false); }}
          onCreate={async (name: string, group: MuscleGroup, kind: ExerciseKind) => (await controller.createExercise(name, group, kind)) !== null} />
      )}
      {confirmDiscard && (
        <ConfirmDialog title="Training wirklich verwerfen?" message="Alle Sätze dieses Trainings gehen verloren."
          confirmLabel="Verwerfen" confirmTestId="btn_discard_confirm"
          onCancel={() => setConfirmDiscard(false)}
          onConfirm={() => { setConfirmDiscard(false); void exit(() => controller!.discard()); }} />
      )}
      <SnackbarHost current={snack.current} onDismiss={snack.dismiss} />
    </main>
    </InputCommitContext.Provider>
  );
}
