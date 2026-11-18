import type { Exercise, Settings, Tombstone, Workout } from '../domain/model';
import type { ExportFile } from '../data/exportFile';

export type SyncData = Pick<ExportFile, 'exercises' | 'workouts' | 'settings' | 'deleted'>;

/** Instant in ms; unparseable values sort before everything real. */
const ms = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? -Infinity : t;
};

const byString = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Union by id; newer updatedAt wins, tie keeps the local entry. */
function unionNewer<T extends { id: string; updatedAt: string }>(local: T[], remote: T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const e of local) {
    const cur = out.get(e.id);
    if (!cur || ms(e.updatedAt) > ms(cur.updatedAt)) out.set(e.id, e);
  }
  for (const e of remote) {
    const cur = out.get(e.id);
    // Remote replaces only when strictly newer, so a tie keeps local.
    if (!cur || ms(e.updatedAt) > ms(cur.updatedAt)) out.set(e.id, e);
  }
  return out;
}

const tombKey = (t: Pick<Tombstone, 'kind' | 'id'>): string => `${t.kind}\u0000${t.id}`;

function unionTombstones(local: Tombstone[], remote: Tombstone[]): Map<string, Tombstone> {
  const out = new Map<string, Tombstone>();
  for (const t of [...local, ...remote]) {
    const cur = out.get(tombKey(t));
    if (!cur || ms(t.deletedAt) > ms(cur.deletedAt)) out.set(tombKey(t), t);
  }
  return out;
}

/** Applies tombstones of one kind. Returns surviving entries; records tombstones to drop. */
function applyTombstones<T extends { id: string; updatedAt: string }>(
  kind: Tombstone['kind'],
  entries: Map<string, T>,
  tombs: Map<string, Tombstone>,
  dropped: Set<string>,
): T[] {
  const out: T[] = [];
  for (const e of entries.values()) {
    const t = tombs.get(tombKey({ kind, id: e.id }));
    if (t && ms(e.updatedAt) <= ms(t.deletedAt)) continue;
    if (t) dropped.add(tombKey(t));
    out.push(e);
  }
  return out;
}

export function mergeSync(local: SyncData, remote: SyncData): SyncData {
  const finished = (ws: Workout[]) => ws.filter((w) => w.finishedAt !== null);
  const tombs = unionTombstones(local.deleted, remote.deleted);
  const dropped = new Set<string>();

  const exercises = applyTombstones<Exercise>(
    'exercise',
    unionNewer(local.exercises, remote.exercises),
    tombs,
    dropped,
  );
  const workouts = applyTombstones<Workout>(
    'workout',
    unionNewer(finished(local.workouts), finished(remote.workouts)),
    tombs,
    dropped,
  );

  const settings: Settings = ms(remote.settings.updatedAt) > ms(local.settings.updatedAt) ? remote.settings : local.settings;

  return {
    exercises: exercises.map((e) => structuredClone(e)).sort((a, b) => byString(a.id, b.id)),
    workouts: workouts.map((w) => structuredClone(w)).sort((a, b) => byString(a.id, b.id)),
    settings: structuredClone(settings),
    deleted: [...tombs.entries()]
      .filter(([k]) => !dropped.has(k))
      .map(([, t]) => ({ ...t }))
      .sort((a, b) => byString(a.kind, b.kind) || byString(a.id, b.id)),
  };
}
