import Dexie, { type Table } from 'dexie';
import type { Exercise, Settings, Tombstone, Workout } from '../domain/model';

export type SettingsRow = Settings & { id: 1 };
export interface KeyValue { key: string; value: string }

export class FitnessDb extends Dexie {
  exercises!: Table<Exercise, string>;
  workouts!: Table<Workout, string>;
  settings!: Table<SettingsRow, number>;
  tombstones!: Table<Tombstone, string>;
  secrets!: Table<KeyValue, string>;
  meta!: Table<KeyValue, string>;

  constructor(name = 'fitness') {
    super(name);
    this.version(1).stores({
      exercises: 'id',
      workouts: 'id, date, finishedAt',
      settings: 'id',
      // Keyed by id ALONE (not kind+id): an exercise and a workout tombstone with the same id would overwrite each
      // other. Ids are random UUIDs (starter exercises: name-based UUIDs), so this needs the same id for an exercise
      // and a workout, i.e. hand-edited files. Not migrated to [kind+id] by decision (final review); repository and
      // merge already compare kind+id in memory.
      tombstones: 'id',
      secrets: 'key',
      meta: 'key',
    });
  }
}
