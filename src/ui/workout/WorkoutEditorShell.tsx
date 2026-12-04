import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { registerFlush } from '../../app/flushRegistry';
import type { ExerciseKind, MuscleGroup } from '../../domain/model';
import { AddExerciseDialog, SnackbarHost, useSnackbar } from './parts';
import { ExerciseList } from './ExerciseList';
import type { Celebration } from './RecordCelebration';
import { InputCommitContext, type InputCommits } from './inputCommits';
import type { WorkoutController, WorkoutState } from './workoutController';
import './workout.css';

export interface WorkoutEditorShellProps {
  /** The registry the screen created with `useInputCommits()` (it is also passed to `useWorkoutController`). */
  commits: InputCommits;
  state: WorkoutState;
  controller: WorkoutController | null;
  /** Everything above the cards (title, banners, loading / not found). */
  header: ReactNode;
  /** Everything below the "add exercise" button (action buttons, screen specific dialogs). */
  footer?: ReactNode;
  snackbarMs?: number;
  /** Clock for the accidental-double-tap guard on delete (ms). */
  nowMs?: () => number;
}

/**
 * The editing surface shared by the live workout screen and the detail screen of a finished workout: input-commit
 * wiring (provider + control-tap flush), record/tick hints and the undo snackbar, set deletion guard, exercise
 * cards, "add exercise" picker.
 */
export function WorkoutEditorShell({ commits, state, controller, header, footer, snackbarMs = 6000, nowMs = Date.now }: WorkoutEditorShellProps) {
  const snack = useSnackbar(snackbarMs);
  const [picker, setPicker] = useState(false);
  const [celebrations, setCelebrations] = useState<Record<string, Celebration>>({});
  const celebrationSeq = useRef(0);

  useEffect(() => {
    if (!controller) return;
    const off = [
      controller.events.onRecordHint(m => snack.show({ message: m })),
      controller.events.onRecordCelebration(c => {
        setCelebrations(prev => ({ ...prev, [c.exerciseId]: { seq: ++celebrationSeq.current, text: c.text } }));
        if (typeof navigator !== 'undefined') navigator.vibrate?.([60, 40, 120]);
      }),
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

  // iOS does not blur an input when a button is tapped: flush on control taps only (not on scroll touches or
  // taps into the focused field).
  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if ((e.target as Element).closest?.('button, [role="button"], a, summary, label')) commits.flush();
  };

  // The update reload (UpdateBanner) lives outside <main>: it flushes through the global registry instead.
  useEffect(() => registerFlush(async () => {
    commits.flush();
    await controller?.idle();
  }), [commits, controller]);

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
        {header}
        {workout && (
          <>
            <ExerciseList state={state} controller={controller} onDeleteSet={onDeleteSet} celebrations={celebrations} />
            <button type="button" data-testid="btn_add_exercise" disabled={state.status !== 'ready'} onClick={() => setPicker(true)}>+ Übung hinzufügen</button>
          </>
        )}
        {footer}
        {picker && controller && (
          <AddExerciseDialog exercises={[...state.exercises.values()]} inWorkout={workout?.exerciseOrder ?? []}
            onClose={() => setPicker(false)}
            onPick={id => { controller.addExercise(id); setPicker(false); }}
            onCreate={async (name: string, group: MuscleGroup, kind: ExerciseKind) => {
              const r = await controller.createExercise(name, group, kind);
              return r.ok ? true : r.message ?? false;
            }} />
        )}
        <SnackbarHost current={snack.current} onDismiss={snack.dismiss} />
      </main>
    </InputCommitContext.Provider>
  );
}
