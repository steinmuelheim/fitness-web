import { formatWeight, todayLocal } from '../../domain/dates';
import type { Exercise, ExerciseKind, IsoInstant, LocalDate, LoggedSet, MuscleGroup, Workout } from '../../domain/model';
import { beatsBest, bestsByWeight, isRecord, type WeightBest } from '../../domain/records';
import type { FitnessRepository, OwnWriteResult } from '../../data/repository';
import { checkName, displayName, NAME_ERROR_TEXT, type NameError } from '../settings/exerciseRules';
import { lastTimeSets, prefill } from './prefill';

export type WorkoutStatus = 'loading' | 'ready' | 'notFound' | 'closed';
/** Why the controller closed: own finish/leave/discard/dispose, or the workout was finished/deleted elsewhere. */
export type CloseReason = 'finished' | 'left' | 'deleted' | 'discarded' | 'disposed' | 'external';

export interface WorkoutState {
  status: WorkoutStatus;
  mode: 'live' | 'edit';
  workout: Workout | null;
  /** All known exercises incl. archived ones; ids in exerciseOrder may be missing (unknown exercise). */
  exercises: Map<string, Exercise>;
  /**
   * Record per exercise id of the workout: heaviest done set of earlier FINISHED workouts (most reps at equal weight;
   * REPS_ONLY: best reps with weightKg 0), null when there is none. Edit mode: only workouts before this one.
   */
  records: Record<string, WeightBest | null>;
  historyLoaded: boolean;
  /** Live mode: the running workout's start date when it is older than today. */
  staleSince: LocalDate | null;
  /** Live mode: start of the running workout (for the elapsed-time header). */
  elapsedStartedAt: IsoInstant | null;
  canUndo: boolean;
  /** Last save failed (the change stays in memory and is retried with the next change). */
  saveError: string | null;
  closedReason: CloseReason | null;
}

export interface WorkoutControllerOptions {
  /** Edit mode for this finished (non-quick) workout; without it: the running workout (resume or create). */
  workoutId?: string;
  now?: () => Date;
  today?: () => LocalDate;
  newId?: () => string;
}

/** A set can be ticked with reps > 0 and, for weight exercises, a weight. Unknown exercise (kind undefined): reps only. */
export function canTick(set: LoggedSet, kind: ExerciseKind | undefined): boolean {
  return set.reps > 0 && (kind !== 'WEIGHT_REPS' || set.weightKg !== null);
}

const UNDO_LIMIT = 10;
const SAVE_ERROR = 'Speichern fehlgeschlagen. Die nächste Änderung versucht es erneut.';
const EXTERNAL_ERROR = 'Dieses Training wurde inzwischen an anderer Stelle beendet oder gelöscht.';
const CHANGED_ERROR = 'Dieses Training wurde in einem anderen Tab oder durch den Abgleich geändert. Bitte neu öffnen.';
const NOT_OPEN = 'Kein Training geöffnet.';

/** Content of a workout without updatedAt, to skip writes that would not change the stored copy. */
const signature = (w: Workout): string => JSON.stringify([
  w.id, w.date, w.startedAt, w.finishedAt, w.exerciseOrder,
  w.sets.map(s => [s.id, s.exerciseId, s.weightKg, s.reps, s.done]), w.quick,
]);

/** Result of `createExercise`: the new exercise, or why it was not created (name rule, closed screen, failed write). */
export type CreateExerciseResult =
  | { ok: true; exercise: Exercise }
  | { ok: false; error: NameError | 'closed' | 'failed'; message: string | null };

/**
 * Controllers per repository (= per tab in the app) whose saves may still be running. A new controller waits for
 * them before it loads, so its compare-and-swap stamp is never older than a write of the SAME tab (remount right
 * after leaving the screen, edit screen reopened while the previous one still cleans up).
 */
const liveControllers = new WeakMap<FitnessRepository, Set<WorkoutController>>();

const sameSet = (a: LoggedSet, b: LoggedSet) =>
  a.id === b.id && a.exerciseId === b.exerciseId && a.weightKg === b.weightKg && a.reps === b.reps && a.done === b.done;

type Listener<T> = (v: T) => void;
export interface RecordCelebration { exerciseId: string; text: string }

function emitter<T>() {
  const ls = new Set<Listener<T>>();
  return {
    on(cb: Listener<T>): () => void { ls.add(cb); return () => { ls.delete(cb); }; },
    emit(v: T) { for (const l of [...ls]) l(v); },
  };
}

/**
 * Framework-agnostic logic of the workout screen (live logging and editing a finished workout).
 *
 * Every change updates the in-memory workout synchronously and queues a save. Saves run strictly one after the
 * other and always write the newest state (older queued saves are coalesced into it); a save whose content equals
 * what this controller last stored or loaded is skipped (no updatedAt stamp). All writes go through
 * `repo.writeOwnWorkout`, which only writes while the stored copy still is in the expected state, so a stale
 * screen (other tab, sync) can never resurrect a finished or deleted workout. finish/discard/leave queue their
 * final write behind all pending saves; after that nothing is written any more.
 *
 * Contract for the UI (13b, Task 15):
 * 1. Exits: the UI MUST call `leave()` explicitly on every real exit of edit mode (back button, `pagehide`/unload)
 *    and `finish()`/`discard()` for live mode. Edit mode may additionally opt in to `leaveOnDispose` (the detail
 *    screen does, for browser back / route changes): dispose() then runs the same leave() cleanup once. That is
 *    safe under React StrictMode because the simulated unmount happens while loading (nothing open yet) and a
 *    leave without changes writes nothing. The default is false. A delete flow must dispose WITHOUT cleanup
 *    (`leaveOnDispose = false` before `dispose()`), otherwise the cleanup would race the delete.
 *    Edit mode writes only if THIS SESSION CHANGED SOMETHING (`touched`: every mutation after load, e.g. addSet,
 *    deleteSet, toggleDone, updateSet with a real change, addExercise, removeExercise, undo): leave()/edit-mode
 *    finish()/the dispose cleanup then drops undone sets and exercises without done sets, and deletes the workout
 *    (with tombstone) when no done set remains. Merely viewing never writes and never deletes, even if the stored
 *    copy is untidy (no updatedAt churn that could win a last-write-wins sync). A net-zero touch is still skipped
 *    by the signature check.
 * 2. Lifetime: a disposed controller is dead for good; a remount must create a NEW controller (two live
 *    controllers are safe: `runningOrCreate` returns the same running workout).
 * 3. Raw input: for DONE sets the controller ignores invalid values (empty weight, 0 reps), so the UI must keep its
 *    own raw input text and re-sync it from the model only when the model value changes for a reason other than
 *    the user's own typing (undo, init). While a field is empty/partial, what is persisted can differ from what
 *    is shown.
 * 4. `finish()` rejects when the controller is not ready (loading, notFound, closed); disable the button meanwhile.
 * 5. Multi-tab semantics (compare-and-swap, Ruling 18): there is no merging and no takeover of another writer's
 *    changes. The controller remembers the `updatedAt` of its load and of each of its own writes and every write
 *    passes it to `repo.writeOwnWorkout`, which refuses the write when the stored copy was written by anyone else
 *    in between (another tab on the same workout, a sync that brought a newer copy while the edit screen is open)
 *    or was finished/deleted elsewhere. The controller then closes with `closedReason: 'external'` and a German
 *    `saveError` ("... in einem anderen Tab oder durch den Abgleich geändert. Bitte neu öffnen." / "... beendet
 *    oder gelöscht."), which the UI must show; nothing is overwritten, nothing is retried, and the change that
 *    triggered the refused write stays only in the closed screen. The stale writer loses, never the stored data.
 *    Foreign content changes are detected at this controller's next write, not by observation.
 *    Consecutive writes of the same controller always pass (each write returns its stamp, strictly later than
 *    the one it replaced, also within one millisecond); a new controller first waits for the pending saves of
 *    earlier controllers on the same repository (same tab), so a quick remount is no false conflict.
 */
export class WorkoutController {
  private readonly repo: FitnessRepository;
  private readonly workoutId: string | undefined;
  private readonly now: () => Date;
  private readonly today: () => LocalDate;
  private readonly newId: () => string;
  private readonly mode: 'live' | 'edit';

  /** Edit mode: when true, dispose() runs leave() as a fallback (set it once the screen is really shown). */
  leaveOnDispose = false;

  private status: WorkoutStatus = 'loading';
  private workout: Workout | null = null;
  private created = new Map<string, Exercise>(); // own new exercises until the observed list has them
  private exerciseMap = new Map<string, Exercise>();
  private history: Workout[] = [];
  private historyLoaded = false;
  private undo: { set: LoggedSet; exerciseId: string; index: number }[] = [];
  private saveError: string | null = null;
  private closedReason: CloseReason | null = null;

  /** Mutations are accepted (ready, not closing/closed/disposed). */
  private accepting = false;
  private disposed = false;
  private initPromise: Promise<void> | null = null;
  private closing: Promise<'saved' | 'deleted'> | null = null;
  private creating = false;

  // save queue
  private tail: Promise<void> = Promise.resolve();
  private pending = 0;
  private version = 0;
  private savedVersion = 0;
  private finalQueued = false;
  private externallyClosed = false;
  /** Content of the stored copy as far as this controller knows (loaded or last written by it). */
  private storedSignature: string | null = null;
  private seenOwn = false;
  /** Edit mode: this session changed the workout (see class doc, rule 1). */
  private touched = false;
  /** `updatedAt` of the stored copy as this controller loaded or last wrote it (compare-and-swap, rule 5). */
  private storedStamp: string | null = null;
  /** dispose({ dropPending: true }): queued saves that have not started are skipped. */
  private dropPending = false;

  private unsubs: (() => void)[] = [];
  private listeners = new Set<() => void>();
  private readonly recordHint = emitter<string>();
  private readonly tickRejected = emitter<string>();
  private readonly celebration = emitter<RecordCelebration>();
  private recordsCache: { history: Workout[]; key: string; value: Record<string, WeightBest | null> } | null = null;
  private state: WorkoutState;

  readonly events = {
    /** "Neuer Rekord: Bankdrücken 85 kg × 5" when a ticked set is a record. */
    onRecordHint: (cb: (message: string) => void): (() => void) => this.recordHint.on(cb),
    /** "Gewicht und Wdh. eingeben" / "Wdh. eingeben" when a set cannot be ticked yet. */
    /** Live mode only: a ticked set is a record -> `{ exerciseId, text: '80 kg × 6' | '25 Wdh.' }`. */
    onRecordCelebration: (cb: (c: RecordCelebration) => void): (() => void) => this.celebration.on(cb),
    onTickRejected: (cb: (message: string) => void): (() => void) => this.tickRejected.on(cb),
  };

  constructor(repo: FitnessRepository, opts: WorkoutControllerOptions = {}) {
    this.repo = repo;
    this.workoutId = opts.workoutId;
    this.now = opts.now ?? (() => new Date());
    this.today = opts.today ?? (() => todayLocal(this.now()));
    this.newId = opts.newId ?? repo.newId;
    this.mode = opts.workoutId === undefined ? 'live' : 'edit';
    this.state = this.buildState();
    let peers = liveControllers.get(repo);
    if (!peers) { peers = new Set(); liveControllers.set(repo, peers); }
    peers.add(this);
  }

  // ---------- observable state ----------

  getState(): WorkoutState { return this.state; }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private emit(): void {
    this.state = this.buildState();
    for (const l of [...this.listeners]) l();
  }

  /** Recomputes time-dependent state (staleSince after midnight); call from a UI ticker. */
  refresh(): void {
    const stale = this.staleSince();
    if (stale !== this.state.staleSince) this.emit();
  }

  private staleSince(): LocalDate | null {
    const w = this.workout;
    return this.mode === 'live' && w !== null && w.date < this.today() ? w.date : null;
  }

  private buildState(): WorkoutState {
    const w = this.workout;
    return {
      status: this.status,
      mode: this.mode,
      workout: w,
      exercises: this.exerciseMap,
      records: this.recordsMap(),
      historyLoaded: this.historyLoaded,
      staleSince: this.staleSince(),
      elapsedStartedAt: this.mode === 'live' && w ? w.startedAt : null,
      canUndo: this.accepting && this.undo.length > 0,
      saveError: this.saveError,
      closedReason: this.closedReason,
    };
  }

  // ---------- loading ----------

  init(): Promise<void> {
    this.initPromise ??= this.load();
    return this.initPromise;
  }

  private async load(): Promise<void> {
    if (this.disposed) return;
    // writes of earlier controllers of this tab must land first (rule 5: no false conflict after a remount)
    await Promise.all([...(liveControllers.get(this.repo) ?? [])].filter(c => c !== this).map(c => c.drainSaves()));
    if (this.disposed) return;
    const firstExercises = new Promise<void>(r => this.watch<Exercise[]>(
      (cb, onError) => this.repo.observeExercises(cb, onError), list => this.onExercises(list), r));
    const firstWorkouts = new Promise<void>(r => this.watch<Workout[]>(
      (cb, onError) => this.repo.observeWorkouts(cb, onError), list => this.onWorkouts(list), r));

    let w: Workout | null;
    try {
      if (this.workoutId !== undefined) {
        const found = (await this.repo.workoutsNow()).find(x => x.id === this.workoutId);
        w = found && found.finishedAt !== null && found.finishedAt !== undefined && found.quick === null ? found : null;
      } else {
        const today = this.today();
        w = await this.repo.runningOrCreate(() => {
          const at = this.now().toISOString();
          return { id: this.newId(), date: today, startedAt: at, finishedAt: null, exerciseOrder: [], sets: [], quick: null, updatedAt: at };
        },
        // an EMPTY running workout left open on an earlier day (screen opened by accident, browser forward after
        // finishing) starts again today: nothing is lost. With sets it keeps its date (stale hint).
        existing => (existing.sets.length === 0 && existing.date < today
          ? { ...existing, date: today, startedAt: this.now().toISOString() }
          : null));
      }
    } catch (e) {
      this.saveError = SAVE_ERROR;
      this.emit();
      throw e;
    }
    await Promise.all([firstExercises, firstWorkouts]);
    if (this.disposed) return;
    if (w === null) {
      this.status = 'notFound';
      this.stopWatching();
    } else {
      this.workout = w;
      this.storedSignature = signature(w);
      this.storedStamp = w.updatedAt;
      this.seenOwn = this.history.some(x => x.id === w!.id); // a later emission without it = deleted elsewhere
      this.status = 'ready';
      this.accepting = true;
    }
    this.emit();
  }

  /** Subscribes; on an error the last data is kept and the subscription restarted (at most 3 times in a row). */
  private watch<T>(observe: (cb: (v: T) => void, onError: (e: unknown) => void) => () => void, onValue: (v: T) => void, first: () => void) {
    let errors = 0;
    let unsub: (() => void) | null = null;
    const start = () => {
      unsub = observe(v => {
        errors = 0;
        if (!this.disposed) onValue(v);
        first();
      }, () => {
        first();
        if (!this.disposed && errors++ < 3) start();
      });
    };
    start();
    this.unsubs.push(() => unsub?.());
  }

  private stopWatching(): void {
    for (const u of this.unsubs.splice(0)) u();
  }

  private onExercises(list: Exercise[]): void {
    const map = new Map(list.map(e => [e.id, e]));
    for (const [id, e] of this.created) {
      if (map.has(id)) this.created.delete(id);
      else map.set(id, e);
    }
    this.exerciseMap = map;
    this.emit();
  }

  private onWorkouts(list: Workout[]): void {
    this.history = list;
    this.historyLoaded = true;
    this.checkStored(list);
    this.emit();
  }

  /**
   * Detects that THIS workout was deleted or finished elsewhere (other tab, sync) and closes. Never adopts the
   * observed content: two writers on the same workout means last write wins (see class doc).
   */
  private checkStored(list: Workout[]): void {
    const w = this.workout;
    if (!w || this.status !== 'ready' || !this.accepting) return;
    const idle = this.pending === 0 && this.version === this.savedVersion;
    const stored = list.find(x => x.id === w.id);
    if (!stored) {
      if (this.seenOwn && idle) this.closeExternally();
      return;
    }
    this.seenOwn = true;
    const isFinished = stored.finishedAt !== null && stored.finishedAt !== undefined;
    if (isFinished !== (this.mode === 'edit') && idle) this.closeExternally();
  }

  /** Closes after a refused write or an observed finish/delete elsewhere; `stamp`: changed by another writer. */
  private closeExternally(reason: 'state' | 'stamp' = 'state'): void {
    this.externallyClosed = true;
    this.accepting = false;
    this.undo = [];
    this.status = 'closed';
    this.closedReason = 'external';
    this.saveError = reason === 'stamp' ? CHANGED_ERROR : EXTERNAL_ERROR;
    this.stopWatching();
    this.emit();
  }

  // ---------- derived data ----------

  /** Other workouts that count as history (edit mode: strictly before this one by date and start). */
  private comparable(): Workout[] {
    const w = this.workout;
    if (!w) return [];
    const others = this.history.filter(x => x.id !== w.id);
    if (this.mode === 'live') return others;
    return others.filter(x => x.date < w.date || (x.date === w.date && x.startedAt < w.startedAt));
  }

  private lastTimeFor(exerciseId: string): LoggedSet[] {
    return lastTimeSets(exerciseId, this.comparable());
  }

  private recordsMap(): Record<string, WeightBest | null> {
    const w = this.workout;
    if (!w) return {};
    const key = JSON.stringify([w.id, w.date, w.startedAt, w.exerciseOrder, [...this.exerciseMap.values()].map(e => [e.id, e.kind]),
      w.sets.filter(x => x.done).map(x => [x.exerciseId, x.weightKg, x.reps])]);
    const c = this.recordsCache;
    if (c && c.history === this.history && c.key === key) return c.value;
    const value: Record<string, WeightBest | null> = {};
    const finished = this.comparable().filter(x => x.finishedAt !== null && x.finishedAt !== undefined);
    for (const id of w.exerciseOrder) {
      const ex = this.exerciseMap.get(id) ?? ({ id, kind: 'WEIGHT_REPS' } as Exercise);
      value[id] = bestsByWeight(ex, [...finished, w])[0] ?? null; // earlier finished workouts + done sets of this one
    }
    this.recordsCache = { history: this.history, key, value };
    return value;
  }

  private kindOf(exerciseId: string): ExerciseKind | undefined {
    return this.exerciseMap.get(exerciseId)?.kind;
  }

  private newSet(w: Workout, exerciseId: string): LoggedSet {
    const own = w.sets.filter(s => s.exerciseId === exerciseId);
    const last = this.lastTimeFor(exerciseId);
    const p = prefill(last[own.length] ?? last.at(-1) ?? null, own.at(-1) ?? null);
    return {
      id: this.newId(), exerciseId,
      weightKg: this.kindOf(exerciseId) === 'REPS_ONLY' ? null : p.weightKg,
      reps: p.reps, done: false,
    };
  }

  // ---------- changes ----------

  /** The open workout if changes are accepted, else null. */
  private open(): Workout | null {
    return this.accepting ? this.workout : null;
  }

  private change(next: Workout): void {
    this.workout = next;
    this.touched = true;
    this.version++;
    this.scheduleSave();
    this.emit();
  }

  /** Adds the exercise once, with a first undone prefilled set. Unknown and archived exercises are ignored. */
  addExercise(exerciseId: string): void {
    const w = this.open();
    if (!w || w.exerciseOrder.includes(exerciseId)) return;
    const ex = this.exerciseMap.get(exerciseId);
    if (!ex || ex.archived) return;
    const withEx = { ...w, exerciseOrder: [...w.exerciseOrder, exerciseId] };
    this.change({ ...withEx, sets: [...w.sets, this.newSet(withEx, exerciseId)] });
  }

  /**
   * Creates a new exercise with the same name rules as the exercise manager (Ruling 13: NFC + whitespace collapsed,
   * not blank, no duplicate among non-archived exercises, checked inside the write transaction) and adds it to the
   * workout. `message` is the German text for the dialog (null when the screen's save banner explains it).
   */
  async createExercise(name: string, group: MuscleGroup, kind: ExerciseKind): Promise<CreateExerciseResult> {
    if (!this.open() || this.creating) return { ok: false, error: 'closed', message: null };
    const blank = checkName(name, []);
    if (blank) return { ok: false, error: blank, message: NAME_ERROR_TEXT[blank] };
    this.creating = true;
    let ex: Exercise;
    try {
      const r = await this.repo.createExercise(others => {
        const error = checkName(name, others);
        if (error) return { error };
        return { id: this.newId(), name: displayName(name), group, kind, archived: false, updatedAt: this.now().toISOString() };
      });
      if (!r.ok) {
        const error = r.error as NameError;
        return { ok: false, error, message: NAME_ERROR_TEXT[error] ?? null };
      }
      ex = r.exercise;
    } catch {
      this.saveError = SAVE_ERROR;
      this.emit();
      return { ok: false, error: 'failed', message: null };
    } finally {
      this.creating = false;
    }
    if (!this.exerciseMap.has(ex.id)) {
      this.created.set(ex.id, ex);
      this.exerciseMap = new Map(this.exerciseMap).set(ex.id, ex);
    }
    if (this.open()) this.addExercise(ex.id);
    else this.emit();
    return { ok: true, exercise: ex };
  }

  /** Removes the exercise with all its sets; with done sets only when confirmed (the UI asks first). */
  removeExercise(exerciseId: string, opts: { confirmed?: boolean } = {}): 'removed' | 'needsConfirmation' {
    const w = this.open();
    if (!w || !w.exerciseOrder.includes(exerciseId)) return 'removed';
    if (w.sets.some(s => s.exerciseId === exerciseId && s.done) && opts.confirmed !== true) return 'needsConfirmation';
    this.undo = this.undo.filter(u => u.exerciseId !== exerciseId);
    this.change({
      ...w,
      exerciseOrder: w.exerciseOrder.filter(id => id !== exerciseId),
      sets: w.sets.filter(s => s.exerciseId !== exerciseId),
    });
    return 'removed';
  }

  /** Adds a prefilled undone set: last time's set at that index (else its last), else the previous set of this workout. */
  addSet(exerciseId: string): void {
    const w = this.open();
    if (!w || !w.exerciseOrder.includes(exerciseId)) return;
    this.change({ ...w, sets: [...w.sets, this.newSet(w, exerciseId)] });
  }

  /**
   * Merges the patch into the set. A done set that would become invalid (reps 0, or no weight for a weight
   * exercise) is NOT changed: it keeps its last valid values and stays done (the UI keeps the raw text).
   * Undone sets may hold partial values. REPS_ONLY sets ignore weights; malformed numbers are ignored.
   */
  updateSet(setId: string, patch: { weightKg?: number | null; reps?: number }): void {
    const w = this.open();
    if (!w) return;
    const index = w.sets.findIndex(s => s.id === setId);
    if (index < 0) return;
    const s = w.sets[index];
    const kind = this.kindOf(s.exerciseId);
    let { weightKg, reps } = s;
    if (patch.weightKg !== undefined && kind !== 'REPS_ONLY') {
      if (patch.weightKg !== null && !(Number.isFinite(patch.weightKg) && patch.weightKg >= 0)) return;
      weightKg = patch.weightKg;
    }
    if (patch.reps !== undefined) {
      if (!(Number.isInteger(patch.reps) && patch.reps >= 0)) return;
      reps = patch.reps;
    }
    const updated = { ...s, weightKg, reps };
    if (sameSet(updated, s)) return;
    if (s.done && !canTick(updated, kind)) return;
    const sets = [...w.sets];
    sets[index] = updated;
    this.change({ ...w, sets });
  }

  /** Ticks or unticks, derived from the current state. Ticking needs valid values; may announce a record. */
  toggleDone(setId: string): void {
    const w = this.open();
    if (!w) return;
    const index = w.sets.findIndex(s => s.id === setId);
    if (index < 0) return;
    const s = w.sets[index];
    const ex = this.exerciseMap.get(s.exerciseId);
    let hint: string | null = null;
    let cele: RecordCelebration | null = null;
    if (!s.done) {
      if (!canTick(s, ex?.kind)) {
        this.tickRejected.emit(ex?.kind === 'WEIGHT_REPS' ? 'Gewicht und Wdh. eingeben' : 'Wdh. eingeben');
        return;
      }
      if (ex && this.historyLoaded) {
        const candidate = { ...s, done: true };
        const what = this.recordWhat(ex, w, candidate);
        if (what !== null) {
          hint = `Neuer Rekord: ${ex.name} ${what}`;
          // only a set that beats the record shown on the card (before this tick) is celebrated
          if (this.mode === 'live' && beatsBest(ex, candidate, this.recordsMap()[ex.id] ?? null)) cele = { exerciseId: ex.id, text: what };
        }
      }
    }
    const sets = [...w.sets];
    sets[index] = { ...s, done: !s.done };
    this.change({ ...w, sets });
    if (hint !== null) this.recordHint.emit(hint);
    if (cele !== null) this.celebration.emit(cele);
  }

  private recordWhat(ex: Exercise, w: Workout, candidate: LoggedSet): string | null {
    const earlier = [
      ...this.comparable().flatMap(x => x.sets),
      ...w.sets.filter(s => s.id !== candidate.id),
    ].filter(s => s.done && s.exerciseId === ex.id);
    if (!isRecord(ex, earlier, candidate)) return null;
    return ex.kind === 'REPS_ONLY'
      ? `${candidate.reps} Wdh.`
      : `${formatWeight(candidate.weightKg ?? 0)} kg × ${candidate.reps}`;
  }

  /** Deletes the set; undoDeleteSet() restores it (up to 10 deletions). */
  deleteSet(setId: string): void {
    const w = this.open();
    if (!w) return;
    const index = w.sets.findIndex(s => s.id === setId);
    if (index < 0) return;
    const set = w.sets[index];
    this.undo.push({ set, exerciseId: set.exerciseId, index });
    if (this.undo.length > UNDO_LIMIT) this.undo.shift();
    this.change({ ...w, sets: w.sets.filter(s => s.id !== setId) });
  }

  /** Re-inserts the last deleted set (same id, values, done flag, position). False if nothing to restore. */
  undoDeleteSet(): boolean {
    const w = this.open();
    if (!w) return false;
    const entry = this.undo.pop();
    if (!entry) return false;
    if (!w.exerciseOrder.includes(entry.exerciseId) || w.sets.some(s => s.id === entry.set.id)) {
      this.emit();
      return false;
    }
    const sets = [...w.sets];
    sets.splice(Math.min(entry.index, sets.length), 0, entry.set);
    this.change({ ...w, sets });
    return true;
  }

  // ---------- saving ----------

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    this.pending++;
    const run = this.tail.then(task);
    this.tail = run.then(() => undefined, () => undefined).finally(() => {
      this.pending--;
      // queue drained: an observed deletion/finish elsewhere that was ignored while a write was in flight (not idle)
      // is detected now (detection only, from the last observed list)
      if (this.pending === 0) this.checkStored(this.history);
    });
    return run;
  }

  /** Resolves when this controller's save queue is empty (not waiting for init; see `idle`). */
  private async drainSaves(): Promise<void> {
    let t: Promise<void>;
    do {
      t = this.tail;
      await t;
    } while (t !== this.tail);
  }

  /** The guarded compare-and-swap write; remembers the returned stamp. */
  private async write(w: Workout, next: Workout | null): Promise<OwnWriteResult> {
    const r = await this.repo.writeOwnWorkout(w.id, this.expect(), next, this.storedStamp ?? w.updatedAt);
    if (r.status === 'written' && r.updatedAt !== null) this.storedStamp = r.updatedAt;
    return r;
  }

  private scheduleSave(): void {
    void this.enqueue(() => this.runSave());
  }

  private expect(): 'running' | 'finished' {
    return this.mode === 'live' ? 'running' : 'finished';
  }

  /** Writes the newest in-memory state unless it is already stored or a final write supersedes it. */
  private async runSave(): Promise<void> {
    if (this.finalQueued || this.externallyClosed || this.dropPending) return;
    const v = this.version;
    const w = this.workout;
    if (v === this.savedVersion || !w) return;
    const sig = signature(w);
    if (sig === this.storedSignature) { // net-zero change (e.g. untick + tick, or revert after a failed save)
      this.savedVersion = Math.max(this.savedVersion, v);
      if (this.saveError !== null) { this.saveError = null; this.emit(); } // the stored copy is what is shown
      return;
    }
    try {
      const r = await this.write(w, w);
      if (r.status !== 'written') {
        if (!this.externallyClosed) this.closeExternally(r.status === 'mismatch' ? r.reason : 'state');
        return;
      }
      this.savedVersion = Math.max(this.savedVersion, v);
      this.storedSignature = sig;
      if (this.saveError !== null) { this.saveError = null; this.emit(); }
    } catch {
      this.saveError = SAVE_ERROR;
      this.emit();
    }
  }

  /** Resolves when no save or final write is queued or running any more. */
  async idle(): Promise<void> {
    if (this.initPromise) await this.initPromise.catch(() => undefined);
    let t: Promise<void>;
    do {
      t = this.tail;
      await t;
    } while (t !== this.tail);
  }

  // ---------- closing ----------

  /** Live: keeps done sets and saves with finishedAt = now (date/startedAt unchanged), or deletes when none. Edit: like leave(). */
  finish(): Promise<'saved' | 'deleted'> {
    return this.closeOut(this.mode === 'live' ? 'finish' : 'leave');
  }

  /** Live: deletes the running workout (no tombstone) and closes. No-op in edit mode. */
  async discard(): Promise<void> {
    if (this.closing) { await this.closing.catch(() => undefined); return; } // already closing: no effect
    if (this.mode === 'edit' || !this.open()) return;
    await this.closeOut('discard');
  }

  /**
   * Edit mode: the cleanup when leaving the screen, exactly once: drops undone sets and exercises without done
   * sets; deletes the workout (with tombstone) when no done set remains. date/startedAt/finishedAt never change.
   * Live mode: stops accepting changes and waits until pending saves are written (the workout keeps running).
   */
  async leave(): Promise<void> {
    if (this.mode === 'live') {
      this.dispose();
      await this.idle();
      return;
    }
    if (!this.closing && !this.open()) return;
    await this.closeOut('leave');
  }

  private closeOut(kind: 'finish' | 'discard' | 'leave'): Promise<'saved' | 'deleted'> {
    if (this.closing) return this.closing;
    const w = this.open();
    if (!w) return Promise.reject(new Error(this.status === 'closed' && this.closedReason === 'external' ? EXTERNAL_ERROR : NOT_OPEN));

    // edit mode, nothing changed in this session: neither clean up nor delete, just close
    const viewOnly = kind === 'leave' && this.mode === 'edit' && !this.touched;
    let next: Workout | null = null;
    if (viewOnly) {
      next = w;
    } else if (kind !== 'discard') {
      const done = w.sets.filter(s => s.done);
      const keep = new Set(done.map(s => s.exerciseId));
      if (done.length > 0) {
        next = { ...w, exerciseOrder: w.exerciseOrder.filter(id => keep.has(id)), sets: done };
        if (kind === 'finish') next = { ...next, finishedAt: this.now().toISOString() };
      }
    }
    this.accepting = false;
    this.finalQueued = true;
    this.undo = [];
    this.emit();

    const p = this.enqueue(async () => {
      if (this.externallyClosed) throw new Error(EXTERNAL_ERROR);
      // edit mode with nothing changed and nothing to clean up: no write, so updatedAt stays and a stale copy
      // on this device cannot win a last-write-wins sync against a newer edit made elsewhere
      const unchanged = viewOnly || (kind === 'leave' && next !== null && signature(next) === this.storedSignature);
      let r: OwnWriteResult = { status: 'written', updatedAt: null };
      if (!unchanged) {
        try {
          r = await this.write(w, next);
        } catch (e) {
          this.reopenAfterFailure();
          throw e;
        }
      }
      if (r.status !== 'written' && !(kind === 'discard' && r.status === 'missing')) {
        const reason = r.status === 'mismatch' ? r.reason : 'state';
        this.closeExternally(reason);
        throw new Error(reason === 'stamp' ? CHANGED_ERROR : EXTERNAL_ERROR);
      }
      this.status = 'closed';
      this.closedReason = kind === 'discard' ? 'discarded' : next === null ? 'deleted' : kind === 'finish' ? 'finished' : 'left';
      this.saveError = null;
      this.stopWatching();
      this.emit();
      return next === null ? 'deleted' as const : 'saved' as const;
    });
    this.closing = p;
    return p;
  }

  /** A failed final write: keep everything in memory, accept changes again and retry the plain save. */
  private reopenAfterFailure(): void {
    this.closing = null;
    this.finalQueued = false;
    this.saveError = SAVE_ERROR;
    if (!this.disposed) this.accepting = true;
    if (this.version !== this.savedVersion) this.scheduleSave();
    this.emit();
  }

  /**
   * Stops observing and accepting changes. Already queued saves still run (no lost last keystroke); unsaved
   * changes are saved. Edit mode with `leaveOnDispose`: runs the leave() cleanup if it has not run yet.
   * `dropPending: true` ("Ohne Speichern verlassen"): unsaved changes are dropped instead: no save is scheduled,
   * queued saves that have not started are skipped and no leave() cleanup runs. A write that is already in flight
   * cannot be cancelled and still lands; an already queued finish/leave/discard is not dropped.
   */
  dispose(opts: { dropPending?: boolean } = {}): void {
    if (this.disposed) return;
    if (opts.dropPending === true) this.dropPending = true;
    else if (this.mode === 'edit' && this.leaveOnDispose && !this.closing && this.open()) {
      void this.closeOut('leave').catch(() => undefined);
    }
    this.disposed = true;
    const wasOpen = this.accepting;
    this.accepting = false;
    this.stopWatching();
    if (!this.dropPending && !this.finalQueued && !this.externallyClosed && this.version !== this.savedVersion) this.scheduleSave();
    void this.drainSaves().then(() => { liveControllers.get(this.repo)?.delete(this); });
    if (wasOpen || this.status === 'loading') {
      this.status = 'closed';
      this.closedReason = 'disposed';
      this.emit();
    }
  }
}
