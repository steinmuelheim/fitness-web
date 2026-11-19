# Fitness

Fitness ist ein Workout-Tracker für den Browser. Du trägst deine Trainings und Sätze ein, siehst deine Woche auf einen Blick und verfolgst deine Fortschritte pro Übung. Die App ist eine PWA. Das heißt: Du kannst sie wie eine normale App auf dem Handy oder Mac installieren, und sie läuft auch ohne Internet. Deine Daten liegen auf deinem Gerät. Wenn du willst, gleichst du sie über ein privates GitHub-Repository zwischen mehreren Geräten ab.

## Funktionen

- Startseite mit Wochenübersicht (Wochenziele und Ruhetage)
- Training live: Sätze eintragen, abhaken, beenden
- Schnell-Eintrag: ein Training nachträglich als erledigt eintragen
- Trainingsliste mit Details und Bearbeiten
- Übungsverlauf mit Diagramm und Rekorden
- Einstellungen (Wochenziele, Übungen, Synchronisation)
- Export und Import als Datei (Backup)
- Abgleich über ein privates GitHub-Repository
- Installierbar und offline nutzbar

## Einrichtung

Du brauchst einen GitHub-Account und ein Terminal (auf dem Mac: Programm „Terminal"). Alle Schritte mit „von dir auszuführen" führst du selbst aus. Es gibt zwei Repositories:

- `fitness-web`: der Programmcode. Öffentlich. Dort liegen nie Trainingsdaten.
- `fitness-data`: deine Trainingsdaten. Privat.

### A. Code-Repository `fitness-web` auf GitHub anlegen

1. Öffne <https://github.com/new>.
2. Repository name: `fitness-web`.
3. Wähle „Public" (öffentlich).
4. Setze keine Haken bei „Add a README", „.gitignore" oder „license". Das Repository soll leer bleiben.
5. Klicke auf „Create repository".
6. GitHub zeigt dir die Adresse des Repositorys, zum Beispiel `https://github.com/<name>/fitness-web.git`. `<name>` ist dein GitHub-Benutzername.

Jetzt lädst du den Code hoch. Ein „Remote" ist eine Verknüpfung von deinem lokalen Ordner mit einem Repository bei GitHub. Der Code liegt derzeit auf dem Branch `web-mvp`. GitHub veröffentlicht aber nur Änderungen auf `main`. Darum führst du zuerst `web-mvp` in `main` zusammen.

#### Vor dem ersten Push: Commit-E-Mail-Adresse prüfen

Jeder Commit enthält Name und E-Mail-Adresse des Autors. Nach dem Push sind sie im öffentlichen Repository für alle sichtbar. Die bisherigen Commits tragen die E-Mail-Adresse, die bei dir in git eingestellt ist (derzeit deine Firmen-Adresse). Das ist deine Entscheidung. Wenn du sie nicht veröffentlichen willst, stelle vor dem ersten Push auf die anonyme GitHub-Adresse um. Du findest sie auf GitHub unter Settings → Emails (Form `<nummer>+<name>@users.noreply.github.com`; dort kannst du auch „Keep my email addresses private" einschalten).

Von dir auszuführen, optional, im Ordner `fitness-web`:

```
git log --format='%an <%ae>' | sort -u
git config user.email "<nummer>+<name>@users.noreply.github.com"
```

1. Die erste Zeile zeigt, welche Adressen in den Commits stehen.
2. Die zweite Zeile stellt die Adresse für alle künftigen Commits in diesem Ordner um.

Die schon vorhandenen Commits schreibst du so um (ebenfalls von dir auszuführen, optional, und nur solange du noch nichts gepusht hast). Führe zuerst die Schritte unten bis einschließlich `git merge web-mvp` aus, dann auf `main`:

```
git rebase --root --exec "git commit --amend --no-edit --reset-author"
git log --format='%an <%ae>' | sort -u
```

Danach steht in allen Commits die neue Adresse (die Commit-Zeiten werden dabei auf „jetzt" gesetzt). Alternative mit dem Zusatzwerkzeug `git filter-repo`: `git filter-repo --force --email-callback 'return b"<nummer>+<name>@users.noreply.github.com"'` (entfernt dabei die Verknüpfung `origin`, falls vorhanden). Danach weiter mit `git remote add …` und `git push …`.

Von dir auszuführen, im Ordner `fitness-web`:

```
git switch main
git merge web-mvp
git remote add origin https://github.com/<name>/fitness-web.git
git push -u origin main
```

Erklärung:

1. `git switch main` wechselt auf den Branch `main`.
2. `git merge web-mvp` übernimmt alle Änderungen aus `web-mvp`.
3. `git remote add origin …` verknüpft den Ordner mit GitHub. Ersetze `<name>` durch deinen Benutzernamen.
4. `git push -u origin main` lädt den Code hoch.

GitHub fragt eventuell nach deinen Zugangsdaten. Folge dann den Hinweisen im Terminal.

### B. GitHub Pages aktivieren (App veröffentlichen)

1. Öffne dein Repository `fitness-web` auf GitHub.
2. Klicke auf „Settings".
3. Klicke links auf „Pages".
4. Wähle bei „Source" den Eintrag „GitHub Actions".
5. Öffne den Reiter „Actions". Dort läuft der Workflow „Deploy to GitHub Pages". Er läuft bei jedem Push auf `main`.
   Wenn er noch nicht gelaufen ist (zum Beispiel weil du Pages erst nach dem Push aktiviert hast): Klicke links auf „Deploy to GitHub Pages", dann rechts auf „Run workflow" und bestätige.
6. Warte, bis ein grüner Haken erscheint. Das dauert ein bis zwei Minuten. Ein rotes Kreuz heißt: Etwas ist schiefgegangen. Klicke auf den Lauf, um den Fehler zu lesen.
7. Deine App liegt dann unter `https://<name>.github.io/fitness-web/`. Die genaue Adresse steht auch im Lauf unter „deploy".

Prüfe: Öffne die Adresse im Browser. Du solltest die Startseite „Diese Woche" sehen.

### C. Privates Daten-Repository `fitness-data` anlegen

1. Öffne <https://github.com/new>.
2. Repository name: `fitness-data`.
3. Wähle „Private" (privat). Das ist wichtig, damit niemand deine Daten sieht.
4. Setze den Haken bei „Add a README file". Ohne README existiert noch kein Branch, und der Abgleich schlägt fehl.
5. Klicke auf „Create repository".

### D. Zugangsschlüssel (Token) erzeugen

Ein Token ist ein langes Passwort, das nur für einen bestimmten Zweck gilt. Die App darf damit nur in `fitness-data` lesen und schreiben.

1. Klicke auf GitHub oben rechts auf dein Profilbild, dann auf „Settings".
2. Scrolle links ganz nach unten und klicke auf „Developer settings".
3. Klicke auf „Personal access tokens", dann auf „Fine-grained tokens".
4. Klicke auf „Generate new token".
5. Token name: zum Beispiel `fitness-app`.
6. Expiration (Ablaufdatum): Wähle einen Zeitraum, zum Beispiel 90 Tage oder ein Jahr.
7. Repository access: Wähle „Only select repositories" und dann `fitness-data`.
8. Permissions: Klicke auf „Repository permissions". Suche „Contents" und stelle „Read and write" ein. Andere Rechte brauchst du nicht.
9. Klicke auf „Generate token".
10. Kopiere den Token sofort (er beginnt meist mit `github_pat_`). GitHub zeigt ihn nur dieses eine Mal. Bewahre ihn zum Beispiel in deinem Passwortmanager auf.

Wenn der Token abläuft: Der Abgleich zeigt „Token ungültig oder abgelaufen". Erzeuge dann einen neuen Token (Schritte 4 bis 10). Trage ihn auf jedem Gerät in der App ein (siehe F). Der alte Token wird dadurch ersetzt.

Token widerrufen (zum Beispiel bei Verlust des Handys): GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens. Klicke beim Token auf „Delete" bzw. „Revoke". Ab dann funktioniert er nirgends mehr.

### E. App öffnen und installieren

Öffne die App-Adresse (`https://<name>.github.io/fitness-web/`) auf dem Gerät.

- Android, Chrome: Menü (drei Punkte) → „App installieren". Dann erscheint ein Symbol auf dem Startbildschirm.
- iPhone, Safari: Teilen-Symbol (Quadrat mit Pfeil) → „Zum Home-Bildschirm" → „Hinzufügen". Starte die App danach über das Symbol.
- Mac, Chrome: Klicke in der Adressleiste auf das Installieren-Symbol oder wähle Menü → „Installieren".
- Mac, Safari: Menü „Ablage" → „Zum Dock hinzufügen".

Beim ersten Start braucht das Gerät Internet. Danach läuft die App auch offline. Die App meldet dann einmalig: „Die App funktioniert jetzt auch offline."

### F. Abgleich einrichten

1. Öffne in der App oben rechts das Zahnrad (Einstellungen).
2. Scrolle zum Abschnitt „Synchronisation". Dort gibt es auch eine kurze Anleitung („So richtest du den Abgleich ein").
3. Fülle die Felder aus:
   - Repository: `<name>/fitness-data` (also dein Benutzername, Schrägstrich, `fitness-data`)
   - Pfad: `fitness-data.json` (Vorgabe, so lassen)
   - Branch: `main` (Vorgabe, so lassen)
   - Gerätename: zum Beispiel `Pixel` oder `iPhone` (Vorgabe: `Browser`)
   - Token: den kopierten Token einfügen
4. Tippe auf „Speichern". Unter dem Token-Feld erscheint „Token gespeichert ✓".
5. Tippe auf „Verbindung testen". Bei Erfolg erscheint eine Bestätigung. Bei einem Fehler erscheint eine rote Meldung mit der Ursache.
6. Tippe auf „Synchronisieren". Darunter steht danach „Letzter Abgleich: …".

Auf dem zweiten Gerät machst du dasselbe: App installieren, gleiche Felder, derselbe Token (oder ein eigener Token für dieses Gerät), dann „Synchronisieren".

Wichtig beim Einrichten:

- iPhone: Richte den Abgleich nur in der App vom Home-Bildschirm ein, nicht im Safari-Tab. Die installierte App hat ihren eigenen Speicher, getrennt von Safari. Was du in Safari einträgst, sieht die App nicht (und umgekehrt).
- Neues Gerät: Drücke dort einmal „Synchronisieren", BEVOR du eine Einstellung (Wochenziele, Ruhetage, Mindestsätze) änderst. Die Einstellungen werden als Ganzes abgeglichen: Änderst du auf dem neuen Gerät vorher etwas, überschreibt dieser Stand die Einstellungen deiner anderen Geräte.
- Für die Tests mit Konflikten und Löschen (Checkliste) nimm ein eigenes Wegwerf-Repository (zum Beispiel `fitness-data-test`), nicht dein echtes `fitness-data`.

Wann abgleichen? Drücke „Synchronisieren" vor dem Training (holt Änderungen von deinen anderen Geräten) und nach dem Training (lädt dein neues Training hoch). Der Abgleich läuft nie von selbst im Hintergrund.

### G. Backup: Export und Import

Der Abgleich ist kein Ersatz für ein Backup. Exportiere deine Daten regelmäßig.

1. Einstellungen → „Daten sichern" → „Daten exportieren". Du erhältst eine `.json`-Datei. Auf manchen Geräten (vor allem iPhone) gibt es zusätzlich „Teilen". Damit legst du die Datei zum Beispiel in der Dateien-App oder in iCloud ab.
2. Wiederherstellen: „Daten importieren" und die `.json`-Datei auswählen. Die App zeigt dann, was passieren würde. Du wählst:
   - „Zusammenführen": Die Datei wird zu deinen Daten hinzugefügt. Bei einem Konflikt bleibt der vorhandene Eintrag. Das ist die sichere Wahl.
   - „Alles ersetzen": Deine aktuellen Daten werden durch die Datei ersetzt. Die App fragt noch einmal nach. Ein laufendes Training bleibt erhalten.

Zusätzlich speichert GitHub bei jedem Abgleich eine neue Version der Datei im Repository `fitness-data`. Unter „History" siehst du alle früheren Stände. So kannst du auch dort einen alten Stand zurückholen.

### H. Wichtige Hinweise

- Deine Daten liegen an zwei Orten: lokal im Browser deines Geräts und, wenn du den Abgleich nutzt, im privaten Repository `fitness-data`.
- Löschst du die Browserdaten (Website-Daten, „Verlauf und Websitedaten löschen"), sind die lokalen Daten weg. Mit Abgleich oder Export kannst du sie zurückholen.
- iPhone: Safari kann Daten von Webseiten nach einigen Wochen ohne Nutzung löschen. Das passiert nicht, wenn du die App zum Home-Bildschirm hinzugefügt hast. Exportiere trotzdem regelmäßig.
- Ein laufendes Training wird nie abgeglichen. Erst nach „Training beenden" wird es beim nächsten Abgleich hochgeladen.
- Das Token liegt nur auf dem jeweiligen Gerät. Es steht weder im Export noch im Daten-Repository.
- Verlierst du ein Gerät, widerrufe das Token in GitHub (siehe D).
- Wichtig: Das Code-Repository `fitness-web` ist öffentlich. Lege dort nie Trainingsdaten ab. Die Sync-Datei gehört nur in `fitness-data` (privat).
- iPhone: Den Abgleich nur in der App vom Home-Bildschirm einrichten (eigener Speicher, getrennt von Safari). Auf einem neuen Gerät zuerst einmal „Synchronisieren", erst danach Einstellungen ändern (siehe F).
- App-Update mit mehreren offenen Fenstern: Installierst du ein Update in einem Fenster („Jetzt neu laden"), laden andere offene Fenster und Tabs der App von selbst neu. Tippe dort vorher fertig, bevor du „Jetzt neu laden" tippst.
- Dasselbe Training in zwei Tabs, oder ein Training in der Bearbeitung offen, während ein Abgleich eine neuere Fassung von einem anderen Gerät bringt: Der Tab, der später speichern will, wird geschlossen („… in einem anderen Tab oder durch den Abgleich geändert. Bitte neu öffnen."). Nichts wird überschrieben; nur die Eingabe, die diese Meldung ausgelöst hat, fehlt. Öffne das Training neu.

### I. Für Entwickler

Voraussetzung: Node.js 22.22 oder neuer (empfohlen: 24). Die Tests brauchen jsdom, und jsdom läuft erst ab Node 22.22. Der Workflow `deploy.yml` nutzt Node 24. Zeigt GitHub bei den Actions eine Warnung zur Node-Version, die Versionen in `deploy.yml` anheben.

```
npm ci            # Abhängigkeiten exakt nach Lock-Datei installieren
npm run dev       # Entwicklungsserver starten
npm run test      # Tests ausführen (Vitest)
npm run typecheck # TypeScript prüfen
npm run build     # Produktions-Build nach dist/ (VITE_BASE setzt den Basispfad, Standard /fitness-web/)
npm run check:dist # Build auf unerwartete externe URLs prüfen
npm run icons     # Icons neu erzeugen
```

Ordnerstruktur:

- `src/domain`: reine Logik (Modell, Datum, Wochenstatus, Rekorde, Startübungen)
- `src/data`: Datenbank (IndexedDB über Dexie), Repository, Export-Datei
- `src/sync`: Abgleich mit GitHub (Zugriff, Zusammenführen, Ablauf)
- `src/app`: App-Gerüst, Routing (Hash-Adressen), Navigation, Live-Daten
- `src/pwa`: Service Worker, Update-Hinweis, Speicherstatus
- `src/ui`: Bildschirme (home, workout, quick, history, exerciseHistory, settings)
- `docs`: Entwurf, Plan, manuelle Geräte-Checkliste
- `.github/workflows/deploy.yml`: baut und veröffentlicht die App bei Push auf `main`

Für ein Repository `<user>.github.io` (App unter `/`) setze im Workflow `VITE_BASE: /`.

### J. Bekannte Grenzen

- Es gibt keinen automatischen Abgleich im Hintergrund. Du drückst „Synchronisieren" selbst.
- Laufende Trainings werden nicht abgeglichen. Zwei Tabs oder Abgleich während Bearbeiten: Der später schreibende Tab wird geschlossen, nichts wird überschrieben. Was er gerade speichern wollte, geht dabei verloren; öffne das Training neu und trage es noch einmal ein.
- Bearbeitest du dasselbe beendete Training auf zwei Geräten, ohne dazwischen abzugleichen, gewinnt beim Abgleich die zuletzt gespeicherte Fassung (ganzes Training).
- Löscht ein anderes Gerät eine Übung, die ein Training noch verwendet, bleibt die Übung erhalten (der Löschvermerk wird ignoriert). Fehlt eine Übung trotzdem, zeigt das Training „Unbekannte Übung" mit allen Sätzen.
- Löschvermerke (Hinweise „dieses Training wurde gelöscht") wachsen unbegrenzt, bleiben aber sehr klein.
- Löschvermerke werden lokal nur nach ihrer ID gespeichert (nicht nach Art und ID). Haben eine Übung und ein Training dieselbe ID, überschreiben sich ihre Vermerke. Das kommt nur bei von Hand bearbeiteten Dateien vor.
- Es gibt eine separate Android-Version. Sie ist nicht installiert und hat mit dieser Web-App keine gemeinsamen Daten.
- Die Checkliste für echte Geräte steht in `docs/manual-device-checklist.md`. Nicht alles ließ sich ohne echtes Handy und echtes GitHub prüfen.
