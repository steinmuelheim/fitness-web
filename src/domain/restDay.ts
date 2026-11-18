import { addDays, dayDiff, weekStart } from './dates';
import type { LocalDate } from './model';

export interface RestStatus { restDays: number; required: number; atRisk: boolean }

/**
 * Weekly rest-day status.
 *
 * restDays = days Monday..yesterday of the current week without training.
 * remainingPotential = days from today to Sunday; today counts only if untrained,
 * every later day counts.
 * atRisk = restDays < required && remainingPotential > 0 && remainingPotential <= required - restDays.
 *
 * The `remainingPotential > 0` guard is a ruling from the Android build: if no potential rest
 * day is left (e.g. trained on Sunday with no rest day yet) the week has failed, it is not
 * "at risk". atRisk only warns about the still-recoverable case.
 */
export function restStatus(today: LocalDate, anyTrainedDays: Set<LocalDate>, required: number): RestStatus {
  const monday = weekStart(today);
  const elapsed = dayDiff(monday, today);
  let restDays = 0;
  for (let i = 0; i < elapsed; i++) {
    if (!anyTrainedDays.has(addDays(monday, i))) restDays++;
  }
  const remainingPotential = 6 - elapsed + (anyTrainedDays.has(today) ? 0 : 1);
  const atRisk = restDays < required && remainingPotential > 0 && remainingPotential <= required - restDays;
  return { restDays, required, atRisk };
}
