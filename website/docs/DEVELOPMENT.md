# TrustRed CMS entwickeln

Verwenden Sie die Node.js-Version aus `.nvmrc` und npm mit der vorhandenen Sperrdatei. Prüfen Sie die [Architektur](ARCHITECTURE.md) und die [Hinweise zur Mitarbeit](CONTRIBUTING.md). Arbeiten Sie mit einer eigenen lokalen Datenbank ohne echte Zugangsdaten.

## Umgebung einrichten

```sh
npm ci
cp .env.example .env
```

Erstellen Sie die Datei nur, wenn noch keine lokale Konfiguration besteht. Setzen Sie in `.env` eigene unabhängige Werte für `PAYLOAD_SECRET` und `SETUP_TOKEN`. Verwenden Sie für die lokale Entwicklung folgende Einstellungen.

```dotenv
DATABASE_URL=file:./data/trustred-cms.db
TRUSTRED_PUBLIC_ORIGIN=http://localhost:3000
TRUSTRED_TRUST_PROXY=false
SITE_TIMEZONE=Europe/Berlin
```

Starten Sie `npm run dev`. Öffnen Sie [localhost:3000](http://localhost:3000/), `/setup` für das erste Konto, `/manage` für die Redaktion oder `/admin` für Payload.

## Ausgangsdaten

Führen Sie vor dem Befüllen einer neuen oder aktualisierten Datenbank `npm run migrate` aus. `npm run seed:empty` legt die Grundstruktur an. Für eine getrennte Musterinstallation erzeugt `TRUSTRED_ALLOW_DEMO_CONTENT=true npm run seed` Seiten, Nachrichten, Termine, Einsätze, Fahrzeuge, Teamprofile, Formulare, Warnvorlagen und Medien der Feuerwehr Musterstadt. Migrationen erzeugen keine Beispieldaten.

**Demo Daten löschen** betrifft bekannte Beispieldaten und ungenutzte Beispielmedien. Vorhandene Seiten und Einstellungen bleiben bestehen. Prüfen Sie Seiten, Organisation und Kontakt gesondert. Für ein lokales Redaktionskonto dient `npm run seed:user` mit separat gesetzter Adresse und eigenem Passwort.

## Übungsumgebungen

Für die gesamte Anwendung verwenden Sie die [stündlich erneuerte Übungsseite](DEPLOYMENT.md#übungsseite). Für reine Kurstests verwenden Sie eine getrennte Arbeitskopie ohne externe Dienste. Setzen Sie zusätzlich zur lokalen Grundkonfiguration in derselben Shell folgende Werte.

```sh
export DEMO_MODE=true NODE_ENV=development
export TRUSTRED_PUBLIC_ORIGIN=http://localhost:3000
export DATABASE_URL="file:$(mktemp -d)/trustred-course-demo.sqlite"
export DEMO_MODE_RESET_CRON='0 * * * *'
npm run migrate
npm run courses:demo -- seed
npm run dev
```

Dieser Entwicklungsmodus betrifft nur Kursdaten. Verwenden Sie weder echte Mail- und Zahlungskonten noch S3. Der vollständige Übungscontainer ersetzt dagegen bei jedem Neustart alle temporären Inhalte.

## Prüfungen

- Erzeugen Sie nach Schemaänderungen mit `npm run generate:types` die Typen und nach Komponentenänderungen mit `npm run generate:importmap` die Zuordnungen für Payload.
- In Vitest und seinen Kindprozessen sind die Telemetrie und die automatische Typgenerierung von Payload deaktiviert. So können die Versandprozesse nach dem Aufräumen enden. Die CI prüft die generierten Dateien separat.
- Für einzelne Änderungen genügt zunächst die passende Testdatei, etwa `npm run test:int -- tests/int/course-events.int.spec.ts`. Die Komponententests starten Sie mit `npm run test:int -- --project=dom`. Vitest verwendet höchstens fünf parallele Testprozesse. Bei wenig Arbeitsspeicher können Sie die Zahl mit `npm run test:int -- --maxWorkers=2` weiter begrenzen.
- Prüfen Sie Format, Typen und Funktion mit `npm run lint`, `npx tsc --noEmit`, `npm run test:int` und `npm run build`.
- Installieren Sie Chromium mit `npx playwright install --no-shell chromium` und wiederholen Sie den Schritt nach Playwright-Updates. Testen Sie Oberflächen und Anmeldung mit `npm run test:e2e`. Die Tests teilen sich eine isolierte Datenbank und laufen nacheinander. Mit `npm run test:installer` prüfen Sie den Installationsassistenten einzeln ohne CMS-Start. Prüfen Sie mit `npm run verify:starter` die Ausgangsinhalte.
- Prüfen Sie Abhängigkeiten mit `npm run audit:dependencies`. Verwenden Sie für einen Containerbau `npm run docker:build`.
- Proben Sie Import, wiederholten Import, Migration und Wiederherstellung mit synthetischen Daten und deaktivierten externen Diensten. Prüfen Sie den Hintergrunddienst getrennt von der Website.

### CI-Läufe vergleichen

In der **Summary** eines Laufs von `CI (main)` stehen die Messwerte für jeden ausgeführten Job. Vergleichen Sie denselben Job mit ähnlichem Prüfumfang. Die CPU-Zeit in Sekunden umfasst alle Kerne und kann die Laufzeit übersteigen. Der höchste RAM-Wert in MiB ergibt sich aus dem gesamten abzüglich des verfügbaren Arbeitsspeichers. Die Messung erfolgt einmal pro Sekunde und kann kurze Spitzen übersehen.

Die Messung erfasst den gesamten Runner einschließlich Docker und Hintergrunddiensten. Sie beginnt vor dem Checkout und endet beim Bericht. Wartezeit, Einrichtung des Runners und abschließende Aufräumarbeiten zählen nicht mit. Auch nach fehlgeschlagenen Prüfungen wird der Bericht ausgeführt. Bei einem Abbruch kann er fehlen.

## Projektwebsite

Bearbeiten Sie die deutschen Markdown-Dateien in `website/` und `website/docs/`. Neue Seiten benötigen einen Eintrag in `website/build.ts` mit Pfad, Adresse, Titel und Gruppe. Verknüpfen Sie die Quelldateien relativ. Trennen Sie auf der Startseite die drei Bereiche durch zwei horizontale Linien. Vorlage und Gestaltung liegen in `website/layout.html` und `website/site.css`.

Erstellen Sie mit `npm run pages:build` die lokale Website. Öffnen Sie `out/pages/index.html`. Die freigegebenen Downloads werden erst im [Veröffentlichungsablauf](DEPLOYMENT.md#freigabe) angefügt. Nehmen Sie erzeugte Ausgaben und vertrauliche Notizen nicht in die Versionsverwaltung auf.
