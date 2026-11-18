import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatWeight } from '../../domain/dates';
import { GROUP_META, type Exercise, type ExerciseKind, type LoggedSet } from '../../domain/model';
import { acceptRepsText, acceptWeightText, lastTimeLine, parseReps, parseWeight } from './prefill';
import './workout.css';

export { ConfirmDialog, AddExerciseDialog, Modal } from './dialogs';
export { SnackbarHost, useSnackbar, type SnackbarItem } from './snackbar';

export function Banner({ tone, testId, children }: { tone: 'warn' | 'error'; testId?: string; children: ReactNode }) {
  return (
    <div className={`banner banner-${tone}`} role={tone === 'error' ? 'alert' : 'status'} data-testid={testId}>{children}</div>
  );
}

/**
 * A numeric text field with its OWN raw text. Typed text is gated by `accept`; a parsed value is pushed with
 * `onValue`. For done sets an empty/partial text is not pushed (the model keeps its last valid value) and the text
 * re-syncs from the model on blur. The text also re-syncs from the model when the model changes for another reason
 * (undo, init) - but never while the field has focus.
 */
function NumberField({ testId, label, placeholder, inputMode, value, done, accept, parse, format, emptyValue, onValue }: {
  testId: string; label: string; placeholder: string; inputMode: 'decimal' | 'numeric';
  value: number | null; done: boolean;
  accept: (t: string) => boolean; parse: (t: string) => number | null; format: (v: number | null) => string;
  /** What an empty text means for an undone set (null weight, 0 reps). */
  emptyValue: number | null;
  onValue: (v: number | null) => void;
}) {
  const [text, setText] = useState(() => format(value));
  const focused = useRef(false);
  const meaning = (t: string) => parse(t) ?? emptyValue;

  useEffect(() => {
    if (!focused.current && meaning(text) !== value) setText(format(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only model changes re-sync
  }, [value]);

  return (
    <input className={`set-input${done ? '' : ' dim'}`} data-testid={testId} aria-label={label} placeholder={placeholder}
      inputMode={inputMode} autoComplete="off" enterKeyHint="done" value={text}
      onFocus={e => {
        focused.current = true;
        if (typeof e.target.scrollIntoView === 'function') e.target.scrollIntoView({ block: 'center' });
      }}
      onBlur={() => { focused.current = false; setText(format(value)); }}
      onChange={e => {
        const t = e.target.value;
        if (!accept(t)) return;
        setText(t);
        const v = parse(t);
        if (done) { if (v !== null) onValue(v); } else onValue(v ?? emptyValue);
      }} />
  );
}

const fmtWeight = (v: number | null) => (v === null ? '' : formatWeight(v));
const fmtReps = (v: number | null) => (v === null || v === 0 ? '' : String(v));

export function SetRow({ index, set, kind, onUpdate, onToggle, onDelete }: {
  index: number; set: LoggedSet; kind: ExerciseKind | undefined;
  onUpdate: (patch: { weightKg?: number | null; reps?: number }) => void;
  onToggle: () => void; onDelete: () => void;
}) {
  return (
    <div className="set-row" data-testid={`set_row_${set.id}`}>
      <span className="set-index" aria-hidden="true">{index}</span>
      {kind !== 'REPS_ONLY' && (
        <NumberField testId={`weight_${set.id}`} label={`Gewicht in kg, Satz ${index}`} placeholder="kg" inputMode="decimal"
          value={set.weightKg} done={set.done} accept={acceptWeightText} parse={parseWeight} format={fmtWeight}
          emptyValue={null} onValue={v => onUpdate({ weightKg: v })} />
      )}
      <NumberField testId={`reps_${set.id}`} label={`Wiederholungen, Satz ${index}`} placeholder="Wdh." inputMode="numeric"
        value={set.reps} done={set.done} accept={acceptRepsText} parse={parseReps} format={fmtReps}
        emptyValue={0} onValue={v => onUpdate({ reps: v ?? 0 })} />
      <div className="set-actions">
        <button type="button" className={`set-done${set.done ? ' on' : ''}`} data-testid={`done_${set.id}`}
          aria-pressed={set.done} aria-label={`Satz ${index} abhaken`} onClick={onToggle}>✓</button>
        <button type="button" className="set-delete" data-testid={`btn_delete_set_${set.id}`}
          aria-label="Satz löschen" onClick={onDelete}>−</button>
      </div>
    </div>
  );
}

/** One exercise with its sets. `exercise` null = unknown exercise id (edit mode shows it as "Unbekannte Übung"). */
export function ExerciseCard({ exerciseId, exercise, sets, lastTime, onAddSet, onRemove, onUpdateSet, onToggleSet, onDeleteSet }: {
  exerciseId: string; exercise: Exercise | null; sets: LoggedSet[]; lastTime: LoggedSet[];
  onAddSet: () => void; onRemove: () => void;
  onUpdateSet: (setId: string, patch: { weightKg?: number | null; reps?: number }) => void;
  onToggleSet: (setId: string) => void; onDeleteSet: (setId: string) => void;
}) {
  const kind = exercise?.kind;
  const line = lastTime.length === 0 ? 'Noch kein Training' : `Letztes Mal: ${lastTimeLine(lastTime, kind ?? 'WEIGHT_REPS')}`;
  return (
    <section className="exercise-card" data-testid={`exercise_card_${exerciseId}`} aria-labelledby={`ex_name_${exerciseId}`}>
      <div className="exercise-head">
        <div className="exercise-titles">
          {exercise && <span className="exercise-group">{GROUP_META[exercise.group].label}</span>}
          <h2 id={`ex_name_${exerciseId}`} className="exercise-name" data-testid={`exercise_name_${exerciseId}`}>
            {exercise ? exercise.name : 'Unbekannte Übung'}
          </h2>
        </div>
        <button type="button" className="text-btn" data-testid={`btn_remove_exercise_${exerciseId}`} onClick={onRemove}>Entfernen</button>
      </div>
      <p className="last-time" data-testid={`last_time_${exerciseId}`}>{line}</p>
      {sets.map((s, i) => (
        <SetRow key={s.id} index={i + 1} set={s} kind={kind}
          onUpdate={p => onUpdateSet(s.id, p)} onToggle={() => onToggleSet(s.id)} onDelete={() => onDeleteSet(s.id)} />
      ))}
      <button type="button" className="text-btn add-set" data-testid={`btn_add_set_${exerciseId}`} onClick={onAddSet}>+ Satz</button>
    </section>
  );
}
