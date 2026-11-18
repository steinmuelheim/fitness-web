import { useState } from 'react';
import { ROUTES, useGuardedNavigate } from '../../app/nav';
import { weekdayShort } from '../../domain/dates';
import {
  GROUP_META, MUSCLE_GROUPS, SECTION_LABEL,
  type Exercise, type ExerciseKind, type Section,
} from '../../domain/model';
import type { WeightBest } from '../../domain/records';
import type { GroupCard } from '../../domain/weekStatus';
import { formatWeight } from '../format';
import type { HomeState } from './homeState';
import { useHomeState } from './useHomeState';
import './home.css';

const SECTIONS: Section[] = ['PUSH', 'PULL', 'LEGS_CORE'];

function formatBest(kind: ExerciseKind, b: WeightBest): string {
  return kind === 'REPS_ONLY' ? `${b.reps} Wdh.` : `${formatWeight(b.weightKg)} kg × ${b.reps}`;
}
/** dd.MM. */
function dayMonth(d: string): string {
  const [, m, day] = d.split('-');
  return `${day}.${m}.`;
}

export function startButtonText(s: Pick<HomeState, 'hasRunningWorkout' | 'runningSince'>): string {
  if (!s.hasRunningWorkout) return '+ Training starten';
  if (s.runningSince) return `Training fortsetzen (vom ${weekdayShort(s.runningSince)} ${dayMonth(s.runningSince)})`;
  return 'Training fortsetzen';
}

function cardView(card: GroupCard): { text: string; tone: 'green' | 'orange' | 'grey' } {
  const s = card.state;
  switch (s.kind) {
    case 'done': return { text: `${card.daysThisWeek}/${card.goal} ✓`, tone: 'green' };
    case 'open': return { text: `${card.daysThisWeek}/${card.goal} offen`, tone: 'orange' };
    case 'inProgress': return { text: `heute ${s.setsToday}/${s.needed} Sätze`, tone: 'orange' };
    case 'pause': return { text: `Pause, ab ${weekdayShort(s.resumeOn)} wieder`, tone: 'grey' };
  }
}

function GroupCardView({ card }: { card: GroupCard }) {
  const { text, tone } = cardView(card);
  const label = GROUP_META[card.group].label;
  const filled = Math.min(card.daysThisWeek, card.goal);
  const dots = '●'.repeat(filled) + '○'.repeat(Math.max(card.goal - card.daysThisWeek, 0));
  return (
    <div className={`home-card tone-${tone}`} data-testid={`card_${card.group}`} role="group" aria-label={`${label}, ${text}`}>
      <div className="home-card-head">
        <span className="home-card-label">{label}</span>
        <span className="home-card-dots" aria-hidden="true">{dots}</span>
      </div>
      <div className="home-card-state" aria-hidden="true">{text}</div>
    </div>
  );
}

function RecordRow({ exercise, top, allWeights, onHistory }: {
  exercise: Exercise; top: WeightBest; allWeights: WeightBest[]; onHistory: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className="home-record">
      <button type="button" className="home-record-row" data-testid={`record_${exercise.id}`}
        aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="home-record-name">
          <span>{exercise.name}</span>
          <small>{dayMonth(top.date)}</small>
        </span>
        <strong>{formatBest(exercise.kind, top)}</strong>
      </button>
      {open && (
        <div className="home-record-detail">
          <ul>
            {allWeights.map((w) => <li key={w.weightKg}>{formatBest(exercise.kind, w)}</li>)}
          </ul>
          <button type="button" data-testid={`history_${exercise.id}`} onClick={onHistory}>Verlauf</button>
        </div>
      )}
    </li>
  );
}

export default function HomeScreen({ nowFn }: { nowFn?: () => Date } = {}) {
  const { go } = useGuardedNavigate();
  const state = useHomeState(nowFn);
  if (state === null) return <main className="home"><p className="home-loading">Lädt …</p></main>;

  const { rest } = state;
  const reached = rest.restDays >= rest.required;
  return (
    <main className="home">
      <header className="home-header">
        <h1>Diese Woche</h1>
        <small>Mo–So</small>
        <button type="button" className="home-gear" data-testid="btn_settings" aria-label="Einstellungen"
          onClick={() => go(ROUTES.settings)}>⚙</button>
      </header>
      <div className={`home-rest${rest.atRisk ? ' warn' : ''}`}>
        <span>{`Ruhetag: ${rest.restDays}/${rest.required}${reached ? ' ✓' : ''}`}</span>
        {rest.atRisk && <span className="home-rest-hint">Ruhetag bald nötig</span>}
      </div>
      {SECTIONS.map((section) => (
        <section key={section} aria-labelledby={`sec_${section}`}>
          <h2 id={`sec_${section}`}>{SECTION_LABEL[section]}</h2>
          <div className="home-grid">
            {MUSCLE_GROUPS.filter((g) => GROUP_META[g].section === section).map((g) => {
              const card = state.cards.find((c) => c.group === g);
              return card ? <GroupCardView key={g} card={card} /> : null;
            })}
          </div>
        </section>
      ))}
      <h2>Rekorde</h2>
      <ul className="home-records" data-testid="records_list" style={{ height: 210, overflowY: 'auto' }}>
        {state.records.length === 0 && <li className="home-empty">Noch keine Rekorde</li>}
        {state.records.map((r) => (
          <RecordRow key={r.exercise.id} exercise={r.exercise} top={r.top} allWeights={r.allWeights}
            onHistory={() => go(ROUTES.exerciseHistory(r.exercise.id))} />
        ))}
      </ul>
      <div className="home-actions">
        <button type="button" className="primary" data-testid="btn_start" onClick={() => go(ROUTES.workout)}>
          {startButtonText(state)}
        </button>
        <button type="button" data-testid="btn_quick" onClick={() => go(ROUTES.quickNew)}>Training als erledigt eintragen</button>
        <button type="button" data-testid="btn_workouts" onClick={() => go(ROUTES.workouts)}>Trainings</button>
      </div>
    </main>
  );
}
