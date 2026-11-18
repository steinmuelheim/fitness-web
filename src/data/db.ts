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
      tombstones: 'id',
      secrets: 'key',
      meta: 'key',
    });
  }
}
