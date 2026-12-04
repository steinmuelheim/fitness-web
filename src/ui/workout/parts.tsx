import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { InputCommitContext } from './inputCommits';
import { formatWeight } from '../../domain/dates';
import type { WeightBest } from '../../domain/records';
import { GROUP_META, type Exercise, type ExerciseKind, type LoggedSet } from '../../domain/model';
import { acceptRepsText, acceptWeightText, parseReps, parseWeight } from './prefill';
import { RecordCelebration, type Celebration } from './RecordCelebration';
import './workout.css';

export { ConfirmDialog, AddExerciseDialog, Modal } from './dialogs';
export { SnackbarHost, useSnackbar, type SnackbarItem } from './snackbar';

export function Banner({ tone, testId, children }: { tone: 'warn' | 'error'; testId?: string; children: ReactNode }) {
  return (
    <div className={`banner banner-${tone}`} role={tone === 'error' ? 'alert' : 'status'} data-testid={testId}>{children}</div>
  );
}

/**
 * A numeric text field with its OWN raw text. Undone sets push every valid keystroke (partial values are allowed).
 * Edits of DONE sets are NOT pushed per keystroke (a Backspace would push every prefix): the text is committed
 * (parsed, only if valid) on blur, Enter and whenever the screen flushes (pointerdown on the page, page hide,
 * before actions). Empty/partial text at commit is not pushed; when unfocused the text always re-syncs to the model
 * (undo, init, a rejected value), never while the field has focus.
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
  const [blurTick, setBlurTick] = useState(0);
  const focused = useRef(false);
  const dirty = useRef(false);
  // Select the whole text when a pointer interaction focuses the field (iOS deselects after focus, hence the
  // re-select on that click); taps into an already focused field place the caret. Keyboard focus selects once.
  const pointerFocus = useRef(false);
  const selectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectAll = (el: HTMLInputElement) => {
    try { el.setSelectionRange(0, el.value.length); } catch { try { el.select(); } catch { /* not selectable */ } }
  };
  useEffect(() => () => { if (selectTimer.current !== null) clearTimeout(selectTimer.current); }, []);
  const latest = useRef({ text, parse, onValue });
  latest.current = { text, parse, onValue };
  const commits = useContext(InputCommitContext);

  const commit = useCallback(() => {
    if (!dirty.current) return;
    dirty.current = false;
    const v = latest.current.parse(latest.current.text);
    if (v !== null) latest.current.onValue(v);
  }, []);
  useEffect(() => commits?.register(commit), [commits, commit]);
  // Unmount (browser back, route change): commit a pending edit. Layout-effect cleanups run before the passive
  // cleanup that disposes the controller. Nothing dirty (e.g. StrictMode's simulated unmount) => nothing happens.
  useLayoutEffect(() => commit, [commit]);

  useEffect(() => {
    if (!focused.current && text !== format(value)) setText(format(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-sync on model change and on blur only
  }, [value, blurTick]);

  return (
    <input className={`set-input${done ? '' : ' dim'}`} data-testid={testId} aria-label={label} placeholder={placeholder}
      inputMode={inputMode} autoComplete="off" enterKeyHint="done" value={text}
      onFocus={e => {
        focused.current = true;
        const el = e.currentTarget;
        if (selectTimer.current !== null) clearTimeout(selectTimer.current);
        selectTimer.current = setTimeout(() => { selectTimer.current = null; if (focused.current) selectAll(el); }, 0); // iOS applies its own caret after focus
        if (typeof e.target.scrollIntoView === 'function') e.target.scrollIntoView({ block: 'center' });
      }}
      onPointerDown={e => { pointerFocus.current = document.activeElement !== e.currentTarget; }}
      onClick={e => {
        if (!pointerFocus.current) return;
        pointerFocus.current = false;
        selectAll(e.currentTarget);
      }}
      onBlur={() => { pointerFocus.current = false; commit(); focused.current = false; setBlurTick(t => t + 1); }}
      onKeyDown={e => { if (e.key === 'Enter') commit(); }}
      onChange={e => {
        const t = e.target.value;
        if (!accept(t)) return;
        setText(t);
        latest.current.text = t; // a flush may run before the re-render
        if (done) { dirty.current = true; return; }
        onValue(parse(t) ?? emptyValue);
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

/** One exercise with its sets. `exercise` null = unknown exercise id (shown as "Unbekannte Übung"). */
export function ExerciseCard({ exerciseId, exercise, sets, record, celebration = null, onAddSet, onRemove, onUpdateSet, onToggleSet, onDeleteSet }: {
  exerciseId: string; exercise: Exercise | null; sets: LoggedSet[]; record: WeightBest | null; celebration?: Celebration | null;
  onAddSet: () => void; onRemove: () => void;
  onUpdateSet: (setId: string, patch: { weightKg?: number | null; reps?: number }) => void;
  onToggleSet: (setId: string) => void; onDeleteSet: (setId: string) => void;
}) {
  const kind = exercise?.kind;
  // A celebration that is already present when the card mounts (exercise removed and re-added) was played before.
  const mountSeq = useRef(celebration?.seq ?? null);
  const live = celebration !== null && celebration.seq !== mountSeq.current ? celebration : null;
  const line = record === null ? 'Noch kein Rekord'
    : kind === 'REPS_ONLY' ? `Rekord: ${record.reps} Wdh.` : `Rekord: ${formatWeight(record.weightKg)} kg × ${record.reps}`;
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
      <RecordCelebration celebration={live} />
      <p className="record-line" data-testid={`record_${exerciseId}`}>{line}</p>
      {sets.map((s, i) => (
        <SetRow key={s.id} index={i + 1} set={s} kind={kind}
          onUpdate={p => onUpdateSet(s.id, p)} onToggle={() => onToggleSet(s.id)} onDelete={() => onDeleteSet(s.id)} />
      ))}
      <button type="button" className="text-btn add-set" data-testid={`btn_add_set_${exerciseId}`} onClick={onAddSet}>+ Satz</button>
    </section>
  );
}
