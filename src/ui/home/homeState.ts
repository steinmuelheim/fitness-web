import { anyTrainingDays } from '../../domain/counting';
import { newestRunning, type Exercise, type LocalDate, type Settings, type Workout } from '../../domain/model';
import { bestsByWeight, type WeightBest } from '../../domain/records';
import { restStatus, type RestStatus } from '../../domain/restDay';
import { weekCards, type GroupCard } from '../../domain/weekStatus';

export interface ExerciseRecord { exercise: Exercise; top: WeightBest; allWeights: WeightBest[] }
export interface HomeState {
  cards: GroupCard[];
  rest: RestStatus;
  records: ExerciseRecord[];
  /** Start date of the running workout, only when older than today. */
  runningSince: LocalDate | null;
  hasRunningWorkout: boolean;
}

const byName = (a: Exercise, b: Exercise) =>
  a.name.localeCompare(b.name, 'de') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function computeHomeState(
  today: LocalDate,
  workouts: Workout[],
  exercises: Exercise[],
  settings: Settings,
): HomeState {
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const records: ExerciseRecord[] = [];
  for (const ex of [...exercises].filter((e) => !e.archived).sort(byName)) {
    const allWeights = bestsByWeight(ex, workouts);
    if (allWeights.length > 0) records.push({ exercise: ex, top: allWeights[0], allWeights });
  }
  // the same one /training resumes: newest by startedAt (then id)
  const running = newestRunning(workouts) ?? undefined;
  return {
    cards: weekCards(today, workouts, byId, settings),
    rest: restStatus(today, anyTrainingDays(workouts), settings.minRestDaysPerWeek),
    records,
    runningSince: running !== undefined && running.date < today ? running.date : null,
    hasRunningWorkout: running !== undefined,
  };
}
