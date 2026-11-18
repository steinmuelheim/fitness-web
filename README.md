# Fitness

Workout-Tracker als PWA (React, TypeScript, Vite). Daten liegen lokal in IndexedDB (Dexie).

## Befehle

- `npm install` – Abhängigkeiten installieren
- `npm run dev` – Entwicklungsserver starten
- `npm run test` – Tests ausführen (Vitest)
- `npm run typecheck` – TypeScript prüfen
- `npm run build` – Produktions-Build (`VITE_BASE` setzt den Basispfad, Standard `/fitness-web/`)

## Deployment

- Das Code-Repo `fitness-web` ist öffentlich auf GitHub; unter Settings → Pages als Quelle „GitHub Actions“ wählen.
- Jeder Push auf `main` baut und veröffentlicht die App (`.github/workflows/deploy.yml`). Der Workflow setzt `VITE_BASE` aus dem Repo-Namen, lokal gilt der Standard `/fitness-web/`.
- `npm run check:dist` prüft den Build auf unerwartete externe URLs.
- Die Sync-Datei gehört in ein separates, PRIVATES Daten-Repo (nicht in dieses öffentliche Repo). Die vollständige Einrichtung folgt in der Anleitung (Task 19).
- Icons neu erzeugen: `npm run icons`.
- Für ein User-/Organisations-Pages-Repo (`<user>.github.io`) liegt die App unter `/`: dort im Workflow `VITE_BASE: /` setzen.
