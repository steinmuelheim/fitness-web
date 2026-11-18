import { defaultSettings, type IsoInstant, type Workout } from '../domain/model';
import { parseExport, toJson, type ExportFile } from '../data/exportFile';
import type { FitnessRepository } from '../data/repository';
import { ConflictError, type GitHubGateway } from './github';
import { mergeSync, type SyncData } from './merge';

export interface SyncResult { downloadedWorkouts: number; uploadedWorkouts: number; at: IsoInstant }

/** The sync file (or the local merge result) is not valid. The message never contains file content. */
export class SyncDataError extends Error {
  constructor(message: string) { super(message); this.name = 'SyncDataError'; }
}

export const MAX_ATTEMPTS = 3;
export const DEFAULT_BACKOFF_MS = [400, 1200];
const realSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export interface RunSyncOptions { sleep?: (ms: number) => Promise<void>; backoffMs?: number[] }
export const LAST_SYNC_AT = 'lastSyncAt';

const ms = (iso: string): number => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? -Infinity : t;
};
const byString = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Canonical JSON for comparisons and upload: validated + normalised by parseExport
 * (fixed key order, running workouts dropped), entries sorted like mergeSync sorts them.
 * Returns null when the data does not pass validation.
 */
function canonical(d: SyncData): { json: string; file: ExportFile } | null {
  const p = parseExport(toJson({ formatVersion: 2, ...d }));
  if (!p.ok) return null;
  const f = p.file;
  const file: ExportFile = {
    formatVersion: 2,
    exercises: [...f.exercises].sort((a, b) => byString(a.id, b.id)),
    workouts: [...f.workouts].sort((a, b) => byString(a.id, b.id)),
    settings: f.settings,
    deleted: [...f.deleted].sort((a, b) => byString(a.kind, b.kind) || byString(a.id, b.id)),
  };
  return { json: toJson(file), file };
}

/** Workouts in `merged` that are new to `base` or newer than base's copy. */
function newerThan(merged: Workout[], base: Workout[]): Workout[] {
  const byId = new Map(base.map((w) => [w.id, w]));
  return merged.filter((w) => {
    const b = byId.get(w.id);
    return !b || ms(w.updatedAt) > ms(b.updatedAt);
  });
}

const emptyRemote = (): SyncData => ({ exercises: [], workouts: [], settings: defaultSettings(), deleted: [] });

/**
 * Snapshot → read remote → merge → apply locally (one transaction, never overwrites changes made
 * since the snapshot) → write remote only if the content changed. On ConflictError the whole
 * cycle repeats with a fresh snapshot, at most MAX_ATTEMPTS attempts in total.
 * Nothing in here logs; errors carry fixed messages from the gateway.
 */
export async function runSync(
  repo: FitnessRepository,
  gateway: GitHubGateway,
  deviceName: string,
  now: () => Date = () => new Date(),
  opts: RunSyncOptions = {},
): Promise<SyncResult> {
  const sleep = opts.sleep ?? realSleep;
  const backoff = opts.backoffMs ?? DEFAULT_BACKOFF_MS;
  const downloaded = new Set<string>();
  for (let attempt = 1; ; attempt++) {
    const snapshot = await repo.syncSnapshot();
    const remoteFile = await gateway.getFile();

    let remote: SyncData = emptyRemote();
    let remoteJson: string | null = null;
    // An existing but empty file counts as an empty remote; its sha is still used for the PUT.
    if (remoteFile && remoteFile.content.trim() !== '') {
      const parsed = parseExport(remoteFile.content);
      if (!parsed.ok) throw new SyncDataError(`Die Sync-Datei auf GitHub ist ungültig: ${parsed.error}`);
      remote = parsed.file;
      remoteJson = canonical(remote)?.json ?? null;
    }

    const merged = mergeSync(snapshot, remote);
    const out = canonical(merged);
    // Validate before changing anything: never store or upload what other devices would reject.
    if (!out) throw new SyncDataError('Die zusammengeführten Daten sind ungültig; es wurde nichts geändert');

    await repo.applySyncResult(snapshot, merged);
    for (const w of newerThan(merged.workouts, snapshot.workouts)) downloaded.add(w.id);

    let uploaded = 0;
    if (remoteJson !== out.json) {
      try {
        await gateway.putFile(out.json, remoteFile?.sha ?? null, `Sync ${deviceName} ${now().toISOString()}`);
      } catch (e) {
        if (e instanceof ConflictError && attempt < MAX_ATTEMPTS) {
          await sleep(backoff[attempt - 1] ?? backoff[backoff.length - 1] ?? 0);
          continue;
        }
        throw e;
      }
      uploaded = newerThan(merged.workouts, remote.workouts).length;
    }

    const at = now().toISOString();
    await repo.setMeta(LAST_SYNC_AT, at);
    return { downloadedWorkouts: downloaded.size, uploadedWorkouts: uploaded, at };
  }
}
