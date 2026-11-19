# Geräte-Checkliste (manuell)

Diese Punkte konnten ohne echtes Handy oder echtes GitHub nicht automatisch geprüft werden. Gehe sie auf deinen Geräten durch. Hake ab, was passt. Notiere Abweichungen in der Tabelle „Ergebnis" am Ende.

Hinweise:

- „aus Review" in Klammern heißt: Der Punkt stammt aus einer offenen Frage der Code-Prüfung.
- Mache vor jedem Test einen Export (Einstellungen → „Daten sichern" → „Daten exportieren").
- Teste den Abgleich mit einem eigenen Wegwerf-Repository (privat, mit README, zum Beispiel `fitness-data-test`) und einem eigenen Test-Token, vor allem die Konflikt- und Löschtests. Nimm dafür nicht dein echtes `fitness-data`.
- Zeigt GitHub bei den Actions eine Warnung zur Node-Version, die Versionen in `.github/workflows/deploy.yml` anheben.
- Bekannte Grenze: Löschvermerke werden lokal nur nach ihrer ID gespeichert (nicht nach Art und ID). Das betrifft nur von Hand bearbeitete Dateien, in denen eine Übung und ein Training dieselbe ID haben.

## Wenn etwas schiefgeht

1. Export vor jedem Test machen. Die Datei ist dein Sicherheitsnetz.
2. Daten zurückholen aus dem Export: Einstellungen → „Daten importieren" → Datei wählen → „Zusammenführen" (ergänzt fehlende Daten) oder „Alles ersetzen" (stellt exakt den Stand der Datei her).
3. Daten zurückholen aus GitHub: Im Repository `fitness-data` die Datei `fitness-data.json` öffnen → „History". Jeder Abgleich ist dort ein Stand. Öffne einen alten Stand, lade ihn herunter (Raw → Datei speichern) und importiere ihn wie in Punkt 2. Alternativ auf dem Gerät „Synchronisieren" drücken, wenn die Daten dort noch stimmen.
4. Meldung nicht lesbar oder App hängt: App komplett schließen und neu öffnen. Bleibt es so, notiere die genaue Meldung in der Tabelle.

---

## 1. Installation

- [ ] **Android Chrome**
  Schritte: App-Adresse öffnen → Menü (drei Punkte) → „App installieren" → bestätigen → App über das Symbol starten.
  Erwartet: Eigenes Symbol auf dem Startbildschirm. Die App öffnet ohne Browser-Adressleiste. Das Symbol ist nicht abgeschnitten (maskierbares Icon).
- [ ] **iPhone Safari**
  Schritte: App-Adresse in Safari öffnen → Teilen → „Zum Home-Bildschirm" → „Hinzufügen" → App über das Symbol starten.
  Erwartet: Symbol (Apple-Touch-Icon) sichtbar. Start im Vollbild ohne Safari-Leiste. (aus Review: Installation auf iOS nie auf Gerät geprüft)
- [ ] **Mac**
  Schritte: Chrome: Installieren-Symbol in der Adressleiste. Safari: Ablage → „Zum Dock hinzufügen".
  Erwartet: Eigenes Fenster bzw. Dock-Symbol, App startet.
- [ ] **GitHub-Pages-Basispfad**
  Schritte: Öffne `https://<name>.github.io/fitness-web/` (ohne `#`) und danach `https://<name>.github.io/fitness-web/#/trainings` (mit `#`). Lade die Seite jeweils neu (Seite aktualisieren).
  Erwartet: Beide Links zeigen die App, keine 404-Seite. Nach dem Neuladen bleibst du auf derselben Seite. Symbole und Manifest laden (kein Fehler im Installationsdialog). (aus Review: Basispfad nur im Build geprüft)

## 2. Offline-Start und erste Daten

- [ ] **Offline-Hinweis**
  Schritte: App nach der Installation einmal mit Internet öffnen.
  Erwartet: Einmalig erscheint „Die App funktioniert jetzt auch offline." mit „OK". Nach „OK" und Neustart kommt der Hinweis nicht wieder.
- [ ] **Offline-Start**
  Schritte: Flugmodus einschalten. App komplett schließen und neu starten.
  Erwartet: Die App startet, zeigt „Diese Woche" und die Startübungen. Ein Training lässt sich starten, Sätze eintragen und beenden.
- [ ] **Erste Daten**
  Schritte: Offline ein Training mit mindestens zwei Sätzen anlegen und beenden. Flugmodus aus. App neu starten.
  Erwartet: Das Training steht unter „Trainings" und auf der Startseite.

## 3. Training live mit Bildschirmtastatur

- [ ] **Feld bleibt sichtbar**
  Schritte: „Training starten" → in ein Gewichtsfeld tippen, das weit unten in der Liste liegt. Wiederhole mit einem Wiederholungsfeld und mit dem Feld für eine neue Übung.
  Erwartet: Die Tastatur verdeckt das aktive Feld nicht. Die Seite scrollt so, dass es sichtbar bleibt. Die Meldung „Rückgängig" (Snackbar) liegt nicht hinter der Tastatur. (aus Review: iOS-Tastatur und Viewport nicht auf Gerät geprüft)
- [ ] **Dezimaltastatur (Gewicht)**
  Schritte: In ein Gewichtsfeld tippen. `82,5` mit Komma eingeben.
  Erwartet: Auf iPhone und Android erscheint eine Tastatur mit Dezimalzeichen. Das Komma wird angenommen und als `82,5` gespeichert.
- [ ] **Zahlentastatur (Wiederholungen)**
  Schritte: In ein Wiederholungsfeld tippen.
  Erwartet: Zahlentastatur ohne Buchstaben.
- [ ] **Knöpfe bequem**
  Schritte: Alle Knöpfe (Haken, plus, minus, Satz hinzufügen, Training beenden) mit dem Daumen bedienen.
  Erwartet: Jeder Knopf ist mindestens 48 px hoch bzw. breit, trifft sich sicher und löst nicht den Nachbarn aus.
- [ ] **Doppeltippen**
  Schritte: Den Haken eines Satzes schnell zweimal antippen.
  Erwartet: Der Satz wird nur einmal verändert, nichts doppelt angelegt. (aus Review: Doppel-Tap)

## 4. Haken-Verhalten (abgehakter Satz bearbeiten)

- [ ] **Gewicht leeren und neu tippen**
  Schritte: Satz abhaken. Gewicht antippen, mit der Rücktaste ganz leeren, `90` tippen. Danach auf ein anderes Feld tippen.
  Erwartet: Der neue Wert `90` bleibt. Das Feld springt nicht auf den alten Wert zurück. Beim Leeren verschwindet der Haken nicht. (aus Review: Ruling zu abgehakten Sätzen)
- [ ] **Beenden direkt nach dem Tippen**
  Schritte: Satz abhaken, Gewicht ändern (z. B. `95`) und sofort, ohne ein anderes Feld anzutippen, „Training beenden" tippen. Wiederhole das Ganze mit der Zurück-Geste bzw. dem Zurück-Knopf.
  Erwartet: Der geänderte Wert `95` steht im gespeicherten Training. Er geht nicht verloren. (aus Review: iOS Safari nimmt bei Knopf-Tipp den Fokus nicht aus dem Feld)
- [ ] **App in den Hintergrund**
  Schritte: Wert in einem abgehakten Satz tippen und sofort die App wechseln oder den Bildschirm sperren. Danach zurückkehren.
  Erwartet: Wert ist erhalten.

## 5. Rückgängig

- [ ] **Satz löschen und Rückgängig**
  Schritte: Einen Satz löschen. Sofort in der Meldung auf „Rückgängig" tippen.
  Erwartet: Der Satz kommt mit seinen Werten zurück, an seiner alten Position. Die Meldung ist auch bei offener Tastatur erreichbar.

## 6. Statusleiste und Safe-Area

- [ ] **Notch und Home-Indikator**
  Schritte: Alle Bildschirme durchgehen: Diese Woche, Training, Schnell-Eintrag (Training als erledigt eintragen), Trainings, Detail, Übungsverlauf, Einstellungen.
  Erwartet: Nichts liegt unter der Notch oder der Statusleiste. Unten liegt nichts unter dem Home-Indikator. Knöpfe am unteren Rand sind erreichbar. (aus Review: Safe-Area nur per CSS-Test geprüft)
- [ ] **Statusleisten-Farbe**
  Schritte: Installierte App öffnen.
  Erwartet: Statusleiste passt zur App-Farbe und der Text ist lesbar.
- [ ] **Hochformat und Drehen**
  Schritte: Handy drehen (Querformat) und zurück, auf mehreren Bildschirmen.
  Erwartet: Inhalt bleibt bedienbar, nichts wird abgeschnitten, kein seitliches Scrollen im Hochformat bei 360 px Breite. (aus Review: 360-px-Breite nur per CSS-Test geprüft)

## 7. Zeit und Datum

- [ ] **App über Mitternacht offen lassen**
  Schritte: Am Abend die App auf „Diese Woche" offen lassen. Nach Mitternacht (oder nach dem Wechsel zum Wochenende/Wochenstart) wieder öffnen, ohne neu zu laden.
  Erwartet: Das heutige Datum und die Wochenkarten rechnen neu. Der heutige Tag ist markiert. (aus Review: Tageswechsel)
- [ ] **Zeitzone**
  Schritte: Zeitzone des Geräts ändern (z. B. auf eine Stadt mit anderem Datum) und die App öffnen.
  Erwartet: Das Tagesdatum folgt der lokalen Zeit des Geräts. Bereits gespeicherte Trainings bleiben am richtigen Tag.

## 8. Rekorde und Verlauf

- [ ] **Rekorde**
  Schritte: Mehrere Trainings mit steigenden Gewichten eintragen. Eine Übung öffnen.
  Erwartet: Rekorde erscheinen und stimmen mit den Trainings überein.
- [ ] **Verlauf-Diagramm**
  Schritte: „Verlauf" einer Übung auf einem Handy mit 360 px Breite öffnen. Die Anzeige wechseln (z. B. Höchstes Gewicht, Geschätztes Maximum).
  Erwartet: Achsen-Beschriftungen und Zahlen sind lesbar und überlappen nicht. Das Diagramm ragt nicht über den Rand. (aus Review: Diagramm nur in jsdom geprüft)

## 9. Schnell-Eintrag und Datumseingabe

- [ ] **Datumsfeld**
  Schritte: „Training als erledigt eintragen" öffnen. Das Feld „Datum" mit Safari (iPhone) und Chrome (Android) bedienen. Ein Datum in der Vergangenheit wählen. Speichern.
  Erwartet: Das System-Datumsfeld öffnet sich und das gewählte Datum wird übernommen. Das Training erscheint am richtigen Tag in „Trainings". (aus Review: Datumsfeld je Browser)

## 10. Export und Import

- [ ] **Export Android Chrome**
  Schritte: Einstellungen → „Daten exportieren".
  Erwartet: Die Datei `…json` landet im Download-Ordner. Unter dem Knopf steht „Exportiert: … Übungen, … Trainings".
- [ ] **Export iPhone (installierte App)**
  Schritte: Einstellungen → „Daten exportieren". Tut sich nichts, „Teilen" tippen und die Datei in „In Dateien sichern" ablegen.
  Erwartet: Eine `.json`-Datei lässt sich speichern. Entweder der Download oder „Teilen" funktioniert. (aus Review: Download in installierter iOS-App ungeprüft, daher „Teilen" als Ausweg)
- [ ] **Import**
  Schritte: „Daten importieren" → die gespeicherte `.json`-Datei aus der Dateien-App wählen (auch Datei vom Mac, per AirDrop oder iCloud).
  Erwartet: Dialog „Daten importieren" zeigt neue Übungen, neue Trainings, Konflikte. „Zusammenführen" ergänzt, „Alles ersetzen" fragt nochmals nach. Ergebnis wird angezeigt. (aus Review: `.json`-Auswahl auf Geräten ungeprüft)
- [ ] **Round-Trip**
  Schritte: Export machen. Ein Training löschen. Datei per „Zusammenführen" importieren.
  Erwartet: Das gelöschte Training ist wieder da. Anzahl der Trainings stimmt mit dem Export überein.
- [ ] **Laufendes Training im Export**
  Schritte: Training starten (nicht beenden). Export machen.
  Erwartet: Hinweis „(laufendes Training nicht enthalten)". Das laufende Training bleibt nach „Alles ersetzen" erhalten.

## 11. Abgleich über GitHub

Vorbereitung: Wegwerf-Repository (privat, mit README) und Token (Contents: Read and write) bereit.

- [ ] **iPhone: nur in der Home-Bildschirm-App einrichten**
  Schritte: Abgleich in der installierten App (Symbol auf dem Home-Bildschirm) einrichten, nicht im Safari-Tab. Danach die Adresse zusätzlich in Safari öffnen.
  Erwartet: In der App ist der Abgleich eingerichtet. Safari zeigt eigene, getrennte Daten ohne Abgleich (das ist so gewollt: getrennter Speicher).
- [ ] **Neues Gerät: zuerst abgleichen**
  Schritte: Auf einem neuen Gerät den Abgleich einrichten und sofort „Synchronisieren", BEVOR du eine Einstellung änderst. Erst danach Wochenziele o. Ä. anpassen und erneut abgleichen.
  Erwartet: Das neue Gerät übernimmt die Einstellungen der anderen Geräte. (Änderst du vorher etwas, überschreibt dieser Stand die Einstellungen der anderen Geräte, weil Einstellungen als Ganzes abgeglichen werden.)

- [ ] **Erstes Gerät (A)**
  Schritte: Einstellungen → „Synchronisation". „Repository" (`<name>/fitness-data`), „Gerätename" und „Token" eintragen. „Speichern" → „Verbindung testen" → „Synchronisieren".
  Erwartet: „Token gespeichert ✓". Test: „Verbindung erfolgreich: …". Abgleich: Zahlen oder „Alles aktuell (…)". „Letzter Abgleich: …" mit Zeit. Im Repository gibt es danach die Datei `fitness-data.json` mit einem neuen Commit. (aus Review: Gateway nie gegen echtes GitHub getestet; CORS)
- [ ] **CORS und Netzzugriff**
  Schritte: Führe den ersten Abgleich auf A in Chrome (Android) und in Safari (iPhone) mit Internet durch.
  Erwartet: Abgleich klappt direkt aus dem Browser. Meldet die App trotz Internet „Keine Verbindung zu GitHub. Bist du offline?", ist das ein Fehler, den du melden musst. (aus Review: Header und Cache-Verhalten bei Cross-Origin ungeprüft)
- [ ] **Zweites Gerät (B)**
  Schritte: Auf B gleiche Einstellungen eintragen, „Synchronisieren".
  Erwartet: Trainings und Übungen aus A erscheinen auf B.
- [ ] **Neues Training A → B**
  Schritte: Auf A ein Training beenden, „Synchronisieren". Auf B „Synchronisieren".
  Erwartet: Das Training erscheint auf B.
- [ ] **Löschen A → B**
  Schritte: Auf A ein beendetes Training löschen, „Synchronisieren". Auf B „Synchronisieren".
  Erwartet: Das Training verschwindet auch auf B und kommt nicht wieder, auch nicht nach weiteren Abgleichen. (aus Review: Löschvermerke nur gegen Fake geprüft)
- [ ] **Bearbeiten A → B**
  Schritte: Auf A ein Training bearbeiten, abgleichen. Auf B abgleichen.
  Erwartet: B zeigt die neue Fassung.
- [ ] **Laufendes Training bleibt lokal**
  Schritte: Auf A ein Training starten (nicht beenden), „Synchronisieren". Auf B abgleichen.
  Erwartet: Das laufende Training erscheint nicht auf B. Auf A bleibt es erhalten und unverändert.
- [ ] **Konflikt (zwei Geräte kurz hintereinander)**
  Schritte: Auf A und B jeweils ein neues Training beenden. Auf A „Synchronisieren", gleich danach auf B „Synchronisieren". Dann nochmal auf A.
  Erwartet: Am Ende haben A und B beide Trainings. Es geht nichts verloren. Falls eine Meldung zu einer zwischenzeitlich geänderten Datei erscheint, genügt ein erneutes „Synchronisieren". (aus Review: gleichzeitiger Zugriff auf GitHub ungeprüft)
- [ ] **Dasselbe Training auf beiden Geräten bearbeiten**
  Schritte: Dasselbe beendete Training auf A und B bearbeiten (verschiedene Werte), A und dann B abgleichen, dann A.
  Erwartet: Die zuletzt bearbeitete Fassung gewinnt auf beiden Geräten. Beide Geräte zeigen am Ende denselben Stand. (aus Review: letzter Schreibvorgang gewinnt; Uhrzeit-Abweichung zwischen Geräten möglich)

## 12. Abgleich: Fehlersituationen

- [ ] **Token ungültig**
  Schritte: Als Token einen falschen Text eintragen → „Speichern" → „Verbindung testen".
  Erwartet: Rote Meldung „Token ungültig oder abgelaufen". Der Token erscheint nirgends im Klartext.
- [ ] **Token abgelaufen**
  Schritte: Im Test einen Token mit sehr kurzer Laufzeit verwenden (oder in GitHub widerrufen) und abwarten, dann „Synchronisieren".
  Erwartet: „Token ungültig oder abgelaufen". Nach neuem Token (Feld „Token" → neuer Wert → „Speichern") geht der Abgleich wieder.
- [ ] **Token ohne Schreibrecht**
  Schritte: Token nur mit „Read" erzeugen. „Synchronisieren".
  Erwartet: Verständliche Meldung („Keine Schreibrechte" oder „Keine Berechtigung …"). Hinweis: „Verbindung testen" erkennt fehlende Schreibrechte eventuell noch nicht. Das steht auch in der Erfolgsmeldung.
- [ ] **Repository falsch**
  Schritte: „Repository" auf `<name>/gibtesnicht` setzen, speichern, „Verbindung testen".
  Erwartet: „Repository nicht gefunden oder Token hat keinen Zugriff".
- [ ] **Branch falsch**
  Schritte: „Branch" auf `gibtesnicht` setzen → „Verbindung testen".
  Erwartet: Meldung „Branch „gibtesnicht" nicht gefunden".
- [ ] **Offline-Abgleich**
  Schritte: Flugmodus an → „Synchronisieren".
  Erwartet: „Keine Verbindung zu GitHub. Bist du offline?". Die lokalen Daten bleiben unverändert.
- [ ] **Zeitlimit**
  Schritte: Schlechtes Netz herstellen (z. B. Netzwerk-Begrenzer oder sehr schwaches Mobilfunknetz) → „Synchronisieren".
  Erwartet: Spätestens nach etwa 30 Sekunden: „Zeitüberschreitung bei GitHub. Bitte erneut versuchen." Die App bleibt bedienbar. (aus Review: 30-s-Zeitlimit nur mit Fake geprüft)
- [ ] **Meldungen lesbar**
  Schritte: Bei den obigen Fehlern die Meldungen auf dem Handy lesen.
  Erwartet: Text ist vollständig lesbar, nicht abgeschnitten, mit gutem Kontrast.

## 13. Speicher

- [ ] **Persistenter Speicher**
  Schritte: Einstellungen öffnen und den Statustext zum Speicher lesen. Einmal im Browser-Tab, einmal in der installierten App.
  Erwartet: „Persistenter Speicher: aktiv" (meist in der installierten App) oder „… nicht gewährt — exportiere regelmäßig" bzw. „… nicht unterstützt". Dazu der Hinweis zum Home-Bildschirm auf iPhone. Notiere in der Tabelle, was du je Gerät siehst. (aus Review: `navigator.storage.persist()` je Browser ungeprüft)

## 14. App-Update

- [ ] **Update-Hinweis**
  Schritte: Mit einer installierten App: eine neue Version bereitstellen (kleine Änderung, Push auf `main`, warten bis der Workflow grün ist). App öffnen oder in den Vordergrund holen.
  Erwartet: Hinweis „Neue Version verfügbar – neu laden" mit „Jetzt neu laden". Die App lädt nicht von selbst neu.
- [ ] **Update während eines Trainings**
  Schritte: Training starten, einen Satz abhaken. Ein Gewicht tippen (z. B. `77`), ohne das Feld zu verlassen. Dann direkt „Jetzt neu laden" tippen.
  Erwartet: Nach dem Neuladen ist der Wert `77` noch da. Das Training läuft weiter. (aus Review: Neuladen im Training, Wert darf nicht verloren gehen)
- [ ] **Update mit zwei offenen Fenstern**
  Schritte: Die App in zwei Fenstern oder Tabs öffnen. Im zweiten Fenster etwas tippen, ohne das Feld zu verlassen. Im ersten Fenster „Jetzt neu laden" tippen.
  Erwartet: Das zweite Fenster lädt von selbst neu. Deshalb: vorher im anderen Fenster fertig tippen. Notiere, ob der getippte Wert erhalten blieb.
- [ ] **Neue Version aktiv**
  Schritte: Nach dem Neuladen die neue Änderung prüfen.
  Erwartet: Die neue Version läuft. Der Hinweis erscheint nicht erneut.

## 15. Fenster und Navigation

- [ ] **Zwei Tabs**
  Schritte: In einem Browser die App in zwei Tabs öffnen. Im ersten ein Training starten. Im zweiten „Training starten".
  Erwartet: Es gibt nur ein laufendes Training. Der zweite Tab setzt es fort oder zeigt „Training fortsetzen". Es entsteht kein zweites. (aus Review: Mehrfach-Tab nur mit Fake geprüft)
- [ ] **Zwei Tabs bearbeiten dasselbe Training**
  Schritte: Training in Tab 1 starten, einen Satz mit `80` × `5` abhaken. Tab 2 war schon vorher auf „Training" offen (nicht neu geladen): dort eine Übung hinzufügen oder einen Wert ändern.
  Erwartet: Tab 2 zeigt „Dieses Training wurde in einem anderen Tab oder durch den Abgleich geändert. Bitte neu öffnen." und schließt das Training. Der abgehakte Satz aus Tab 1 ist erhalten (Tab 1 neu öffnen bzw. in „Trainings" nach dem Beenden prüfen). Nichts wird überschrieben.
- [ ] **Bearbeitung offen, während ein Abgleich eine neuere Fassung bringt**
  Schritte: Auf Gerät A ein beendetes Training bearbeiten und abgleichen. Auf Gerät B dasselbe Training vorher in der Bearbeitung öffnen (offen lassen), dann in einem zweiten Tab auf B „Synchronisieren". Danach im Bearbeiten-Tab auf B einen Wert ändern.
  Erwartet: B meldet „… in einem anderen Tab oder durch den Abgleich geändert. Bitte neu öffnen." und verlässt die Bearbeitung. Das Training zeigt die Fassung von A, auch auf A nach dem nächsten Abgleich.
- [ ] **Leeres Training von gestern**
  Schritte: „Training starten" öffnen, ohne etwas einzutragen, zurück. Am nächsten Tag „Training fortsetzen" bzw. „Training starten".
  Erwartet: Das Training läuft ab heute (kein Hinweis „läuft seit …"). Ein Training mit eingetragenen Sätzen behält dagegen sein Datum und zeigt den Hinweis.
- [ ] **Zurück aus dem Training**
  Schritte: Training starten, Zurück-Geste bzw. Browser-Zurück.
  Erwartet: Du landest auf der Startseite. Das Training läuft weiter („Training fortsetzen").
- [ ] **Zurück aus der Bearbeitung**
  Schritte: Ein beendetes Training öffnen, bearbeiten, dann Zurück-Geste.
  Erwartet: Änderungen sind gespeichert. Es gibt keine Endlos-Schleife und keinen leeren Bildschirm. (aus Review: Zurück-Verhalten)
- [ ] **Neustart des Handys**
  Schritte: Training starten, Sätze eintragen. Handy neu starten. App öffnen.
  Erwartet: Startseite zeigt „Training fortsetzen". Alle Eingaben (bis auf den zuletzt noch getippten, nicht bestätigten Wert) sind da.

## 16. Datenschutz

- [ ] **Token nirgends sichtbar**
  Schritte: Token speichern. Einstellungen verlassen und wieder öffnen. Alle Bildschirme und Meldungen ansehen.
  Erwartet: Das Feld „Token" ist leer bzw. zeigt „Token gespeichert ✓". Der Token steht in keiner Meldung und keiner Adresse.
- [ ] **Export ohne Token**
  Schritte: Export machen. Die `.json` in einem Texteditor öffnen. Nach `github_pat` und dem Anfang deines Tokens suchen.
  Erwartet: Kein Token und kein Passwort in der Datei.
- [ ] **Daten-Repository privat**
  Schritte: Im Browser ohne Anmeldung (privates Fenster) die Adresse von `fitness-data` öffnen.
  Erwartet: Seite nicht gefunden (404).
- [ ] **Token löschen**
  Schritte: „Token löschen" tippen und bestätigen.
  Erwartet: Statusanzeige verschwindet, „Synchronisieren" ist gesperrt mit Hinweis „Bitte zuerst Repository und Token speichern.".

---

## Ergebnis

| Gerät | Datum | Ergebnis | Notizen |
|---|---|---|---|
| Android (Modell, Chrome-Version) | | | |
| iPhone (Modell, iOS-Version) | | | |
| Mac (Chrome / Safari) | | | |
| | | | |
