import { useRef, useState } from 'react';
import { ROUTES, useGuardedNavigate } from '../../app/nav';
import { GROUP_META, MUSCLE_GROUPS, type Exercise, type ExerciseKind, type MuscleGroup } from '../../domain/model';
import { Banner, ConfirmDialog, Modal } from '../workout/parts';
import { checkName, displayName, NAME_ERROR_TEXT } from './exerciseRules';
import { useExerciseManager, type ExerciseController } from './useExerciseManager';
import './settings.css';

const KIND_LABEL: Record<ExerciseKind, string> = { WEIGHT_REPS: 'Gewicht + Wdh.', REPS_ONLY: 'Nur Wdh.' };

function ExerciseForm({ existing, all, kindLocked, controller, onClose }: {
  existing: Exercise | null; all: Exercise[]; kindLocked: boolean; controller: ExerciseController; onClose: () => void;
}) {
  const [name, setName] = useState(existing?.name ?? '');
  const [touched, setTouched] = useState(existing !== null);
  const [group, setGroup] = useState<MuscleGroup>(existing?.group ?? 'CHEST');
  const [kind, setKind] = useState<ExerciseKind>(existing?.kind ?? 'WEIGHT_REPS');
  const [failed, setFailed] = useState<string | null>(null);
  const [kindRefused, setKindRefused] = useState(false);
  const busy = useRef(false);
  const error = checkName(name, all, existing?.id);

  const submit = async () => {
    if (busy.current || error) return;
    busy.current = true; // synchronous guard against a double tap
    try {
      const res = existing
        ? await controller.update(existing.id, {
          ...(displayName(name) !== existing.name ? { name } : {}),
          ...(group !== existing.group ? { group } : {}),
          ...(kind !== existing.kind ? { kind } : {}),
        })
        : await controller.create(name, group, kind);
      if (res.ok) onClose();
      else if (res.error === 'blank' || res.error === 'duplicate') setFailed(NAME_ERROR_TEXT[res.error]);
      else if (res.error === 'kind_locked') { setKindRefused(true); setKind(existing!.kind); } // nothing was saved
      else if (res.error === 'missing') setFailed('Übung nicht gefunden.');
    } catch {
      setFailed('Speichern fehlgeschlagen. Bitte erneut versuchen.');
    } finally { busy.current = false; }
  };

  return (
    <Modal title={existing ? 'Übung bearbeiten' : 'Neue Übung'} onClose={onClose} testId="exercise_form">
      <form className="modal-form" onSubmit={e => { e.preventDefault(); void submit(); }}>
        <label className="field">Name
          <input data-testid="exercise_name_field" data-autofocus value={name} autoComplete="off"
            aria-invalid={touched && error !== null} onChange={e => { setName(e.target.value); setTouched(true); setFailed(null); }} />
        </label>
        {touched && error && <p className="field-error" role="alert" data-testid="name_error">{NAME_ERROR_TEXT[error]}</p>}
        {failed && !(touched && error) && <p className="field-error" role="alert" data-testid="save_error">{failed}</p>}
        <label className="field">Gruppe
          <select data-testid="exercise_group" value={group} onChange={e => setGroup(e.target.value as MuscleGroup)}>
            {MUSCLE_GROUPS.map(g => <option key={g} value={g}>{GROUP_META[g].label}</option>)}
          </select>
        </label>
        {existing && <p className="field-hint">Wirkt rückwirkend auf alle bisherigen Trainings</p>}
        <fieldset className="kind" disabled={kindLocked || kindRefused}>
          <legend>Art</legend>
          <label><input type="radio" name="kind" data-testid="exercise_kind_weight" checked={kind === 'WEIGHT_REPS'}
            onChange={() => setKind('WEIGHT_REPS')} /> {KIND_LABEL.WEIGHT_REPS}</label>
          <label><input type="radio" name="kind" data-testid="exercise_kind_reps" checked={kind === 'REPS_ONLY'}
            onChange={() => setKind('REPS_ONLY')} /> {KIND_LABEL.REPS_ONLY}</label>
        </fieldset>
        {(kindLocked || kindRefused) && <p className="field-hint" data-testid="kind_locked_reason">Art nicht änderbar: es gibt bereits Sätze</p>}
        <div className="modal-actions">
          <button type="button" onClick={onClose}>Abbrechen</button>
          <button type="submit" className="primary" data-testid="btn_exercise_save" disabled={error !== null}>Speichern</button>
        </div>
      </form>
    </Modal>
  );
}

export default function ExerciseManagerScreen({ newId }: { newId?: () => string } = {}) {
  const { popIfCurrent } = useGuardedNavigate();
  const m = useExerciseManager(newId);
  const [form, setForm] = useState<{ existing: Exercise | null } | null>(null);
  const [pendingArchive, setPendingArchive] = useState<Exercise | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const archive = (e: Exercise) => {
    setPendingArchive(null);
    setActionError(null);
    m.controller.archive(e.id).catch(() => setActionError('Archivieren fehlgeschlagen. Bitte erneut versuchen.'));
  };
  const restore = (e: Exercise) => {
    setActionError(null);
    m.controller.restore(e.id).then(
      r => { if (!r.ok) setActionError(r.error === 'duplicate' ? 'Wiederherstellen nicht möglich: Name existiert bereits' : 'Wiederherstellen fehlgeschlagen.'); },
      () => setActionError('Wiederherstellen fehlgeschlagen. Bitte erneut versuchen.'),
    );
  };

  return (
    <main className="exercises">
      <header className="exercises-header">
        <button type="button" className="exercises-back" data-testid="btn_back" onClick={() => popIfCurrent(ROUTES.exerciseManager)}>‹ Zurück</button>
        <h1>Übungen</h1>
        <button type="button" className="exercises-new" data-testid="btn_new_exercise" onClick={() => setForm({ existing: null })}>Neue Übung</button>
      </header>
      {m.loadError && <Banner tone="error" testId="manager_error">Übungen konnten nicht geladen werden.</Banner>}
      {actionError && <Banner tone="error" testId="action_error">{actionError}</Banner>}
      {!m.ready ? (
        !m.loadError && <p className="exercises-empty">Lädt …</p>
      ) : (
        <>
          {m.groups.length === 0 && <p className="exercises-empty" data-testid="exercises_empty">Keine Übungen vorhanden</p>}
          {m.groups.map(({ group, items }) => (
            <section key={group} className="exercises-group" aria-labelledby={`gh_${group}`}>
              <h2 id={`gh_${group}`}>{GROUP_META[group].label}</h2>
              <ul className="exercises-list">
                {items.map(e => (
                  <li key={e.id} className="exercise-row">
                    <button type="button" className="exercise-edit" data-testid={`exercise_${e.id}`} onClick={() => setForm({ existing: e })}>
                      <span>{e.name}</span>
                      {e.kind === 'REPS_ONLY' && <span className="exercise-sub"> · Nur Wdh.</span>}
                    </button>
                    <button type="button" className="exercise-action" data-testid={`btn_archive_${e.id}`}
                      aria-label={`${e.name} archivieren`} onClick={() => setPendingArchive(e)}>Archivieren</button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {m.archived.length > 0 && (
            <section className="exercises-group">
              <button type="button" className="archived-toggle" data-testid="archived_toggle" aria-expanded={showArchived}
                aria-controls="archived_list" onClick={() => setShowArchived(v => !v)}>
                {`Archiviert (${m.archived.length}) ${showArchived ? '▾' : '▸'}`}
              </button>
              {showArchived && (
                <ul className="exercises-list" id="archived_list">
                  {m.archived.map(e => (
                    <li key={e.id} className="exercise-row">
                      <span className="exercise-edit" data-testid={`archived_${e.id}`}>
                        {e.name}<span className="exercise-sub"> · {GROUP_META[e.group].label}</span>
                      </span>
                      <button type="button" className="exercise-action" data-testid={`btn_restore_${e.id}`}
                        aria-label={`${e.name} wiederherstellen`} onClick={() => restore(e)}>Wiederherstellen</button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
      {form && (
        <ExerciseForm key={form.existing?.id ?? 'new'} existing={form.existing} all={m.all}
          kindLocked={form.existing !== null && m.withSets.has(form.existing.id)}
          controller={m.controller} onClose={() => setForm(null)} />
      )}
      {pendingArchive && (
        <ConfirmDialog title={`${pendingArchive.name} archivieren?`}
          message="Die Übung erscheint nicht mehr in der Auswahl. Bisherige Trainings und der Verlauf bleiben erhalten."
          confirmLabel="Archivieren" confirmTestId="btn_archive_confirm" cancelTestId="btn_archive_cancel"
          onCancel={() => setPendingArchive(null)} onConfirm={() => archive(pendingArchive)} />
      )}
    </main>
  );
}
