# Fitness-Tracker Web-App (PWA) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eine installierbare, offline-fähige Web-App (PWA), die Krafttraining live erfasst, Wochenstatus und Rekorde zeigt und über ein privates GitHub-Repo zwischen Geräten abgleicht.

**Architecture:** Fachlogik als reine TypeScript-Funktionen (`src/domain/`), 1:1 aus der fertigen Kotlin-Version portiert und mit den portierten Tests abgesichert. Daten liegen in IndexedDB (Dexie) hinter einem `FitnessRepository`; Bildschirme sind React-Komponenten mit je einem Controller-Hook. Der Abgleich besteht aus einer reinen Merge-Funktion (`updatedAt` + Tombstones), einem `GitHubGateway`-Interface und einem Sync-Service, getestet gegen ein Fake-Gateway.

**Tech Stack:** TypeScript, React, Vite, `react-router` (HashRouter), Dexie + `fake-indexeddb` (Tests), `vite-plugin-pwa`, Vitest + Testing Library (jsdom), `js-md5` (für v3-UUIDs). npm als Paketmanager. Node liegt unter `~/.local/node/bin` (Version 26).

**Spec:** `docs/superpowers/specs/2026-11-18-fitness-web-design.md`. Funktional binding: `/Users/matthiasstein/fitness-app/docs/superpowers/specs/2026-11-09-fitness-tracker-design.md` (+ `2026-11-10-startuebungen.md`). Referenz mit allen Entscheidungen und bekannten Fallstricken: `/Users/matthiasstein/fitness-app/docs/superpowers/plans/2026-11-10-fitness-tracker-mvp-ledger.md`. **Kotlin-Quellen sind die Vorlage zum Portieren**: Logik `/Users/matthiasstein/fitness-app/app/src/main/java/app/fitness/` (`domain/`, `data/`, `ui/`), Tests `/Users/matthiasstein/fitness-app/app/src/test/java/app/fitness/`. Wo dieser Plan „portiere X" sagt, gelten alle Testfälle der genannten Kotlin-Testdatei (gleiche Namen in camelCase, gleiche Werte) und das Verhalten der Kotlin-Quelle, sofern die Spec nichts anderes festlegt.

## Global Constraints

- Oberfläche **Deutsch**, **dunkles** Design, mobile-first (≥ 360 px), Touch-Ziele **≥ 48 px**; Gewichte nur in kg, Anzeige mit Komma und ohne „,0“ („82,5 kg“, „80 kg“).
- Datumsformat intern: `LocalDate` = String `YYYY-MM-DD` (lokale Zeit), `IsoInstant` = ISO-8601-String UTC. Woche = **Montag–Sonntag**, lokale Zeitzone. Wochentage fest deutsch (Mo Di Mi Do Fr Sa So), Datum „Mi 11.11.2026“.
- Neun feste Muskelgruppen: `CHEST, SHOULDER, TRICEPS, BACK, BICEPS, NECK, LEGS, CALVES, ABS` mit Labels Brust, Schulter, Trizeps, Rücken, Bizeps, Nacken, Beine, Waden, Bauch; Abschnitte Push (Brust, Schulter, Trizeps) / Pull (Rücken, Bizeps, Nacken) / „Beine & Core“ (Beine, Waden, Bauch).
- Standardwerte: Wochenziel 2 je Gruppe, Mindestpause 1 Tag, Mindestsätze 3 je Gruppe und Tag, Mindest-Ruhetage 1 je Woche. Stepper-Bereiche: Wochenziel 0–7, Mindestpause 0–6, Mindestsätze 1–10, Ruhetage 0–6.
- IDs sind UUID-Strings; Startübungen haben deterministische IDs = Java `UUID.nameUUIDFromBytes(name.toByteArray(UTF-8))` (MD5, Version 3, Variante RFC 4122). Prüfwerte: `Kniebeuge` → `bd6914af-16b9-388b-8886-4b877e5123df`, `Bankdrücken (Langhantel)` → `41030951-7e10-32dd-8071-1d8601ee833c`, `Liegestütze gerade` → `836e52f9-329b-3b87-8b33-0e35656bb4b6`.
- Export-/Sync-Dateiformat `formatVersion: 2` (Import akzeptiert 1 und 2, alles andere abgelehnt ohne Änderung). Jede Entität (`Exercise`, `Workout`, `Settings`) trägt `updatedAt`; Seed-Übungen und Standard-Einstellungen `1970-01-01T00:00:00.000Z`.
- **Netz:** außer `https://api.github.com` beim Abgleich keine Netzaufrufe; keine externen Skripte/Schriften/CDNs/Analytics zur Laufzeit.
- Das GitHub-Token wird nur in einem eigenen lokalen Speicher (IndexedDB-Tabelle `secrets`) gehalten, nie in Export, Sync-Datei, Logs, URLs oder Fehlermeldungen.
- Nur **abgehakte** Sätze zählen; Rekorde, Zählung, Verlauf werden abgeleitet, nie gespeichert. Übungen werden nur archiviert. Das laufende Training (`finishedAt === null`) wird bei jeder Änderung sofort gespeichert und nie abgeglichen. Kein Training ohne abgehakten Satz wird gespeichert.
- Hosting: GitHub Pages (öffentliches Repo `fitness-web`, `base` per Umgebungsvariable `VITE_BASE`, Standard `/fitness-web/`); Router: **HashRouter** (kein Server-Rewrite nötig).
- Tests nie gegen das echte GitHub; keine Test darf von festen Wartezeiten abhängen (kein `sleep`, stattdessen `waitFor`/Flush auf Zustand).

## Execution environment (für Implementierer)

- `export PATH="$HOME/.local/node/bin:$PATH"`; arbeite in `/Users/matthiasstein/fitness-web`. Bash ist sandboxed: schreiben nur im Projektordner und `$TMPDIR`; npm-Downloads brauchen `registry.npmjs.org` (bei Block: BLOCKED mit dem Host melden, Sandbox nie umgehen). Git-Commits funktionieren im Projektordner.
- Es gibt keinen Browser/Emulator: UI-Tests laufen in jsdom. Was nur ein echtes Gerät zeigt (iOS-Safe-Area, Tastatur, „Zum Home-Bildschirm“, Service Worker) wird in `docs/manual-device-checklist.md` für Matthias gesammelt (Task 19).

## Review Focus

1. Ein auf Gerät A gelöschtes Training kommt nach dem Abgleich auf Gerät B nicht zurück, und ein danach auf B erneut geändertes Training lebt weiter (Task 10, 11).
2. Ein frisch eingerichtetes Gerät (Seeds, Standard-Einstellungen mit `updatedAt` 1970) überschreibt beim ersten Abgleich nie umbenannte/archivierte Übungen oder geänderte Einstellungen aus dem Remote (Task 7, 10).
3. Das laufende Training wird nie hochgeladen und vom Abgleich nie verändert oder gelöscht; zwei Browser-Tabs erzeugen nie zwei laufende Trainings (Task 8, 11, 13).
4. Das Token taucht in keiner Export-Datei, Sync-Datei, Fehlermeldung oder Konsolenausgabe auf (Task 9, 11, 17).
5. App über Mitternacht offen/aus dem Hintergrund: Startseite rechnet „heute“ neu; ein über Mitternacht laufendes Training behält sein Startdatum (Task 12, 13).

---

### Task 1: Projektgerüst

**Files:** Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `src/App.tsx`, `.gitignore` (`node_modules`, `dist`, `.superpowers/`, `.claude/`, `coverage`), `README.md` (Kurzbeschreibung, Start, Test). Test: `src/App.test.tsx`.

**Interfaces:** Produces: npm-Skripte `dev`, `build`, `test` (`vitest run`), `typecheck` (`tsc --noEmit`); Vitest-Umgebung jsdom mit `fake-indexeddb/auto` und `@testing-library/jest-dom` im Setup (`src/test/setup.ts`).

- [ ] **Step 1:** Vite-React-TS-Projekt anlegen, `git init -b main` (falls noch kein Repo), Abhängigkeiten installieren (Version-Floors: aktuelle stabile Releases). Test `App rendert "Fitness"`.
- [ ] **Step 2:** `npm run test` → FAIL (App fehlt) ; implementiere minimales `App`; `npm run test && npm run typecheck && npm run build` → PASS.
- [ ] **Step 3:** Commit `feat: project scaffold`.

### Task 2: Domänenmodell und Datumshelfer

**Files:** Create: `src/domain/model.ts`, `src/domain/dates.ts`. Test: `src/domain/model.test.ts`, `src/domain/dates.test.ts`.

**Interfaces — Produces** (exakt diese Namen; alle weiteren Tasks nutzen sie):
```ts
export type LocalDate = string; export type IsoInstant = string;
export type MuscleGroup = 'CHEST'|'SHOULDER'|'TRICEPS'|'BACK'|'BICEPS'|'NECK'|'LEGS'|'CALVES'|'ABS';
export type Section = 'PUSH'|'PULL'|'LEGS_CORE';
export const MUSCLE_GROUPS: readonly MuscleGroup[];            // Reihenfolge wie oben
export const GROUP_META: Record<MuscleGroup,{label:string; section:Section}>;
export const SECTION_LABEL: Record<Section,string>;            // Push, Pull, Beine & Core
export type ExerciseKind = 'WEIGHT_REPS'|'REPS_ONLY';
export interface Exercise { id:string; name:string; group:MuscleGroup; kind:ExerciseKind; archived:boolean; updatedAt:IsoInstant }
export interface LoggedSet { id:string; exerciseId:string; weightKg:number|null; reps:number; done:boolean }
export interface QuickEntry { groups:MuscleGroup[]; note:string|null }
export interface Workout { id:string; date:LocalDate; startedAt:IsoInstant; finishedAt:IsoInstant|null; exerciseOrder:string[]; sets:LoggedSet[]; quick:QuickEntry|null; updatedAt:IsoInstant }
export interface GroupSettings { goalPerWeek:number; minPauseDays:number }
export interface Settings { groups:Record<MuscleGroup,GroupSettings>; minSetsPerDay:number; minRestDaysPerWeek:number; updatedAt:IsoInstant }
export interface Tombstone { kind:'workout'|'exercise'; id:string; deletedAt:IsoInstant }
export const EPOCH: IsoInstant;                                 // '1970-01-01T00:00:00.000Z'
export function defaultSettings(): Settings;                    // updatedAt = EPOCH
// dates.ts
export function parseDate(d:LocalDate): Date; export function formatDate(dt:Date): LocalDate;   // lokale Zeit
export function addDays(d:LocalDate, n:number): LocalDate;
export function weekStart(d:LocalDate): LocalDate;              // Montag
export function dayDiff(a:LocalDate, b:LocalDate): number;      // b - a in Tagen
export function todayLocal(now?:Date): LocalDate;
export function weekdayShort(d:LocalDate): string;              // 'Mo'..'So'
export function formatShortDate(d:LocalDate): string;           // 'Mi 11.11.2026'
export function formatWeight(kg:number): string;                // '82,5' / '80'
```

- [ ] **Step 1: Tests** portiere `ModelTest` (`defaultSettings_haveSpecValues`, `sections_matchSpec`); `dates.test.ts`: `weekStart_isMonday` (2026-11-11 → 2026-11-09; 2026-11-15 → 2026-11-09; Montag bleibt), `addDays_crossesMonthAndDst` (z. B. 2026-03-28 + 2 = 2026-03-30; 2026-10-24 + 2 = 2026-10-26), `formatShortDate_fixedGerman` (`2026-11-04` → `Mi 04.11.2026`), `formatWeight_commaNoTrailingZero` (82.5 → `82,5`, 80 → `80`, 0 → `0`).
- [ ] **Step 2:** `npm run test` → FAIL; Step 3: implementiere (Datumsrechnung nur über lokale `Date`-Komponenten, nie über UTC-Strings); Step 4: PASS; Step 5: Commit `feat: domain model and date helpers`.

### Task 3: Tageszählung

**Files:** Create: `src/domain/counting.ts`. Test: `src/domain/counting.test.ts`. Quelle: `Counting.kt`, `CountingTest.kt`.

**Interfaces — Consumes:** Task 2. **Produces:**
```ts
export function trainedDays(workouts:Workout[], exercises:Map<string,Exercise>, minSets:number): Map<MuscleGroup,Set<LocalDate>>;
export function doneSetsOn(day:LocalDate, workouts:Workout[], exercises:Map<string,Exercise>): Map<MuscleGroup,number>; // Gruppen ohne Sätze fehlen
export function anyTrainingDays(workouts:Workout[]): Set<LocalDate>; // Tag mit ≥1 abgehaktem Satz ODER Schnell-Eintrag mit ≥1 Gruppe; unbekannte Übungs-IDs und laufende Trainings zählen mit
```

- [ ] **Step 1: Tests:** portiere alle `CountingTest`-Fälle (u. a. `twoWorkoutsSameDay_poolSets`, `undoneSets_dontCount`, `quickEntry_countsRegardlessOfSets`, `archivedExerciseStillCounts`, unbekannte Übung ignoriert) und die Tests für `anyTrainingDays` aus `HomeViewModelTest` (`restDays_*`: 2+2 Sätze zählen als Trainingstag, ungetickter Satz nicht, dangling id zählt, laufendes Training zählt, Schnell-Eintrag zählt).
- [ ] **Step 2–5:** RED → implementieren (Datum = `workout.date`, Start-Datum, nie das Datum des Abhakens) → GREEN → Commit `feat: day counting`.

### Task 4: Wochenkarten

**Files:** Create: `src/domain/weekStatus.ts`. Test: `src/domain/weekStatus.test.ts`. Quelle: `WeekStatus.kt`, `WeekStatusTest.kt`.

**Interfaces — Produces:**
```ts
export type CardState = {kind:'done'} | {kind:'inProgress'; setsToday:number; needed:number} | {kind:'pause'; resumeOn:LocalDate} | {kind:'open'};
export interface GroupCard { group:MuscleGroup; daysThisWeek:number; goal:number; state:CardState }
export function weekCards(today:LocalDate, workouts:Workout[], exercises:Map<string,Exercise>, settings:Settings): GroupCard[]; // alle 9 Gruppen in MUSCLE_GROUPS-Reihenfolge
```
Regeln: Priorität done (daysThisWeek ≥ goal; goal 0 ⇒ immer done) > inProgress (heute 1..minSets−1 Sätze) > pause (`resumeOn = L + minPauseDays + 1`, gilt solange `today < resumeOn`, L = letzter Trainingstag ≤ today, auch aus der Vorwoche) > open. Trainingstage nach `today` werden ignoriert.

- [ ] **Step 1: Tests:** portiere alle 7 `WeekStatusTest`-Fälle + die im Ledger genannten Lücken: `goalZero_isDone`, `inProgressBeatsPause_withPriorDayTraining`, `minPauseZero`, `futureDatedWorkouts_ignored`.
- [ ] **Step 2–5:** RED → GREEN → Commit `feat: week cards`.

### Task 5: Ruhetag und Rekorde

**Files:** Create: `src/domain/restDay.ts`, `src/domain/records.ts`. Test: `src/domain/restDay.test.ts`, `src/domain/records.test.ts`. Quellen: `RestDay.kt`, `Records.kt` und deren Tests.

**Interfaces — Produces:**
```ts
export interface RestStatus { restDays:number; required:number; atRisk:boolean }
export function restStatus(today:LocalDate, anyTrainedDays:Set<LocalDate>, required:number): RestStatus;
// restDays: Tage Mo..today−1 ohne Training; remainingPotential: Tage heute..So (heute nur wenn untrainiert, spätere alle);
// atRisk = restDays < required && remainingPotential > 0 && remainingPotential <= required − restDays
export function estimatedMax(weightKg:number, reps:number): number;      // Epley; reps===1 → weightKg
export interface WeightBest { weightKg:number; reps:number; date:LocalDate }
export function bestsByWeight(ex:Exercise, workouts:Workout[]): WeightBest[];   // Gewicht absteigend; REPS_ONLY: ein Eintrag weightKg 0
export function isRecord(ex:Exercise, earlierSets:LoggedSet[], candidate:LoggedSet): boolean;
export interface SessionPoint { date:LocalDate; maxWeightKg:number; estimatedMax:number; bestReps:number }
export function sessionPoints(ex:Exercise, workouts:Workout[]): SessionPoint[];
export function sessionsWithoutProgress(values:number[]): number;
```

- [ ] **Step 1: Tests:** portiere `RestDayTest` (9 Fälle inkl. Sonntag-Guard) und `RecordsTest` komplett; ergänzt: multi-weight Reihenfolge, Gleichstand `startedAt`, `82.5`, null-Gewicht nie Rekord.
- [ ] **Step 2–5:** RED → GREEN → Commit `feat: rest day and records`.

### Task 6: Startübungen mit deterministischen IDs

**Files:** Create: `src/domain/uuid3.ts`, `src/domain/starterExercises.ts`. Test: `src/domain/starterExercises.test.ts`. Quelle: `StarterExercises.kt`, `StarterExercisesTest.kt`, `2026-11-10-startuebungen.md`.

**Interfaces — Produces:** `export function nameUuid(name:string): string` (MD5 von UTF-8, Version-3/Variante-Bits, wie Java); `export const starterExercises: Exercise[]` (49 Einträge, `updatedAt = EPOCH`, `archived=false`, Liegestütze gerade/hoch/runter `REPS_ONLY` in `CHEST`, übrige `WEIGHT_REPS`).

- [ ] **Step 1: Tests:** `nameUuid_matchesJavaValues` (die drei Prüfwerte aus „Global Constraints“), `containsAllListedExercises` (Namen und Gruppen verbatim aus der Startliste, geordnet je Gruppe, 49 gesamt: Brust 10, Schulter 5, Trizeps 5, Rücken 8, Bizeps 4, Nacken 3, Beine 6, Waden 3, Bauch 5), `liegestuetze_areRepsOnly`, `idsAreUnique`, `idRule_equalsNameUuid`.
- [ ] **Step 2–5:** RED → GREEN → Commit `feat: starter exercises`.

### Task 7: Speicher (Dexie) und Repository

**Files:** Create: `src/data/db.ts`, `src/data/repository.ts`. Test: `src/data/repository.test.ts`. Quelle: `FitnessRepository.kt`, `RepositoryTest.kt`, `SeedIfEmptyTest.kt`, `WorkoutDaoRace`-Tests (`runningOrCreate`).

**Interfaces — Produces:**
```ts
export class FitnessDb extends Dexie {  // Tabellen: exercises(id), workouts(id,date,finishedAt), settings(id=1), tombstones(id), secrets(key), meta(key)
  constructor(name?:string) }
export class FitnessRepository {
  constructor(db:FitnessDb, now?:()=>Date, newId?:()=>string)
  observeExercises(cb:(e:Exercise[])=>void): ()=>void;   // Dexie liveQuery; gleiche für observeWorkouts, observeSettings, observeTombstones
  exercisesNow(): Promise<Exercise[]>; workoutsNow(): Promise<Workout[]>; settingsNow(): Promise<Settings>;
  saveWorkout(w:Workout): Promise<void>;                 // setzt updatedAt = now, Upsert inkl. Sätzen atomar
  deleteWorkout(id:string): Promise<void>;               // löscht + schreibt Tombstone (nur wenn finishedAt != null; laufendes Training: kein Tombstone)
  saveExercise(e:Exercise): Promise<void>; archiveExercise(id:string): Promise<void>; saveExercises(list:Exercise[]): Promise<void>; // updatedAt = now
  saveSettings(s:Settings): Promise<void>;
  runningWorkout(): Promise<Workout|null>;               // neuestes unfertiges (startedAt desc, id)
  runningOrCreate(create:()=>Workout): Promise<Workout>; // Lesen+Anlegen in EINER Transaktion, auch über Tabs hinweg race-frei
  exerciseCount(): Promise<number>;
  replaceAll(data:{exercises:Exercise[]; workouts:Workout[]; settings:Settings; tombstones:Tombstone[]}): Promise<void>; // eine Transaktion
  seedIfEmpty(): Promise<void>;                          // nur wenn exerciseCount()===0, atomar, Seeds mit updatedAt=EPOCH
  getSecret(key:string): Promise<string|null>; setSecret(key:string, v:string|null): Promise<void>;
}
```
Lenient Lesen: unbekannte `group`/`kind`-Werte in gespeicherten Exercises → `CHEST`/`WEIGHT_REPS` (History bleibt), unbekannte Gruppen in Settings/Quick-Entry werden übersprungen.

- [ ] **Step 1: Tests (`fake-indexeddb`):** portiere die 12 `RepositoryTest`-Fälle (Round-Trip mit Sätzen und Reihenfolge, `runningWorkout_returnsOnlyUnfinished`, `runningWorkout_newestUnfinishedWins`, `archivedExercise_keptWithHistory`, `deleteWorkout_removesItsSets`, `settings_defaultWhenEmpty`, Quick-Entry-Round-Trip, `saveWorkout_twice_replacesSets`, `replaceAll_wipesAndRewrites`, lenientes Lesen), `SeedIfEmptyTest` (nur wenn leer, idempotent, zählt archivierte mit, atomar), `runningOrCreate_20concurrentCalls_createsExactlyOne`, `runningOrCreate_acrossTwoRepositoryInstances_oneWorkout` (zwei `FitnessRepository` auf derselben DB = zwei Tabs), `deleteFinishedWorkout_writesTombstone`, `deleteRunningWorkout_writesNoTombstone`, `saveWorkout_setsUpdatedAt`, `secrets_roundTrip_andNotInWorkoutsOrExports`.
- [ ] **Step 2–5:** RED → GREEN → Commit `feat: indexeddb repository`.

### Task 8: Export-Datei, Import-Plan und Merge

**Files:** Create: `src/data/exportFile.ts`. Test: `src/data/exportFile.test.ts`. Quelle: `ExportFile.kt`, `ExportFileTest.kt`, Import-Teile von `SettingsViewModel`/`ImportExportTest`.

**Interfaces — Produces:**
```ts
export interface ExportFile { formatVersion:2; exercises:Exercise[]; workouts:Workout[]; settings:Settings; deleted:Tombstone[] }
export function toJson(f:ExportFile): string;                         // pretty, formatVersion zuerst
export type ParseResult = {ok:true; file:ExportFile} | {ok:false; error:string};   // wirft nie
export function parseExport(json:string): ParseResult;                // v1 → updatedAt=EPOCH, deleted=[]; Version vor dem Rest prüfen; unbekannte Enum-Werte → Fehler; laufende Workouts (finishedAt null) aus Importen entfernen
export function dedupeById(f:ExportFile): {file:ExportFile; dropped:number};  // erstes gewinnt
export interface ImportPlan { newExercises:number; newWorkouts:number; conflictingIds:number }
export function planImport(existing:ExportFile, incoming:ExportFile): ImportPlan;
export function mergeImport(existing:ExportFile, incoming:ExportFile): ExportFile;      // vorhandene gewinnen bei gleicher ID, Settings unverändert
export function replaceImport(existing:ExportFile, incoming:ExportFile, nowIso:IsoInstant): ExportFile; // Importeinträge updatedAt=now; lokale Einträge fehlend im Import → entfernt + Tombstones
```

- [ ] **Step 1: Tests:** portiere die 7 `ExportFileTest`-Fälle (`roundTrip_keepsEverything` mit REPS_ONLY, archiviert, null-Gewicht, Quick-Entry mit Notiz, nicht-default Settings), `unknownFormatVersion_isRejected` (auch bei falsch geformtem Rest, Meldung nennt die Version), `malformedJson_returnsFailure_doesNotThrow`, `unknownEnumValue_returnsFailure`; plus: `v1File_isAccepted_withEpochUpdatedAt`, `importDropsRunningWorkouts`, `dedupe_firstWins_andCountsDropped`, `merge_keepsExisting`, `replace_createsTombstonesForMissingLocalEntries`, `replace_stampsImportedEntriesWithNow`, `export_neverContainsSecrets` (Typ lässt kein Secret-Feld zu; Test serialisiert und sucht nach dem Wort `token`).
- [ ] **Step 2–5:** RED → GREEN → Commit `feat: export file, import plan and merge`.

### Task 9: Sync-Merge (rein)

**Files:** Create: `src/sync/merge.ts`. Test: `src/sync/merge.test.ts`.

**Interfaces — Consumes:** Task 8 (`ExportFile`), Task 2. **Produces:**
```ts
export type SyncData = Pick<ExportFile,'exercises'|'workouts'|'settings'|'deleted'>;
export function mergeSync(local:SyncData, remote:SyncData): SyncData;
```
Regeln (Spec „Abgleich“): Vereinigung nach ID; gleiche ID → neueres `updatedAt` gewinnt, bei Gleichstand der lokale; Settings als Ganzes nach `updatedAt`; Tombstone entfernt Eintrag mit `updatedAt ≤ deletedAt`; später geänderter Eintrag überlebt und der Tombstone entfällt; Tombstones werden vereinigt (neueres `deletedAt` pro ID); laufende Workouts (`finishedAt===null`) werden aus `remote` ignoriert und aus der Ausgabe nicht hochgeladen — `local` laufende bleiben aber in einer separaten Rückgabe erhalten: `mergeSync` bekommt nur abgeschlossene lokale Workouts; der Aufrufer (Task 10) hält das laufende Training heraus.

- [ ] **Step 1: Tests:** `unionById`, `newerUpdatedAtWins`, `tieKeepsLocal`, `settingsWholeObjectByUpdatedAt`, `tombstoneRemovesOlderEntry`, `editedAfterTombstone_survives_andTombstoneDropped`, `deletedOnA_notResurrectedFromBStaleCopy` (Review Focus 1), `seedDefaultsEpoch_neverOverwriteRemoteRename` und `seedExercisesEpoch_loseAgainstRemoteArchive` (Review Focus 2), `runningWorkoutsInRemote_areIgnored`, `idempotent_mergeTwiceSameResult`, `commutative_forDisjointData`.
- [ ] **Step 2–5:** RED → GREEN → Commit `feat: sync merge`.

### Task 10: GitHub-Gateway und Sync-Service

**Files:** Create: `src/sync/github.ts`, `src/sync/syncService.ts`. Test: `src/sync/syncService.test.ts`, `src/sync/github.test.ts`.

**Interfaces — Produces:**
```ts
export interface SyncConfig { repo:string /* 'besitzer/name' */; path:string; branch:string }
export class AuthError extends Error{} export class NotFoundError extends Error{} export class ConflictError extends Error{} export class NetworkError extends Error{}
export interface GitHubGateway {
  getFile(): Promise<{content:string; sha:string}|null>;                 // null = Datei existiert nicht
  putFile(content:string, sha:string|null, message:string): Promise<{sha:string}>;   // wirft ConflictError bei 409/422
  test(): Promise<void>;                                                  // Repo erreichbar + Schreibrecht, sonst typisierter Fehler
}
export function createGitHubGateway(cfg:SyncConfig, token:string, fetchFn?:typeof fetch): GitHubGateway;
// REST: GET/PUT https://api.github.com/repos/{repo}/contents/{path}?ref={branch}; GET mit Accept: application/vnd.github.raw+json; Inhalt UTF-8 → Base64 korrekt (Umlaute!); nie das Token in Fehlertexte
export interface SyncResult { downloadedWorkouts:number; uploadedWorkouts:number; at:IsoInstant }
export async function runSync(repo:FitnessRepository, gateway:GitHubGateway, deviceName:string, now?:()=>Date): Promise<SyncResult>;
```
`runSync`: lokalen Snapshot (nur abgeschlossene Workouts, Exercises, Settings, Tombstones) lesen → `getFile` → `parseExport` (Fehler → Abbruch ohne Änderung) → `mergeSync` → Ergebnis lokal in **einer** Transaktion speichern, ohne zwischenzeitliche lokale Änderungen zu überschreiben (Einträge, deren `updatedAt` seit dem Snapshot gestiegen ist, bleiben unberührt und werden beim nächsten Abgleich erfasst) → `putFile` (Commit-Nachricht „Sync <Gerät> <ISO>“); bei `ConflictError` höchstens 3 Wiederholungen ab `getFile`; danach `ConflictError` nach oben. Erste Datei: `sha = null`. Vor dem Schreiben nur schreiben, wenn sich der Inhalt gegenüber dem Remote geändert hat.

- [ ] **Step 1: Tests (Fake-Gateway im Speicher mit Versionszähler und optional erzwungenen Konflikten):** `firstSync_createsFile`, `secondDevice_downloadsAndMerges`, `conflict_retriesThenSucceeds`, `conflictThreeTimes_failsWithoutDataLoss`, `runningWorkout_neverUploaded_andUntouched` (Review Focus 3), `deleteOnA_syncA_syncB_removesOnB` (Review Focus 1, End-to-End mit zwei Repositories), `freshDeviceSeeds_dontOverwriteRemote` (Review Focus 2), `localEditDuringSync_isNotOverwritten`, `corruptRemote_abortsWithoutChange`, `unchangedContent_isNotWritten`, `errorMessages_neverContainToken` (Review Focus 4), `networkOffline_reportsNetworkError`. `github.test.ts` (Fake-`fetch`): Base64 mit Umlauten, korrekte Header/URL/Branch, 401/403 → `AuthError`, 404 → `NotFoundError` bzw. `null` bei `getFile`, 409/422 → `ConflictError`, Token nur im `Authorization`-Header.
- [ ] **Step 2–5:** RED → GREEN → Commit `feat: github gateway and sync service`.

### Task 11: App-Rahmen, Navigation, Tageswechsel

**Files:** Create: `src/app/AppRoot.tsx`, `src/app/routes.tsx`, `src/app/useToday.ts`, `src/app/RepoContext.tsx`, `src/ui/theme.css`, `src/ui/format.ts`. Test: `src/app/AppRoot.test.tsx`, `src/app/useToday.test.ts`. Quelle: `Navigation.kt`, `MainActivity.kt`.

**Interfaces — Produces:** Routen (HashRouter): `/` Start, `/training`, `/schnell` und `/schnell/:id`, `/trainings`, `/trainings/:id`, `/verlauf/:exerciseId`, `/einstellungen`, `/uebungen`; `RepoProvider`/`useRepo()`; `useToday(nowFn?)` liefert `LocalDate` und aktualisiert sich bei Tageswechsel (60-s-Ticker nur bei sichtbarem Tab + sofort bei `visibilitychange` zu „visible“); `goTo`/`popIfCurrent(route)`-Helfer, die Doppel-Navigation verhindern; CSS: dunkles Theme, `padding: env(safe-area-inset-*)` am Root, Mindest-Touch-Ziel 48 px, `viewport-fit=cover`; beim Start `seedIfEmpty()` in try/catch (nie Absturz).

- [ ] **Step 1: Tests:** `useToday_recomputesAtMidnight_viaTickerAndVisibility` (Review Focus 5, mit injizierter Uhr), `appRoot_seedsOnFirstStart_andNeverCrashesOnSeedError`, `doubleTapNavigation_pushesOnce`, `popIfCurrent_doesNotPopWhenRouteChanged`, `rootAppliesSafeAreaPadding`.
- [ ] **Step 2–5:** RED → GREEN → Commit `feat: app shell`.

### Task 12: Startseite

**Files:** Create: `src/ui/home/useHomeState.ts`, `src/ui/home/HomeScreen.tsx`. Test: `src/ui/home/useHomeState.test.ts`, `src/ui/home/HomeScreen.test.tsx`. Quelle: `HomeViewModel.kt`, `HomeScreen.kt`, `HomeViewModelTest.kt`, `HomeScreenTest.kt`.

**Interfaces — Consumes:** Tasks 3–5, 7, 11. **Produces:**
```ts
export interface ExerciseRecord { exercise:Exercise; top:WeightBest; allWeights:WeightBest[] }
export interface HomeState { cards:GroupCard[]; rest:RestStatus; records:ExerciseRecord[]; runningSince:LocalDate|null /* nur wenn < heute */; hasRunningWorkout:boolean }
export function computeHomeState(today:LocalDate, workouts:Workout[], exercises:Exercise[], settings:Settings): HomeState; // rein
export function useHomeState(): HomeState|null;
```
Rekorde: nur nicht archivierte Übungen mit ≥ 1 abgehaktem Satz (laufende Trainings zählen mit), nach Name sortiert, Zeile mit schwerstem Gewicht; Rest-Zeile nutzt `anyTrainingDays`. UI: Texte und Test-IDs aus der Kotlin-Version (`card_<GROUP>`, `records_list`, `record_<id>`, `history_<id>`, `btn_start`, `btn_quick`, `btn_workouts`, `btn_settings`), „Diese Woche · Mo–So“, „Ruhetag: x/y“ (✓ / „Ruhetag bald nötig“), Karten-Texte „2/2 ✓“, „1/2 offen“, „heute 2/3 Sätze“, „Pause, ab Do wieder“, Punkte ●○, Rekordliste mit fester Höhe und eigenem Scroll, Tippen klappt alle Gewichte auf, „Verlauf“-Button; „+ Training starten“ bzw. „Training fortsetzen“ (bei altem laufenden Training „Training fortsetzen (vom Mo 09.11.)“).

- [ ] **Step 1: Tests:** portiere `HomeViewModelTest` (Rekorde ohne archivierte/ohne Übungen ohne Sätze, Name-Reihenfolge ungleich ID-Reihenfolge, Schnell-Eintrag erzeugt keinen Rekord, `hasRunningWorkout` false wenn alle fertig, Tageswechsel ohne DB-Schreiben) und `HomeScreenTest` (Gruppierung Push/Pull/Beine & Core, „2/2 ✓“, „Ruhetag: 0/1“, atRisk-Hinweis, Rekord auf-/zuklappen, REPS_ONLY „25 Wdh.“, Button-Wechsel, Navigation der Buttons, Pause-Text, InProgress-Text, `startButton_showsDateWhenRunningWorkoutIsOld`).
- [ ] **Step 2–5:** RED → GREEN → Commit `feat: home screen`.

### Task 13: Training live (Controller und Bildschirm)

**Files:** Create: `src/ui/workout/prefill.ts`, `src/ui/workout/useWorkoutController.ts`, `src/ui/workout/WorkoutScreen.tsx`, `src/ui/workout/parts.tsx` (ExerciseCard, SetRow, Picker, Dialoge — gemeinsam für Task 15). Test: `src/ui/workout/*.test.ts(x)`. Quelle: `WorkoutViewModel.kt`, `WorkoutScreen.kt`, `WorkoutParts.kt`, `Prefill.kt` und alle Tests unter `ui/workout/`.

**Interfaces — Produces:**
```ts
export function prefill(prev:LoggedSet|null, lastTime:LoggedSet|null, ...): {weightKg:number|null; reps:number};   // Reihenfolge: vorheriger Satz im Training → gleicher Index letztes Mal → letzter Satz letztes Mal → {null,0}
export function lastTimeSets(exerciseId:string, workouts:Workout[], before?:{date:LocalDate;startedAt:IsoInstant}): LoggedSet[];   // abgehakte Sätze des letzten ABGESCHLOSSENEN Trainings
export function lastTimeLine(sets:LoggedSet[], kind:ExerciseKind): string;  // '80 kg × 5 · 80 × 5 · 82,5 × 4' / '25 · 22 · 20 Wdh.' / 'Noch kein Training'
export function useWorkoutController(opts:{workoutId?:string}): WorkoutController;   // ohne workoutId = laufendes Training (resume-or-create), mit workoutId = Bearbeiten eines abgeschlossenen
// WorkoutController: state (workout, exercises, lastTime pro Übung, historyLoaded, notFound, staleSince, banner),
// addExercise(id) [fügt sofort einen vorbelegten ersten Satz hinzu], createExercise(name,group,kind), removeExercise(id), addSet(exId), updateSet(setId,{weightKg?,reps?}), toggleDone(setId),
// deleteSet(setId) [+ undoDeleteSet()], finish(), discard(), events: recordHint, tickRejected, canTick(set,kind)
```
Regeln aus der Kotlin-Version und den Android-Rulings: Sofort-Speichern jeder Änderung (letzter Stand gewinnt, serialisiert); `toggleDone` nur bei `reps>0` und (REPS_ONLY oder Gewicht≠null), sonst Hinweis „Gewicht und Wdh. eingeben“ / „Wdh. eingeben“; ein abgehakter Satz bleibt abgehakt, solange Felder bearbeitet werden (rohe Texteingabe nur im UI-Zustand, ins Modell nur gültige Werte; Eingabefilter: Ziffern + höchstens ein Trennzeichen `,`/`.`, ≤ 2 Nachkommastellen, max. 4 Vorkommastellen); Rekord-Hinweis „Neuer Rekord: <Übung> <Gewicht> × <Wdh.>“ gegen Sätze aus ANDEREN Trainings plus die übrigen abgehakten Sätze derselben Übung im selben Training, nie beim allerersten Satz; `finish()` verwirft ungetickte Sätze und Übungen ohne abgehakten Satz, löscht das Training bei 0 abgehakten Sätzen, sonst `finishedAt = now`, Datum bleibt das Startdatum; Verwerfen mit Rückfrage; Übung mit ≥ 1 abgehaktem Satz entfernen nur nach Rückfrage; Satz löschen mit Rückgängig-Hinweis (stellt gleiche ID, Position, Werte, Haken wieder her); Übung nur einmal pro Training; „Neue Übung“-Formular (Name nicht leer, Gruppe, Art); `staleSince` = Startdatum, wenn < heute (Banner „Dieses Training läuft seit Mo 09.11.“); im Bearbeiten-Modus: Training laufend/Schnell-Eintrag/unbekannt → „Training nicht gefunden“ ohne Schreibzugriff, „Letztes Mal“ und Rekord-Hinweis nur aus früheren Trainings, unbekannte Übungs-IDs → Karte „Unbekannte Übung“, Aufräumen beim Verlassen (Zurück-Knopf, Browser-Zurück, Seitenwechsel/`pagehide`) genau einmal (verwirft ungetickte Sätze/leere Übungen, löscht bei 0 abgehakten Sätzen); `finishedAt/date/startedAt` ändern sich dabei nie. Zwei Tabs: `runningOrCreate` (Task 7) garantiert ein laufendes Training. Timer-Kopf „Training · HH:MM h“ (Aktualisierung ~ alle 30 s, injizierbare Uhr).

- [ ] **Step 1: Tests:** portiere alle Tests von `WorkoutViewModelTest`, `WorkoutScreenTest` (Namen aus der Kotlin-Version: `prefill_*`, `finish_*`, `everyChange_isPersisted`, `repsOnlyExercise_hasNoWeightField`, `lastTimeLine_*`, `toggleDone_*`, `deleteSetAndExercise_*`, `tickingSetWithoutWeight_isIgnored`, `resumesRunningWorkoutInsteadOfCreatingSecond`, `newExercise_canBeCreatedAndAdded`, `discard_deletesRunningWorkout`, Tests der Fix-Runden: ticked-edit-bleibt-getickt, Filter „1.2.3“/„.“ abgelehnt, Undo, Bestätigungsdialog, erster Satz bei Neuaufnahme, Hinweis bei ✓ ohne Werte, `finish_afterMidnight_keepsStartDate`, Touch-Ziel ≥ 48 px per `min-height/min-width`-Style-Test), plus die Edit-Modus-Tests aus `ui/history` (Cleanup, Idempotenz, unbekannte Übung, Not-found, Rekord-Fallback über Home). Alle ohne feste Wartezeiten.
- [ ] **Step 2–5:** RED → GREEN → Commit in zwei Teilen (`feat: workout controller`, `feat: workout screen`).

### Task 14: Schnell-Eintrag

**Files:** Create: `src/ui/quick/useQuickEntry.ts`, `src/ui/quick/QuickEntryScreen.tsx`. Test: `src/ui/quick/*.test.ts(x)`. Quelle: `QuickEntryViewModel.kt`, `QuickEntryScreen.kt`, Tests.

Verhalten wie Android (Datum Standard heute, nicht in der Zukunft — Clamp im Controller; neun Gruppen-Chips; optionale Notiz leer → `null`; „Speichern“ deaktiviert ohne Gruppe und während des Speicherns; `startedAt` = jetzt wenn Datum = heute, sonst 12:00 lokal; `finishedAt = startedAt` nie `null`; Bearbeiten über `/schnell/:id`, überschreibt dieselbe ID, nie ein Nicht-Quick-Training („Eintrag nicht gefunden“, Speichern gesperrt); Wirkung auf Wochenkarten/Pause/Ruhetag ohne Rekord).

- [ ] **Step 1: Tests:** portiere `QuickEntryViewModelTest`/`QuickEntryScreenTest` (`saveDisabled_withoutGroup`, `saveWithLegsAndAbs_countsBothGroupsForTheDay`, `quickEntry_createsNoRecord`, `quickEntry_isFinished_soHomeShowsNoResumeButton`, `noteBlank_savedAsNull`, `futureDate_*`, `editMode_prefillsAndOverwritesSameId`, `editNormalWorkout_neverOverwritten`, `editMissingId_savesNothing`, `cancel_savesNothing`, `doubleTapSave_createsOneEntry`, `quickLegsYesterday_showsPauseAndNoRestDay`).
- [ ] **Step 2–5:** RED → GREEN → Commit `feat: quick entry`.

### Task 15: Trainingsliste und Detail

**Files:** Create: `src/ui/history/useWorkoutList.ts`, `src/ui/history/WorkoutListScreen.tsx`, `src/ui/history/WorkoutDetailScreen.tsx`. Test: `src/ui/history/*.test.ts(x)`. Quelle: `WorkoutListViewModel.kt`, `WorkoutListScreen.kt`, `WorkoutDetailScreen.kt`, Tests.

Liste: abgeschlossene Trainings nach `date` absteigend, dann `startedAt`; laufendes nicht gelistet; Zeile „Mi 11.11.2026“ + Gruppen mit abgehakten Sätzen + „N Sätze“/„1 Satz“, Schnell-Einträge zeigen Notiz oder „Training erledigt“ + Gruppen; Tippen öffnet `/trainings/:id` bzw. `/schnell/:id`; „Löschen“ mit Bestätigung (erzeugt Tombstone); Leerzustand „Noch keine Trainings“; Detail nutzt `useWorkoutController({workoutId})` und die gemeinsamen Komponenten aus Task 13, „Training bearbeiten“, „Training löschen“ mit Bestätigung, „‹ Zurück“.

- [ ] **Step 1: Tests:** portiere die 14+1 Tests der Task-12-Android-Fassung (`list_isSortedNewestFirst_andExcludesRunning`, `list_rowShowsGroupsAndSetCount`, `list_quickEntryRowShowsNoteAndGroups`, Navigation, `list_deleteWithConfirmation_removesWorkout` inkl. Tombstone, `list_emptyState`, `detail_*`) und `deleteRecordSetInPastWorkout_homeRecordFallsBack`, `changeExerciseGroup_movesCountsRetroactively`.
- [ ] **Step 2–5:** RED → GREEN → Commit `feat: workout list and detail`.

### Task 16: Übungsverlauf (Diagramm)

**Files:** Create: `src/ui/exerciseHistory/useExerciseHistory.ts`, `src/ui/exerciseHistory/ExerciseHistoryScreen.tsx`, `src/ui/exerciseHistory/LineChart.tsx`, `src/ui/exerciseHistory/chartMath.ts`. Test: dazu. Quelle: `ExerciseHistoryViewModel.kt`, `ExerciseHistoryScreen.kt`, `LineChart.kt`.

**Interfaces — Produces:** `chartCoordinates(values:number[], width:number, height:number, padding:{l:number;r:number;t:number;b:number}): {x:number;y:number}[]`, `yAxisRange(values:number[]): {lo:number;hi:number}` (±5 %, flache Reihe ±max(5 %,1), unteres Ende nie < 0), `yAxisTicks(lo:number, hi:number, opts?:{integerOnly?:boolean}): number[]` (3–4 „schöne“ Ticks: kleinster Schritt aus {1,2,2,5,5}×10^k mit 3–4 Vielfachen im Bereich, sonst 3 gerundete Ticks unten/Mitte/oben; Final-Fix-Welle Ledger 1). SVG-Diagramm (kein Chart-Paket) mit `aria-label`-Zusammenfassung; Umschalter „Geschätztes Maximum“ (Standard) / „Höchstes Gewicht“, REPS_ONLY ohne Umschalter mit „Wdh.“; Kopf mit letztem Wert/Bestwert; Hinweis „Seit N Trainings kein Fortschritt“ ab N ≥ 4 oder „Neuer Bestwert im letzten Training“ (sich ausschließend); < 2 Punkte → „Noch zu wenig Daten“; archivierte Übung zeigt Verlauf; unbekannte ID → „Übung nicht gefunden“; Datenbasis wie Home (laufende Trainings zählen mit).

- [ ] **Step 1: Tests:** portiere `ExerciseHistoryScreenTest`/`ExerciseHistoryViewModelTest` (12 Verträge) plus `chartCoordinates_*` (flach, zwei Punkte, y invertiert, nie NaN), `yAxis_neverNegative_forZeroBasedSeries`, `selectedSeriesDrivesHints` (e1RM steigt, Gewicht stagniert → Umschalten ändert den Hinweis).
- [ ] **Step 2–5:** RED → GREEN → Commit `feat: exercise history chart`.

### Task 17: Einstellungen, Übungsverwaltung, Export/Import, Sync-Oberfläche

**Files:** Create: `src/ui/settings/SettingsScreen.tsx`, `src/ui/settings/useSettings.ts`, `src/ui/settings/ExerciseManagerScreen.tsx`, `src/ui/settings/useExerciseManager.ts`, `src/ui/settings/useImportExport.ts`, `src/ui/settings/SyncSection.tsx`, `src/ui/settings/useSync.ts`. Test: dazu. Quelle: `SettingsViewModel.kt`, `SettingsScreen.kt`, `ExerciseManagerViewModel.kt`, `ExerciseManagerScreen.kt`, `ImportExport.kt`, Tests.

Verhalten: Stepper mit Bereichen aus „Global Constraints“, Änderungen sofort gespeichert (Deltas seriell, geklemmt), Beschriftungen „Wochenziel Brust erhöhen/verringern“ usw. als `aria-label`; Übungsverwaltung (Gruppen, „Archiviert“ eingeklappt mit „Wiederherstellen“, neue Übung, Umbenennen, Gruppenwechsel mit Hinweis „wirkt rückwirkend“, Art nur änderbar solange keine Sätze existieren, Archivieren mit Bestätigung; Archivierte erscheinen nicht im Übungs-Picker); Export als Datei-Download `fitness-export-YYYY-MM-DD.json` (Anzahl-Hinweis), Import per Dateiauswahl mit Zustandsautomat Idle → Planned(plan, dropped) → ConfirmReplace → Done/Error, Dialog „X neue Übungen, Y neue Trainings, Z Konflikte (vorhandene bleiben bei Konflikt erhalten)“, „Zusammenführen“ (Standard), „Alles ersetzen“ nur nach zweiter Bestätigung mit Hinweis auf Abgleich und ggf. laufendes Training, „Abbrechen“ ändert nichts; Sync-Bereich: Felder Repo/Pfad/Branch/Token (Passwortfeld), „Verbindung testen“, „Synchronisieren“, Status „Letzter Abgleich: …“, deutsche Fehlertexte je Fehlerklasse, Kurzanleitung (Repo anlegen, Fine-grained Token „Contents: Read and write“ nur für dieses Repo), „Token löschen“; speichert Konfiguration in `meta`, Token in `secrets`.

- [ ] **Step 1: Tests:** portiere die Settings-/Manager-/ImportExport-Tests (`goalAndPause_changeable_andAffectHomeImmediately`, `minSetsAndRestDays_changeable_withBounds` (Bounds auf Controller-Ebene), `exercise_createRenameArchive_archivedHiddenFromPicker_dataKept`, `exercise_kindLockedWhenSetsExist`, `export_writesValidJsonWithAllData`, alle `import_*`-Fälle, `steppers_haveGermanLabels`) plus Sync-UI: `testConnection_showsGermanErrorPerClass`, `tokenField_isPasswordType_andNeverRendered`, `syncButton_disabledWhileRunning`, `syncSuccess_showsCounts`, `clearToken_removesSecret`, `exportAndSyncFile_neverContainToken` (Review Focus 4).
- [ ] **Step 2–5:** RED → GREEN → Commit in Teilen (`feat: settings and exercise manager`, `feat: data export and import ui`, `feat: github sync ui`).

### Task 18: PWA, Persistenz-Anfrage, Update-Hinweis, Deployment

**Files:** Create: `public/icons/*` (192, 512, maskable, apple-touch-icon — einfache eigene Grafik, z. B. Hantel-Symbol in SVG erzeugt), `vite.config.ts` (PWA-Plugin: Manifest „Fitness“, `display: standalone`, dunkle `theme_color`/`background_color`, `lang: de`, `start_url`/`scope` relativ zu `VITE_BASE`), `src/pwa/registerSw.ts`, `src/pwa/UpdateBanner.tsx`, `src/pwa/persistentStorage.ts`, `.github/workflows/deploy.yml` (Build + Pages-Deployment bei Push auf `main`, `VITE_BASE=/fitness-web/`). Test: `src/pwa/*.test.ts(x)`.

**Interfaces — Produces:** `requestPersistentStorage(): Promise<'granted'|'denied'|'unsupported'>` (ruft `navigator.storage.persist()` einmal beim Start, Ergebnis in den Einstellungen sichtbar mit Hinweis auf Export-Backup); `UpdateBanner` „Neue Version verfügbar – neu laden“ (lädt erst neu, wenn kein laufendes Training mit ungespeicherten Eingaben offen ist — Eingaben sind sofort gespeichert, daher: Neuladen nur auf Tipp).

- [ ] **Step 1: Tests:** `requestPersistentStorage_mapsResults` (Fakes für `navigator.storage`), `updateBanner_showsWhenNeedRefresh_andReloadsOnTap`, `manifest_hasRequiredFields` (liest das generierte/konfigurierte Manifest: Name, Icons 192/512/maskable, `display`, `lang`), `build_hasNoExternalUrls` (durchsucht `dist/` nach `http`-URLs außer `api.github.com` und W3C-Namespaces; läuft nach `npm run build`).
- [ ] **Step 2–5:** RED → GREEN; `npm run build` erfolgreich; Commit `feat: pwa and deployment`.

### Task 19: Gesamtprüfung und Geräte-Checkliste

**Files:** Create: `docs/manual-device-checklist.md`; Modify: `README.md` (Einrichtung: Repos anlegen, Pages aktivieren, Daten-Repo privat, Token, erster Abgleich, Backup-Hinweis).

- [ ] **Step 1:** `npm run test && npm run typecheck && npm run build` komplett grün (Zahlen berichten); Test-Suite zweimal hintereinander ohne Fehler (Flakiness-Check).
- [ ] **Step 2:** Checkliste für Matthias schreiben: Installation auf Android-Chrome und iOS-Safari („Zum Home-Bildschirm“), Offline-Start, Training live mit Tastatur (Feld bleibt sichtbar), Safe-Area/Statusleiste, Haken-Verhalten beim Bearbeiten, Rückgängig, Doppel-Tap, App über Mitternacht, Export/Import-Round-Trip, `navigator.storage.persist()`-Status, erster und zweiter Gerät-Abgleich inkl. Löschen auf A → B, Token-Rotation.
- [ ] **Step 3:** Commit `docs: setup guide and device checklist`.
