import { useState } from 'react';
import { ROUTES, useGuardedNavigate } from '../../app/nav';
import { useRepo } from '../../app/RepoContext';
import { GROUP_META } from '../../domain/model';
import { formatShortDate } from '../format';
import { Banner, ConfirmDialog } from '../workout/parts';
import { useWorkoutList, type WorkoutRow } from './useWorkoutList';
import './history.css';

export const setCountText = (n: number) => (n === 1 ? '1 Satz' : `${n} Sätze`);

function Row({ row, onDelete }: { row: WorkoutRow; onDelete: () => void }) {
  const { go } = useGuardedNavigate();
  const date = formatShortDate(row.date);
  return (
    <li className="history-row">
      <button type="button" className="history-row-main" data-testid={`workout_row_${row.id}`}
        onClick={() => go(row.isQuick ? ROUTES.quickEdit(row.id) : ROUTES.workoutDetail(row.id))}>
        <span className="history-date" data-testid={`row_date_${row.id}`}>{date}</span>
        {row.note !== null && <span data-testid={`row_note_${row.id}`}>{row.note}</span>}
        {row.groups.length > 0 && (
          <span className="history-sub" data-testid={`row_groups_${row.id}`}>{row.groups.map(g => GROUP_META[g].label).join(' · ')}</span>
        )}
        {!row.isQuick && <span className="history-sub" data-testid={`row_sets_${row.id}`}>{setCountText(row.setCount)}</span>}
      </button>
      <button type="button" className="history-delete" data-testid={`btn_delete_${row.id}`}
        aria-label={`Training vom ${date} löschen`} onClick={onDelete}>Löschen</button>
    </li>
  );
}

export default function WorkoutListScreen() {
  const { popIfCurrent } = useGuardedNavigate();
  const repo = useRepo();
  const { rows, error } = useWorkoutList();
  const [pending, setPending] = useState<string | null>(null);
  const [deleteFailed, setDeleteFailed] = useState(false);

  const confirmDelete = (id: string) => {
    setPending(null);
    setDeleteFailed(false);
    repo.deleteWorkout(id).catch(() => setDeleteFailed(true));
  };

  return (
    <main className="history">
      <header className="history-header">
        <button type="button" className="history-back" data-testid="btn_back" onClick={() => popIfCurrent(ROUTES.workouts)}>‹ Zurück</button>
        <h1>Trainings</h1>
      </header>
      {error && rows === null && <Banner tone="error" testId="list_error">Trainings konnten nicht geladen werden.</Banner>}
      {deleteFailed && <Banner tone="error" testId="delete_error">Löschen fehlgeschlagen. Bitte erneut versuchen.</Banner>}
      {rows === null ? (
        !error && <p className="history-empty">Lädt …</p>
      ) : rows.length === 0 ? (
        <p className="history-empty" data-testid="workouts_empty">Noch keine Trainings</p>
      ) : (
        <ul className="history-list">
          {rows.map(r => <Row key={r.id} row={r} onDelete={() => setPending(r.id)} />)}
        </ul>
      )}
      {pending !== null && (
        <ConfirmDialog title="Training löschen?" message="Das Training wird dauerhaft gelöscht."
          confirmLabel="Löschen" confirmTestId="btn_confirm_delete"
          onCancel={() => setPending(null)} onConfirm={() => confirmDelete(pending)} />
      )}
    </main>
  );
}
