# Fitness-Tracker als Web-App (PWA) – Design

Stand: 2026-11-18. Autor: Claude gemeinsam mit Matthias (einziger Nutzer).
Dieses Dokument ist die Änderung gegenüber dem Android-Design. **Funktional gilt weiterhin das Android-Design**; hier steht, was anders ist, und alles, was für die Web-Version neu festgelegt wurde.

## Quellen (lesen!)

- Funktionales Design (binding für alle Funktionen, Regeln, Texte, Bildschirme): `/Users/matthiasstein/fitness-app/docs/superpowers/specs/2026-11-09-fitness-tracker-design.md` (inkl. Präzisierungen 1–10) und `.../2026-11-10-startuebungen.md` (Startliste, 49 Übungen).
- Ausführungsprotokoll der Android-Umsetzung mit allen getroffenen Entscheidungen, Rulings und bekannten Fallstricken: `/Users/matthiasstein/fitness-app/docs/superpowers/plans/2026-11-10-fitness-tracker-mvp-ledger.md`.
- Referenzimplementierung (Kotlin) der Fachlogik und Testfälle, als Vorlage zum Portieren: `/Users/matthiasstein/fitness-app/app/src/main/java/app/fitness/domain/` (Model, Counting, WeekStatus, RestDay, Records) und die zugehörigen Tests unter `app/src/test/java/app/fitness/domain/`. Die UI-Logik (ViewModels) unter `app/src/main/java/app/fitness/ui/` ist ebenfalls Referenz für das Verhalten.

## Absicht und Warum

Matthias wollte ursprünglich eine Android-App. Er will die Lösung jetzt als **Web-App im Browser**, die er „von überall“ öffnen kann, ohne laufende Kosten. Er trainiert hauptsächlich mit dem Android-Handy und an ~2 Tagen pro Woche mit einem iPhone; zusätzlich will er sie am Mac nutzen. Mehrere Geräte sollen dieselben Daten sehen. Die Android-App (Repo `~/fitness-app`, Branch `mvp`) ist fertig gebaut, wurde aber nie auf einem Gerät installiert; sie bleibt unverändert als Vorlage liegen.

## Ziele

1. Alle MVP-Funktionen des Android-Designs in einer mobilen Web-App (PWA): Startseite mit Wochenübersicht und Rekorden, Training live, Schnell-Eintrag „Training erledigt“, Trainingsliste mit Bearbeiten/Löschen, Übungsverlauf mit Diagramm, Einstellungen, Übungsverwaltung, Export/Import als JSON-Datei.
2. **Läuft offline** nach dem ersten Laden (Studio hat oft schlechten Empfang): Alle Daten liegen lokal im Browser (IndexedDB), die App funktioniert ohne Netz.
3. **Mehrgeräte-Abgleich über GitHub**: Ein Knopf „Synchronisieren“ gleicht die lokalen Daten mit einer JSON-Datei in einem privaten GitHub-Repository ab (siehe unten).
4. **Keine Kosten**: nur statisches Hosting (GitHub Pages) und ein privates GitHub-Repo für die Daten. Kein Server, keine Datenbank-Dienste, keine Konten außer dem vorhandenen GitHub-Account.
5. Installierbar zum Startbildschirm (Web-App-Manifest, Service Worker, Icons) auf Android (Chrome), iOS (Safari „Zum Home-Bildschirm“) und Desktop.

## Nicht-Ziele

- Server, eigenes Backend, Login/Konten, Mehrbenutzer, Push-Nachrichten.
- Automatischer Hintergrund-Abgleich (nur Knopf; Ausnahme siehe „Abgleich beim Öffnen“ unten, optional).
- Ende-zu-Ende-Verschlüsselung der Daten im Repo (Schutz: privates Repo).
- Alles, was im Android-Design Nicht-Ziel war (Ernährung, Körperwerte, Trainingspläne, Tab-Navigation …).
- Eine native Android- oder iOS-App.

## Anti-Ziele

- Datenverlust (lokal oder durch den Abgleich): kein Abgleich darf lokale Daten still überschreiben oder gelöschte Trainings wieder auftauchen lassen (siehe Tombstones).
- Training eintragen dauert länger als auf Papier (große Touch-Ziele ≥ 48 px, kein Warten auf Netz, Sofort-Speichern).
- Das GitHub-Token landet im Repository, in der Export-Datei oder in Logs.

## Plattform und Technik (Calls von Claude, nicht von Matthias festgelegt)

- TypeScript, React, Vite; PWA (Manifest + Service Worker, z. B. `vite-plugin-pwa`).
- Lokale Datenbank: IndexedDB (z. B. über `dexie`).
- Tests: Vitest (+ Testing Library) für Logik und UI; Fachlogik als reine Funktionen ohne DOM.
- Hosting: GitHub Pages für den Code (öffentliches Repo `fitness-web`, enthält nie Nutzerdaten); Daten in einem **separaten privaten** Repo (z. B. `fitness-data`). Deployment per GitHub Actions. Wer das anders will, entscheidet der Builder, aber kostenlos muss es bleiben. Hinweis: GitHub Pages für private Repos kostet, deshalb zwei Repos.
- Oberfläche Deutsch, dunkles Design, mobile-first (ab 360 px Breite nutzbar), auch am Desktop sinnvoll.
- Konkrete Bibliotheken, Ordnerstruktur, Routing, State-Management, CSS-Ansatz: Sache des Builders. Er soll sich an der Aufteilung der Android-Version orientieren (domain / data / ui).

## Was aus der Android-Version übernommen wird

Alle fachlichen Regeln und Texte des Android-Designs, insbesondere: neun feste Muskelgruppen und ihre Gruppierung; Zählregel (≥ 3 abgehakte Sätze pro Gruppe und Tag, gepoolt, Standard einstellbar); Wochenziel/Mindestpause je Gruppe (Standard 2 / 1); Wochenkarten mit Zuständen Erledigt/Angefangen/Pause/Offen und deren Priorität; Pause-Regel inkl. Wochengrenze; Ruhetag-Regel (**ein Ruhetag = kein abgehakter Satz an dem Tag für keine Gruppe und kein Schnell-Eintrag**, inkl. der Warnlogik mit dem `remainingPotential > 0`-Guard; im Android-Code steht die korrekte Variante in `RestDay.kt` und `HomeViewModel`/`Counting.anyTrainingDays`); Rekorde (pro Übung und Gewicht, REPS_ONLY, erster Satz nie ein Rekord); Epley für das geschätzte Maximum; Stagnationshinweis ab 4; Schnell-Einträge zählen ohne Sätze und sind nie „laufend“; Übungsarten; Archivieren statt Löschen; Gruppenwechsel wirkt rückwirkend; „Training fortsetzen“ mit Datumshinweis bei altem laufenden Training; Bestätigung beim Entfernen einer Übung mit abgehakten Sätzen, Rückgängig beim Löschen eines Satzes; Sofort-Speichern bei jeder Änderung des laufenden Trainings; kein Training ohne abgehakten Satz wird gespeichert; Woche Mo–So in lokaler Zeit; Startliste der 49 Übungen mit deterministischen IDs.

Die im Android-Ledger unter „Final review“ gefundenen und behobenen Fehler (z. B. Ruhetag-Zählung, veraltetes „heute“ nach Mitternacht, abgehakter Satz geht beim Bearbeiten des Gewichtsfelds verloren, Doppel-Tap erzeugt zwei Einträge, zwei gleichzeitige „laufende“ Trainings) sind als bekannte Fallstricke zu behandeln: die Web-Version muss sie von Anfang an vermeiden und mit Tests absichern.

## Neu und anders in der Web-Version

### Lokale Daten

- Alle Daten in IndexedDB. Beim Start des Browsers/der PWA wird `navigator.storage.persist()` angefragt, damit der Browser die Daten nicht automatisch löscht (besonders iOS-Safari). Die Einstellungen zeigen, ob persistenter Speicher gewährt wurde, und weisen auf Backup per Export hin.
- Datenmodell wie im Android-Design (Exercise, Workout mit Sätzen und `exerciseOrder`, QuickEntry, Settings), **ergänzt um `updatedAt` (ISO-Zeitstempel) an Exercise, Workout und Settings**, das bei jeder lokalen Änderung gesetzt wird. IDs sind UUID-Strings; Startübungen behalten ihre deterministischen IDs (`UUID v3`-artig aus dem Namen; dasselbe Verfahren wie Android: `UUID.nameUUIDFromBytes(name UTF-8)` = MD5-basierte Version-3-UUID ohne Namespace. Die Web-Version muss **dieselben IDs** erzeugen, damit Export-Dateien beider Welten zusammenpassen).
- Das laufende Training (nicht abgeschlossen) bleibt **nur lokal** und wird nie abgeglichen.
- Ein Seeding der Startübungen beim ersten Start geschieht atomar in einer Transaktion.

### Export/Import (Datei)

- Wie im Android-Design (JSON, lesbar, `formatVersion`), jetzt `formatVersion: 2` mit `updatedAt` und Tombstones (siehe unten). Der Import akzeptiert `formatVersion` 1 (Android-Export; `updatedAt` fehlt → als sehr alt behandeln) und 2; alles andere wird mit klarer Meldung abgelehnt, nichts wird geändert. Import-Dialoge wie im Android-Design: Plan-Zahlen, „Zusammenführen“ (Standard) und „Alles ersetzen“ mit zweiter Bestätigung, Duplikat-IDs in der Datei werden entfernt (erstes gewinnt).
- Export als Datei-Download (Download-Link/`<a download>`), Import über Dateiauswahl.

### Abgleich über GitHub („Synchronisieren“)

**Konfiguration** (Einstellungen → „Synchronisation“): Repository (`besitzer/name`), Dateipfad (Standard `fitness-data.json`), Branch (Standard `main`), GitHub-Token. Der Token ist ein *fine-grained personal access token* mit nur „Contents: Read and write“ auf genau das Daten-Repo. Er wird nur lokal im Browser dieses Geräts gespeichert (nicht in der Export-Datei, nicht im Daten-Repo, nicht in Logs) und kann in der App gelöscht werden. Ein Knopf „Verbindung testen“ prüft Repo und Rechte und zeigt verständliche Fehler (Token abgelaufen, Repo nicht gefunden, keine Rechte, offline). Die Einstellungsseite erklärt in wenigen Zeilen, wie man Repo und Token anlegt.

**Datei im Repo:** dieselbe Struktur wie der Export (`formatVersion: 2`): `exercises`, `workouts` (nur abgeschlossene), `settings`, plus `deleted`: Liste von Tombstones `{ kind: "workout" | "exercise", id, deletedAt }`. (Übungen werden fachlich nur archiviert, nie gelöscht; Tombstones für Übungen sind nur für Import-Fälle vorgesehen. Wenn der Builder sie für unnötig hält, darf er sie weglassen, muss es aber begründen.)

**Ablauf bei „Synchronisieren“:**
1. Remote-Datei laden (inkl. Blob-SHA; für größere Dateien den Raw-Media-Type der Contents-API nutzen, die JSON-Variante ist auf 1 MB begrenzt). Existiert die Datei nicht, gilt das Remote als leer und wird beim Schreiben angelegt.
2. Zusammenführen (reine Funktion, ausführlich testen): Vereinigung nach ID; bei gleicher ID gewinnt der Eintrag mit dem neueren `updatedAt` (bei Gleichstand der lokale); Settings als Ganzes nach neuerem `updatedAt`; ein Tombstone gewinnt gegen einen Eintrag mit `updatedAt` ≤ `deletedAt`, ein später erneut geänderter Eintrag lebt weiter und entfernt den Tombstone; das laufende Training bleibt unberührt und wird nicht hochgeladen. Das Ergebnis wird lokal in einer Transaktion gespeichert.
3. Ergebnis zurückschreiben (Contents-API `PUT` mit der geladenen SHA und Commit-Nachricht wie „Sync <Gerät> <Zeit>“). Antwortet GitHub mit einem Konflikt (SHA veraltet, 409/422), wird erneut geladen, gemerged und geschrieben, höchstens 3 Versuche, danach verständliche Fehlermeldung ohne Datenverlust.
4. Statusanzeige: letzter erfolgreicher Abgleich (Datum/Uhrzeit), „n neue Trainings geladen, m hochgeladen“, Fehlermeldungen auf Deutsch.

Wichtig: Während ein Abgleich läuft, darf kein Schreibvorgang des Nutzers verloren gehen (der Abgleich arbeitet auf einem Snapshot und schreibt lokal nur das Merge-Ergebnis, ohne zwischenzeitliche lokale Änderungen zu überschreiben; Builder wählt den Mechanismus, z. B. Sperre oder erneutes Mergen).

**Löschen:** Lokales Löschen eines abgeschlossenen Trainings erzeugt einen Tombstone (`deletedAt = jetzt`); Tombstones werden beim Abgleich propagiert. Aufräumen alter Tombstones (z. B. > 1 Jahr) ist optional.

**Abgleich beim Öffnen (optional, Call von Claude):** Beim Start der App und nach „Training beenden“ kann ein Abgleich im Hintergrund angeboten werden („Jetzt abgleichen?“), standardmäßig aus. Der MVP braucht nur den Knopf.

### Verhalten rund ums Netz

- Ohne Netz funktioniert alles außer „Synchronisieren“ (dort verständliche Meldung).
- Der Service Worker cached die App-Dateien; Updates der App werden beim nächsten Laden übernommen, mit sichtbarem Hinweis „Neue Version verfügbar – neu laden“, ohne laufende Eingaben zu verlieren.

### Datenschutz

- Die Trainingsdaten liegen bei GitHub (privates Repo) – das widerspricht der früheren Vorgabe „keine Cloud“ der Android-Version, ist aber Matthias' ausdrückliche Entscheidung für den Mehrgeräte-Abgleich.
- Der Code-Repo ist öffentlich und darf nie Nutzerdaten, Token oder persönliche Pfade enthalten.
- Keine Analytics, keine externen Skripte/Fonts/CDNs zur Laufzeit (alles gebündelt), damit die App offline und ohne Dritte läuft; keine Netzaufrufe außer an `api.github.com` beim Abgleich.

## Tests und Qualität

- Alle Testfälle der Kotlin-Fachlogik sind als Vorlage nach TypeScript zu portieren (Counting, WeekStatus, RestDay, Records, Export/Import/Merge, Seeding-IDs, Bounds der Einstellungen), plus neue Tests für: Sync-Merge (updatedAt, Tombstones, laufendes Training nie hochgeladen, Gleichstand, Konfliktwiederholung), die Sync-Schicht gegen eine Fake-GitHub-Schnittstelle (nie gegen das echte GitHub in Tests), „Token wird nie exportiert oder geloggt“, UI-Flows (Training live, Schnell-Eintrag, Liste/Bearbeiten, Verlauf, Einstellungen, Import/Export), `startedAt`/Datum bei Mitternacht, Doppel-Tap-Schutz, Gleichzeitigkeit zweier Tabs (zwei Browser-Tabs derselben App dürfen kein zweites „laufendes“ Training erzeugen oder Daten gegenseitig überschreiben; Mechanismus nach Wahl des Builders, z. B. IndexedDB-Transaktionen / `BroadcastChannel`).
- Echte Geräte-/Browsertests (Safari iOS, Chrome Android, Eingabetastatur, Tastatur verdeckt Feld nicht, Safe-Area, „Zum Startbildschirm“) kann der Builder nicht selbst ausführen; sie sind als manuelle Checkliste für Matthias zu liefern.

## Präzisierungen nach dem Builder-Check (Calls von Claude, von Matthias noch nicht bestätigt)

1. **Startübungen und Standard-Einstellungen im Abgleich.** Beim ersten Start geseedete Startübungen und die Standard-Einstellungen bekommen `updatedAt = 1970-01-01T00:00:00Z` („unberührt“). Jede echte Änderung setzt `updatedAt = jetzt`. Dadurch überschreiben die Defaults eines frisch eingerichteten Geräts nie bereits umbenannte, archivierte oder umgruppierte Übungen oder geänderte Einstellungen aus dem Remote; bei gleichem `updatedAt` gewinnt der lokale Eintrag, bei identischem Inhalt ist es egal. Die Startübungen bleiben Teil des Abgleichs (gleiche IDs auf allen Geräten).
2. **„Alles ersetzen“ beim Import und der Abgleich.** „Alles ersetzen“ ist autoritativ für die **lokalen** Daten: Die importierten Einträge bekommen `updatedAt = jetzt`; lokale Trainings und Übungen, die in der Importdatei fehlen, werden entfernt und erzeugen Tombstones, damit der nächste Abgleich sie auch aus dem Remote entfernt. Einträge, die nur im Remote liegen und dem Gerät noch nie bekannt waren, kommen beim nächsten Abgleich zurück; der zweite Bestätigungsdialog sagt das ausdrücklich („Beim nächsten Abgleich können Daten aus GitHub wieder hinzukommen; Löschungen werden mit GitHub abgeglichen“). Jeder Abgleich ist ein Git-Commit, ein versehentliches Ersetzen ist über die Historie des Daten-Repos wiederherstellbar. „Zusammenführen“ (Standard) ändert nichts an `updatedAt` vorhandener Einträge; Importeinträge der `formatVersion` 1 (ohne `updatedAt`) gelten als sehr alt und verlieren jeden Konflikt gegen vorhandene Daten, bei „Alles ersetzen“ bekommen sie `updatedAt = jetzt`.
3. **Bekannte Fallstricke F1–F11 der Android-Version** (aus der Schlussprüfung; die Kotlin-Tests unter `app/src/test/` sind die maßgebliche Liste, dies ist die Übersicht): F1 Ruhetag zählt jeden Tag mit mindestens einem abgehakten Satz oder Schnell-Eintrag als Trainingstag (nicht erst ab 3 Sätzen einer Gruppe); F2 „heute“ muss sich bei Tageswechsel neu berechnen (App über Mitternacht offen / aus dem Hintergrund zurück); F3 das Bearbeiten eines abgehakten Satzes (Gewichtsfeld kurz leeren) darf den Haken und den Satz nicht verlieren, Gewichtsfeld erlaubt nur Ziffern plus ein Trennzeichen, höchstens 2 Nachkommastellen; F4 Übung mit abgehakten Sätzen entfernen nur nach Rückfrage, Satz löschen mit „Rückgängig“, Touch-Ziele ≥ 48 px mit Abstand; F5 Statusleiste/Safe-Area und Bildschirmtastatur dürfen Titel und das bearbeitete Feld nicht verdecken (iOS-Safari: `env(safe-area-inset-*)`, Viewport-Verhalten der Tastatur prüfen); F6 altes laufendes Training zeigt sein Startdatum auf dem Startseiten-Knopf und als Banner im Training; F7 neue Übung im Training bekommt sofort einen ersten, vorbelegten Satz; ✓ auf einem unvollständigen Satz zeigt den Hinweis „Gewicht und Wdh. eingeben“ (REPS_ONLY „Wdh. eingeben“); F8 Doppel-Tap darf nie zwei Einträge, zwei laufende Trainings oder eine doppelte Navigation erzeugen; F9 keine Cloud-Sicherung außer dem ausdrücklich gewählten GitHub-Abgleich; F10 Seeding atomar; F11 Tests dürfen nicht von Wartezeiten abhängen (flaky).
4. **Offene Android-Punkte (Ruling 12) für die Web-Version:** Launcher-Icon ist Teil der PWA (Icons gehören ins Manifest) und damit **im Umfang**. Verlauf archivierter Übungen erreichbar machen, Plank in Sekunden und Rückfrage beim Verwerfen nicht abgehakter Sätze sind **nicht** im Umfang des MVP.

## Was bewusst dem Builder überlassen ist

Bibliotheken und Struktur, Routing, Diagramm-Umsetzung (eigenes SVG/Canvas genügt, keine große Diagramm-Bibliothek nötig), Aussehen im Detail (dunkel, ähnlich der Android-Version), Format der Commit-Nachrichten, Umgang mit sehr großen Dateien, genaue Merge-Implementierung, Icons/Manifest, Deployment-Skript, Reihenfolge der Umsetzung (Vorschlag: zuerst reine Fachlogik + Tests, dann Speicherung, dann Bildschirme, dann Sync, dann PWA/Deployment).

## Offene Wünsche für später (nicht MVP)

Automatischer Abgleich, Tab-Navigation, Ernährung/Protein, Körperfortschritt, Trainingsvorlagen, Verschlüsselung der Datendatei, Android-Version doch noch auf einem Gerät testen.
