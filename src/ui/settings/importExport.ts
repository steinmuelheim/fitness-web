import {
  dedupeById, mergeImport, parseExport, planImport, planReplace, replaceImport, toJson,
  type ExportFile, type ImportPlan, type ReplacePlan,
} from '../../data/exportFile';
import { ImportBaseChangedError, type FitnessRepository } from '../../data/repository';

export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
const MAX_ATTEMPTS = 3;

const pad = (n: number) => String(n).padStart(2, '0');
/** `fitness-export-YYYY-MM-DD.json` with the LOCAL date. */
export function exportFileName(now: Date): string {
  return `fitness-export-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

export interface BuiltExport { json: string; filename: string; counts: { exercises: number; workouts: number }; runningWorkoutExcluded: boolean }

export async function buildExport(repo: FitnessRepository, now: () => Date = () => new Date()): Promise<BuiltExport> {
  const { snapshot: snap, runningWorkoutIds } = await repo.importContext();
  return {
    runningWorkoutExcluded: runningWorkoutIds.size > 0,
    json: toJson(snap),
    filename: exportFileName(now()),
    counts: { exercises: snap.exercises.length, workouts: snap.workouts.length },
  };
}

/** Browser download through a temporary `<a download>`; the object URL is revoked shortly after the click. */
export function downloadTextFile(
  name: string, text: string,
  env: { doc?: Document; url?: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>; setTimer?: (f: () => void, ms: number) => unknown } = {},
): void {
  const doc = env.doc ?? document;
  const url = env.url ?? URL;
  const setTimer = env.setTimer ?? ((f, ms) => setTimeout(f, ms));
  const href = url.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }));
  try {
    const a = doc.createElement('a');
    a.href = href;
    a.download = name;
    a.style.display = 'none';
    doc.body.appendChild(a);
    try { a.click(); } finally { a.remove(); }
  } finally {
    // revoked after the click has been handled (an immediate revoke can cancel the download in Safari)
    setTimer(() => url.revokeObjectURL(href), 1000);
  }
}

export type PlannedState = {
  kind: 'planned'; plan: ImportPlan; dropped: number; runningWorkoutExists: boolean; incoming: ExportFile;
};
export type ImportState =
  | { kind: 'idle' }
  | PlannedState
  | { kind: 'confirmReplace'; planned: PlannedState; replace: ReplacePlan; runningWorkoutExists: boolean; changed: boolean }
  | { kind: 'done'; summary: string }
  | { kind: 'error'; message: string };

export interface ImportView { state: ImportState; busy: boolean }

export interface ImportOptions {
  now?: () => Date;
  readFile?: (file: Blob) => Promise<string>;
}

const messageOf = (e: unknown): string => (e instanceof Error && e.message ? e.message : String(e));

function defaultReadFile(file: Blob): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error('Lesefehler'));
    r.readAsText(file, 'utf-8');
  });
}

/**
 * Import state machine: idle -> planned -> confirmReplace -> done | error. Nothing is written before a confirm.
 * Merge and replace read a FRESH snapshot at confirm time (never the one used for the plan) and write it with a
 * compare-and-swap (`applyImportResult(result, base)`), retrying if the data changed in between. Never throws.
 */
export class ImportController {
  private view: ImportView = { state: { kind: 'idle' }, busy: false };
  private readonly listeners = new Set<() => void>();
  /** Bumped by every start/cancel so a slow earlier operation cannot overwrite a newer state. */
  private token = 0;
  /** Synchronous guard: set before the first await, so a second activation in the same tick is ignored. */
  private working: 'none' | 'requesting' | 'applying' = 'none';
  private readonly now: () => Date;
  private readonly readFile: (file: Blob) => Promise<string>;

  constructor(private readonly repo: FitnessRepository, opts: ImportOptions = {}) {
    this.now = opts.now ?? (() => new Date());
    this.readFile = opts.readFile ?? defaultReadFile;
  }

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  };
  getView = (): ImportView => this.view;
  get state(): ImportState { return this.view.state; }

  private set(state: ImportState, working: 'none' | 'requesting' | 'applying' = this.working): void {
    this.working = working;
    this.view = { state, busy: working !== 'none' };
    for (const l of [...this.listeners]) l();
  }
  private setBusy(working: 'none' | 'requesting' | 'applying'): void { this.set(this.view.state, working); }

  /** Reads the chosen file (size is checked BEFORE reading and parsing) and plans the import. */
  async startFromFile(file: Blob): Promise<void> {
    if (this.working === 'applying') return;
    const token = ++this.token;
    if (file.size > MAX_IMPORT_BYTES) { this.set({ kind: 'error', message: 'Datei zu groß (höchstens 20 MB)' }, 'none'); return; }
    let text: string;
    try {
      text = await this.readFile(file);
    } catch (e) {
      if (token === this.token) this.set({ kind: 'error', message: `Datei konnte nicht gelesen werden: ${messageOf(e)}` }, 'none');
      return;
    }
    if (token !== this.token) return;
    await this.plan(text, token);
  }

  async start(text: string): Promise<void> {
    if (this.working === 'applying') return;
    await this.plan(text, ++this.token);
  }

  private async plan(text: string, token: number): Promise<void> {
    try {
      if (text.length > MAX_IMPORT_BYTES) { this.set({ kind: 'error', message: 'Datei zu groß (höchstens 20 MB)' }, 'none'); return; }
      const parsed = parseExport(text);
      if (!parsed.ok) { this.set({ kind: 'error', message: parsed.error }, 'none'); return; }
      const { file: incoming, dropped } = dedupeById(parsed.file);
      const ctx = await this.repo.importContext();
      if (token !== this.token) return;
      this.set({
        kind: 'planned', plan: effectiveMerge(ctx.snapshot, incoming, ctx.runningWorkoutIds).plan, dropped,
        runningWorkoutExists: ctx.runningWorkoutIds.size > 0, incoming,
      }, 'none');
    } catch (e) {
      if (token === this.token) this.set({ kind: 'error', message: `Import fehlgeschlagen: ${messageOf(e)}` }, 'none');
    }
  }

  /** Default path: existing entries win, new ones are added. Fresh snapshot at confirm time. */
  async chooseMerge(): Promise<void> {
    const s = this.view.state;
    if (s.kind !== 'planned' || this.working !== 'none') return;
    await this.apply(s.incoming, 'merge', null);
  }

  /** First step of the destructive path: recomputes the counts from a fresh snapshot, nothing is written. */
  async requestReplace(): Promise<void> {
    const s = this.view.state;
    if (s.kind !== 'planned' || this.working !== 'none') return;
    const token = this.token;
    this.setBusy('requesting');
    try {
      const ctx = await this.repo.importContext();
      if (token !== this.token) return; // start/cancel superseded this request and has already reset the busy flag
      this.set({
        kind: 'confirmReplace', planned: s, changed: false, runningWorkoutExists: ctx.runningWorkoutIds.size > 0,
        replace: planReplace(ctx.snapshot, s.incoming, { keepExerciseIds: ctx.runningExerciseIds }),
      }, 'none');
    } catch (e) {
      if (token === this.token) this.set({ kind: 'error', message: `Import fehlgeschlagen: ${messageOf(e)}` }, 'none');
    }
  }

  async confirmReplace(): Promise<void> {
    const s = this.view.state;
    if (s.kind !== 'confirmReplace' || this.working !== 'none') return;
    await this.apply(s.planned.incoming, 'replace', s);
  }

  /** From the second confirmation back to the plan; changes nothing. */
  backToPlan(): void {
    const s = this.view.state;
    if (s.kind === 'confirmReplace' && this.working === 'none') this.set(s.planned);
  }

  /** From any state back to idle; changes nothing. Ignored while a write is in flight (it cannot be taken back). */
  cancel(): void {
    if (this.working === 'applying') return;
    this.token++;
    this.set({ kind: 'idle' }, 'none');
  }

  private async apply(incoming: ExportFile, mode: 'merge' | 'replace', shown: Extract<ImportState, { kind: 'confirmReplace' }> | null): Promise<void> {
    const token = this.token;
    this.setBusy('applying');
    let next: ImportState;
    try {
      next = await this.attempt(incoming, mode, shown);
    } catch (e) {
      next = { kind: 'error', message: `Import fehlgeschlagen: ${messageOf(e)}` };
    }
    if (token === this.token) this.set(next, 'none');
    else this.setBusy('none');
  }

  private async attempt(
    incoming: ExportFile, mode: 'merge' | 'replace', shown: Extract<ImportState, { kind: 'confirmReplace' }> | null,
  ): Promise<ImportState> {
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      const ctx = await this.repo.importContext(); // fresh, never the snapshot used for the plan
      const base = ctx.snapshot;
      const nowIso = this.now().toISOString();
      let result: ExportFile;
      if (mode === 'replace') {
        const keepExerciseIds = ctx.runningExerciseIds;
        const replace = planReplace(base, incoming, { keepExerciseIds });
        const running = ctx.runningWorkoutIds.size > 0;
        if (shown && (!samePlan(replace, shown.replace) || running !== shown.runningWorkoutExists)) {
          // what the user confirmed is no longer what would happen: show the new numbers and ask again
          return { ...shown, replace, runningWorkoutExists: running, changed: true };
        }
        result = replaceImport(base, incoming, nowIso, { keepExerciseIds });
      } else {
        result = mergeImport(base, incoming, nowIso);
      }
      try {
        await this.repo.applyImportResult(result, base);
      } catch (e) {
        if (e instanceof ImportBaseChangedError) continue; // re-read, and for replace re-check the numbers
        throw e;
      }
      if (mode === 'replace') {
        const written = result.workouts.filter(w => !ctx.runningWorkoutIds.has(w.id)).length;
        return {
          kind: 'done',
          summary: `Import abgeschlossen: alle Daten ersetzt (${incoming.exercises.length} Übungen, ${written} Trainings)`,
        };
      }
      const p = effectiveMerge(base, incoming, ctx.runningWorkoutIds).plan;
      return {
        kind: 'done',
        summary: `Import abgeschlossen: ${p.newExercises} neue Übungen und ${p.newWorkouts} neue Trainings zusammengeführt, ${p.conflictingIds} Konflikte (vorhandene behalten)`,
      };
    }
    return { kind: 'error', message: 'Die Daten haben sich während des Imports mehrfach geändert. Es wurde nichts geändert; bitte erneut versuchen.' };
  }
}

const samePlan = (a: ReplacePlan, b: ReplacePlan): boolean =>
  a.removeExercises === b.removeExercises && a.removeWorkouts === b.removeWorkouts &&
  a.addExercises === b.addExercises && a.addWorkouts === b.addWorkouts;

/** planImport, but an incoming workout whose id belongs to a RUNNING workout is a conflict (it is skipped on write), not new. */
function effectiveMerge(base: ExportFile, incoming: ExportFile, runningWorkoutIds: ReadonlySet<string>): { plan: ImportPlan } {
  const p = planImport(base, incoming);
  const have = new Set(base.workouts.map(w => w.id));
  const collisions = incoming.workouts.filter(w => !have.has(w.id) && runningWorkoutIds.has(w.id)).length;
  return { plan: { ...p, newWorkouts: p.newWorkouts - collisions, conflictingIds: p.conflictingIds + collisions } };
}
