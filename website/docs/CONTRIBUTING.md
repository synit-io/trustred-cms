# Zum Projekt beitragen

Lesen Sie vor Änderungen die [Entwicklungsanleitung](DEVELOPMENT.md), die [Architektur](ARCHITECTURE.md) und die [Arbeitsvereinbarung](../../AGENTS.md). Verwenden Sie die Node-Version aus `.nvmrc` und installieren Sie die Abhängigkeiten mit `npm ci`.

## Änderungen vorbereiten

Beschränken Sie jede Änderung auf ein nachvollziehbares Ziel. Beschreiben Sie Problem, Ergebnis, Auswirkungen auf bestehende Installationen und durchgeführte Prüfungen. Ergänzen Sie bei Fehlern einen Regressionstest und aktualisieren Sie die betroffene Dokumentation. Tests dürfen niemals Daten aus Entwicklungs- oder Produktivsystemen löschen.

## Vor dem Einreichen

Führen Sie `npm run lint`, `npx tsc --noEmit`, `npm run test:int` und `npm run build` aus. Bei Änderungen an Routen, Oberfläche, Einrichtung oder Anmeldung kommt `npm run test:e2e` hinzu. Aktualisieren Sie nach Schemaänderungen die Payload-Typen und nach Komponentenänderungen die Zuordnung für den Verwaltungsbereich. Ergänzen Sie bei gespeicherten Daten eine Migration.

Ändert ein Pull Request nur Markdown unter `docs/` oder `website/` oder die Dateien `README.md`, `CHANGELOG.md` und `CONTRIBUTING.md` im Hauptverzeichnis, erstellt die CI die Projektwebsite und führt die Tests für den Installationsassistenten und GitHub Pages aus. Bei weiteren Änderungen, bei einem Push auf `main` und bei manuellem Start laufen alle Prüfungen.

Nutzen Sie Conventional Commits. Beschreiben Sie kurz, was sich ändert, und erläutern Sie im Text die Gründe. Der Git-Verlauf bildet die Grundlage der Änderungsliste. Lassen Sie Geheimnisse, lokale Datenbanken, Testberichte und fremde Änderungen weg. Für die Arbeit mit Agenten gelten die Freigaberegeln der Arbeitsvereinbarung.

## Lizenz

Für Beiträge gilt die [Projektlizenz](LICENSE.md). Gewerbliche Nutzung erfordert eine gesonderte Erlaubnis.
