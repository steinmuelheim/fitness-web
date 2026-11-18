import type { FitnessRepository } from '../../data/repository';
import { formatDate, parseDate } from '../../domain/dates';
import { MUSCLE_GROUPS, type IsoInstant, type LocalDate, type MuscleGroup, type Workout } from '../../domain/model';

export interface QuickState {
  date: LocalDate;
  /** Selected groups in MUSCLE_GROUPS order, no duplicates. */
  groups: MuscleGroup[];
  note: string;
  /** Latest selectable date (today, from the injected clock). */
  maxDate: LocalDate;
  /** False while an edit target is still being loaded. */
  loaded: boolean;
  /** Edit target missing, running or not a quick entry: saving is never allowed. */
  notFound: boolean;
  /** A save was started; stays true after success (a second tap must not create a second entry). */
  saving: boolean;
  saveError: boolean;
}

export type SaveResult = 'saved' | 'blocked' | 'gone' | 'failed';

export interface QuickEntryOptions {
  editId?: string;
  now?: () => Date;
  newId?: () => string;
}

/** 12:00 local time of `date` as ISO instant. */
export function noonLocalIso(date: LocalDate): IsoInstant {
  const d = parseDate(date);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
}

export function clampDate(date: LocalDate, today: LocalDate): LocalDate {
  return date > today ? today : date; // ISO dates compare lexicographically
}

export function canSave(s: QuickState): boolean {
  return s.loaded && !s.notFound && s.groups.length > 0 && !s.saving;
}

const isEditable = (w: Workout | undefined): w is Workout =>
  w !== undefined && w.finishedAt !== null && w.finishedAt !== undefined && w.quick !== null;

/** Framework-agnostic controller of the quick entry form (see useQuickEntry for the React binding). */
export class QuickEntryController {
  private state: QuickState;
  private readonly listeners = new Set<() => void>();
  private readonly now: () => Date;
  private readonly newId: () => string;
  private readonly editId: string | undefined;
  private disposed = false;
  private saveStarted = false;

  constructor(private readonly repo: FitnessRepository, opts: QuickEntryOptions = {}) {
    this.now = opts.now ?? (() => new Date());
    this.newId = opts.newId ?? repo.newId;
    this.editId = opts.editId;
    const today = this.today();
    this.state = {
      date: today, groups: [], note: '', maxDate: today,
      loaded: this.editId === undefined, notFound: false, saving: false, saveError: false,
    };
  }

  private today(): LocalDate { return formatDate(this.now()); }

  getState = (): QuickState => this.state;

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  };

  private set(patch: Partial<QuickState>): void {
    if (this.disposed) return;
    this.state = { ...this.state, maxDate: this.today(), ...patch };
    for (const l of [...this.listeners]) l();
  }

  dispose(): void { this.disposed = true; this.listeners.clear(); }

  async init(): Promise<void> {
    if (this.editId === undefined) return;
    const w = (await this.repo.workoutsNow()).find(x => x.id === this.editId);
    if (!isEditable(w)) { this.set({ loaded: true, notFound: true }); return; }
    const groups = MUSCLE_GROUPS.filter(g => w.quick!.groups.includes(g));
    this.set({ loaded: true, notFound: false, date: w.date, groups, note: w.quick!.note ?? '' });
  }

  toggle(group: MuscleGroup): void {
    const has = this.state.groups.includes(group);
    this.set({ groups: MUSCLE_GROUPS.filter(g => (g === group ? !has : this.state.groups.includes(g))) });
  }

  setNote(note: string): void { this.set({ note }); }

  /** Future dates are clamped to today; an empty value (cleared field) is ignored. */
  setDate(date: LocalDate): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    this.set({ date: clampDate(date, this.today()) });
  }

  /**
   * Saves at most once (synchronous guard before the first await). Edit mode re-reads the stored entry and writes
   * through `writeOwnWorkout(id, 'finished', ...)` (one transaction: exists + finished), so a concurrently deleted
   * entry is never resurrected and a normal workout is never overwritten.
   */
  async save(): Promise<SaveResult> {
    const s = this.state;
    if (!canSave(s) || this.saveStarted) return 'blocked';
    this.saveStarted = true;
    this.set({ saving: true, saveError: false });
    try {
      const now = this.now();
      const today = formatDate(now);
      const date = clampDate(s.date, today);
      const note = s.note.trim() === '' ? null : s.note.trim();
      const quick = { groups: MUSCLE_GROUPS.filter(g => s.groups.includes(g)), note };
      const startedFor = (d: LocalDate): IsoInstant => (d === today ? now.toISOString() : noonLocalIso(d));

      if (this.editId === undefined) {
        const startedAt = startedFor(date);
        await this.repo.saveWorkout({
          id: this.newId(), date, startedAt, finishedAt: startedAt, exerciseOrder: [], sets: [], quick, updatedAt: startedAt,
        });
        return 'saved';
      }
      const stored = (await this.repo.workoutsNow()).find(x => x.id === this.editId);
      if (!isEditable(stored)) { this.saveStarted = false; this.set({ saving: false, notFound: true }); return 'gone'; }
      const startedAt = stored.date === date ? stored.startedAt : startedFor(date);
      const finishedAt = stored.date === date ? (stored.finishedAt ?? startedAt) : startedAt;
      const r = await this.repo.writeOwnWorkout(this.editId, 'finished', { ...stored, date, startedAt, finishedAt, quick });
      if (r !== 'written') { this.saveStarted = false; this.set({ saving: false, notFound: true }); return 'gone'; }
      return 'saved';
    } catch {
      this.saveStarted = false;
      this.set({ saving: false, saveError: true });
      return 'failed';
    }
  }
}
