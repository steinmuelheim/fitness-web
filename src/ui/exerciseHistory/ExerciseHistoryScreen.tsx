import { useParams } from 'react-router-dom';
import { ROUTES, useGuardedNavigate } from '../../app/nav';
import { GROUP_META } from '../../domain/model';
import { LineChart } from './LineChart';
import { formatValue, useExerciseHistory } from './useExerciseHistory';
import './history-chart.css';

export default function ExerciseHistoryScreen() {
  const { exerciseId = '' } = useParams<{ exerciseId: string }>();
  const { popIfCurrent } = useGuardedNavigate();
  const h = useExerciseHistory(exerciseId);

  return (
    <main className="hist">
      <button type="button" className="hist-back" data-testid="btn_back" onClick={() => popIfCurrent(ROUTES.exerciseHistory(exerciseId))}>‹ Zurück</button>
      {h.status === 'loading' && <p className="hist-empty">Lädt …</p>}
      {h.status === 'error' && <p className="hist-empty" data-testid="history_error">Verlauf konnte nicht geladen werden.</p>}
      {h.status === 'notFound' && <p className="hist-empty" data-testid="history_not_found">Übung nicht gefunden</p>}
      {h.status === 'ready' && (
        <>
          <h1 className="hist-title" data-testid="history_title">{h.exercise.name}</h1>
          <p className="hist-group" data-testid="history_group">{GROUP_META[h.exercise.group].label.toLocaleUpperCase('de')}</p>
          {h.hasChart && (h.stagnating ? (
            <p className="hist-hint hist-hint-warn" data-testid="history_stagnation_hint">Seit {h.withoutProgress} Trainings kein Fortschritt</p>
          ) : h.newBest ? (
            <p className="hist-hint hist-hint-best" data-testid="history_best_hint">Neuer Bestwert im letzten Training</p>
          ) : null)}
          {h.series.map(sr => (
            <section key={sr.key} className="hist-section" aria-labelledby={`history_heading_${sr.key}`}>
              <h2 className="hist-heading" id={`history_heading_${sr.key}`} data-testid={`history_heading_${sr.key}`}>{sr.heading}</h2>
              {sr.latest !== null && sr.best !== null && (
                <p className="hist-values" data-testid={`history_values_${sr.key}`}>
                  Letzter Wert: {formatValue(sr.latest)} {sr.unit} · Bestwert: {formatValue(sr.best)} {sr.unit}
                </p>
              )}
              {h.hasChart && (
                <LineChart values={sr.values} dates={h.dates} description={sr.description} integerOnly={sr.key === 'reps'}
                  testId={`history_chart_${sr.key}`} />
              )}
            </section>
          ))}
          {!h.hasChart && <p className="hist-empty" data-testid="history_too_little_data">Noch zu wenig Daten</p>}
        </>
      )}
    </main>
  );
}
