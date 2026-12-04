import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import {
  GROUP_META, MUSCLE_GROUPS, type Exercise, type ExerciseKind, type MuscleGroup,
} from '../../domain/model';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Real modal: role=dialog + aria-modal, focus moves in (`data-autofocus` element, else the first focusable), Tab is
 * trapped, ESC and a click on the backdrop close it, and focus returns to the opener on close.
 */
export function Modal({ title, onClose, children, testId }: { title: string; onClose: () => void; children: ReactNode; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const downOnBackdrop = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const root = ref.current;
    const target = root?.querySelector<HTMLElement>('[data-autofocus]') ?? root?.querySelector<HTMLElement>(FOCUSABLE) ?? root;
    target?.focus();
    return () => { if (opener && opener.isConnected) opener.focus(); };
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.stopPropagation(); onCloseRef.current(); return; }
    if (e.key !== 'Tab' || !ref.current) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (items.length === 0) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  return (
    <div className="modal-backdrop" data-testid="modal_backdrop"
      onMouseDown={e => { downOnBackdrop.current = e.target === e.currentTarget; }}
      onClick={e => { if (e.target === e.currentTarget && downOnBackdrop.current) onClose(); downOnBackdrop.current = false; }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}
        ref={ref} onKeyDown={onKeyDown} data-testid={testId}>
        <h2 id={titleId} className="modal-title">{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, message, confirmLabel, cancelLabel = 'Abbrechen', onConfirm, onCancel, confirmTestId, cancelTestId }: {
  title: string; message?: string; confirmLabel: string; cancelLabel?: string;
  onConfirm: () => void; onCancel: () => void; confirmTestId?: string; cancelTestId?: string;
}) {
  return (
    <Modal title={title} onClose={onCancel} testId="confirm_dialog">
      {message && <p className="modal-text">{message}</p>}
      <div className="modal-actions">
        <button type="button" data-autofocus data-testid={cancelTestId} onClick={onCancel}>{cancelLabel}</button>
        <button type="button" className="danger" data-testid={confirmTestId} onClick={onConfirm}>{confirmLabel}</button>
      </div>
    </Modal>
  );
}

/** Picker (non-archived exercises by muscle group, minus those already in the workout) and "Neue Übung anlegen". */
export function AddExerciseDialog({ exercises, inWorkout, onPick, onCreate, onClose }: {
  exercises: Exercise[];
  inWorkout: string[];
  onPick: (exerciseId: string) => void;
  /**
   * Resolves true when the exercise was created (the dialog then closes via onClose by the caller), a German error
   * text to show in the form (name rules), or false (failed; the screen's banner explains it).
   */
  onCreate: (name: string, group: MuscleGroup, kind: ExerciseKind) => Promise<boolean | string>;
  onClose: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [group, setGroup] = useState<MuscleGroup>('CHEST');
  const [kind, setKind] = useState<ExerciseKind>('WEIGHT_REPS');
  const [nameError, setNameError] = useState<string | null>(null);
  const busy = useRef(false);
  const body = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  // switching between picker and form replaces the focused element: move focus into the new content
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    body.current?.querySelector<HTMLElement>('input, button')?.focus();
  }, [creating]);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const available = exercises.filter(e => !e.archived && !inWorkout.includes(e.id));
  const submit = async () => {
    if (busy.current || name.trim() === '') return;
    busy.current = true;
    try {
      const r = await onCreate(name, group, kind);
      if (!mounted.current) return;
      if (r === true) onClose();
      else setNameError(typeof r === 'string' ? r : null);
    } finally { busy.current = false; }
  };

  return (
    <Modal title={creating ? 'Neue Übung' : 'Übung hinzufügen'} onClose={onClose} testId="add_exercise_dialog">
      <div ref={body} className="modal-body">
      {creating ? (
        <form className="modal-form" onSubmit={e => { e.preventDefault(); void submit(); }}>
          <label className="field">Name
            <input data-testid="new_name" value={name} onChange={e => { setName(e.target.value); setNameError(null); }} autoComplete="off"
              aria-invalid={nameError !== null} aria-describedby={nameError !== null ? 'new_name_error' : undefined} />
          </label>
          {nameError !== null && <p className="field-error" id="new_name_error" role="alert" data-testid="new_name_error">{nameError}</p>}
          <label className="field">Gruppe
            <select data-testid="new_group" value={group} onChange={e => setGroup(e.target.value as MuscleGroup)}>
              {MUSCLE_GROUPS.map(g => <option key={g} value={g}>{GROUP_META[g].label}</option>)}
            </select>
          </label>
          <fieldset className="kind">
            <legend>Art</legend>
            <label><input type="radio" name="kind" data-testid="new_kind_weight" checked={kind === 'WEIGHT_REPS'}
              onChange={() => setKind('WEIGHT_REPS')} /> Gewicht + Wdh.</label>
            <label><input type="radio" name="kind" data-testid="new_kind_reps" checked={kind === 'REPS_ONLY'}
              onChange={() => setKind('REPS_ONLY')} /> Nur Wdh.</label>
          </fieldset>
          <div className="modal-actions">
            <button type="button" onClick={() => setCreating(false)}>Abbrechen</button>
            <button type="submit" className="primary" data-testid="btn_create_exercise" disabled={name.trim() === ''}>Speichern</button>
          </div>
        </form>
      ) : (
        <>
      <div className="picker">
        {MUSCLE_GROUPS.map(g => {
          const list = available.filter(e => e.group === g).sort((a, b) => a.name.localeCompare(b.name, 'de'));
          if (list.length === 0) return null;
          return (
            <section key={g} aria-label={GROUP_META[g].label}>
              <h3 className="picker-group">{GROUP_META[g].label}</h3>
              {list.map(e => (
                <button key={e.id} type="button" className="picker-item" data-testid={`pick_${e.id}`} onClick={() => onPick(e.id)}>
                  {e.name}
                </button>
              ))}
            </section>
          );
        })}
        {available.length === 0 && <p className="modal-text">Keine weiteren Übungen vorhanden.</p>}
      </div>
      <div className="modal-actions">
        <button type="button" data-testid="btn_new_exercise" onClick={() => setCreating(true)}>Neue Übung anlegen</button>
        <button type="button" onClick={onClose}>Abbrechen</button>
      </div>
        </>
      )}
      </div>
    </Modal>
  );
}
