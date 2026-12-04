import { useState } from 'react';
import { useFlushInputs } from './inputCommits';
import type { WorkoutController, WorkoutState } from './workoutController';
import { ConfirmDialog, ExerciseCard } from './parts';
import type { Celebration } from './RecordCelebration';

const setsText = (n: number) => (n === 1 ? '1 Satz' : `${n} Sätzen`);

/**
 * The cards of a workout incl. the remove-exercise confirmation; shared by the live and the edit screen. An exercise
 * id missing from `state.exercises` (e.g. deleted on another device) gets an "Unbekannte Übung" card in BOTH modes,
 * so its sets stay visible and can still be edited or removed.
 */
export function ExerciseList({ state, controller, onDeleteSet, celebrations = {} }: {
  state: WorkoutState; controller: WorkoutController | null;
  /** Per exercise id: the record celebration currently to show (a new `seq` restarts it). */
  celebrations?: Record<string, Celebration>;
  /** Deletes the set (the screen may ignore accidental double taps) and offers undo. */
  onDeleteSet: (setId: string) => void;
}) {
  const [confirm, setConfirm] = useState<string | null>(null);
  const flush = useFlushInputs();
  const workout = state.workout;
  if (!workout || !controller) return null;

  const confirmEx = confirm !== null ? state.exercises.get(confirm) : undefined;
  const confirmDone = confirm !== null ? workout.sets.filter(s => s.exerciseId === confirm && s.done).length : 0;
  return (
    <>
      {workout.exerciseOrder.map(id => {
        const exercise = state.exercises.get(id) ?? null;
        return (
          <ExerciseCard key={id} exerciseId={id} exercise={exercise}
            sets={workout.sets.filter(s => s.exerciseId === id)} record={state.records[id] ?? null} celebration={celebrations[id] ?? null}
            onAddSet={() => { flush(); controller.addSet(id); }}
            onRemove={() => { flush(); if (controller.removeExercise(id) === 'needsConfirmation') setConfirm(id); }}
            onUpdateSet={(setId, patch) => controller.updateSet(setId, patch)}
            onToggleSet={setId => { flush(); controller.toggleDone(setId); }}
            onDeleteSet={setId => { flush(); onDeleteSet(setId); }} />
        );
      })}
      {confirm !== null && (
        <ConfirmDialog title={`Übung mit ${setsText(confirmDone)} entfernen?`}
          message={`${confirmEx?.name ?? 'Unbekannte Übung'} und alle zugehörigen Sätze gehen verloren.`}
          confirmLabel="Entfernen" confirmTestId="btn_remove_confirm" cancelTestId="btn_remove_cancel"
          onCancel={() => setConfirm(null)}
          onConfirm={() => { controller.removeExercise(confirm, { confirmed: true }); setConfirm(null); }} />
      )}
    </>
  );
}
