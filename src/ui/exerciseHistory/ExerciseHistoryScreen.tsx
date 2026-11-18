import { useParams } from 'react-router-dom';
import { ROUTES, useGuardedNavigate } from '../../app/nav';
import { GROUP_META } from '../../domain/model';
import { LineChart } from './LineChart';
import { formatValue, useExerciseHistory, type Metric } from './useExerciseHistory';
import './history-chart.css';

const CHIPS: { metric: Metric; testId: string; label: string }[] = [
  { metric: 'E1RM', testId: 'metric_toggle_e1rm', label: 'Geschätztes Maximum' },
  { metric: 'WEIGHT', testId: 'metric_toggle_weight', label: 'Höchstes Gewicht' },
];

export default function ExerciseHistoryScreen() {
  const { exerciseId = '' } = useParams<{ exerciseId: string }>();
  const { popIfCurrent } = useGuardedNavigate();
  const h = useExerciseHistory(exerciseId);
  const withUnit = (v: number) => `${formatValue(v)} ${h.status === 'ready' ? h.unit : ''}`;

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
          {!h.repsOnly && (
            <div className="hist-toggle" role="group" aria-label="Kennzahl">
              {CHIPS.map(c => (
                <button key={c.metric} type="button" className="hist-chip" data-testid={c.testId}
                  aria-pressed={h.metric === c.metric} onClick={() => h.setMetric(c.metric)}>{c.label}</button>
              ))}
            </div>
          )}
          {h.latest !== null && h.best !== null && (
            <p className="hist-values" data-testid="history_values">Letzter Wert: {withUnit(h.latest)} · Bestwert: {withUnit(h.best)}</p>
          )}
          {!h.hasChart ? (
            <p className="hist-empty" data-testid="history_too_little_data">Noch zu wenig Daten</p>
          ) : (
            <>
              {h.stagnating ? (
                <p className="hist-hint hist-hint-warn" data-testid="history_stagnation_hint">Seit {h.withoutProgress} Trainings kein Fortschritt</p>
              ) : h.newBest ? (
                <p className="hist-hint hist-hint-best" data-testid="history_best_hint">Neuer Bestwert im letzten Training</p>
              ) : null}
              <LineChart values={h.values} dates={h.dates} description={h.description} integerOnly={h.repsOnly} />
            </>
          )}
        </>
      )}
    </main>
  );
}
