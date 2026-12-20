# TrustRed CMS selbst betreiben

**[Zur ersten Website mit dem Assistenten](QUICKSTART.md)**. Die manuelle Installation weiter unten setzt Linux, Docker Compose und einen eigenen HTTPS-Proxy voraus. Entscheiden Sie sich für einen Installationsweg.

Website und Hintergrunddienst benötigen dasselbe geprüfte [Docker-Image](https://hub.docker.com/r/synitio/trustred-cms) und denselben lokalen Datenbestand. Verwenden Sie die freigegebene SHA-256-Prüfsumme. Fehlt sie, verschieben Sie die Aktualisierung.

## Installationsassistent

Laden Sie [Start-TrustRed.html](../download.md) neu herunter. Für einen leeren Ubuntu-Server mit x86-64 verwenden Sie beim ersten Start die Serveranweisungen. Auf einem bereits gestarteten, leeren Server kann die Administration das heruntergeladene Skript nach Prüfung als root ausführen. Docker benötigt Compose v2 mit Unterstützung für `--wait` und OpenSSL.

Das Skript überschreibt kein vorhandenes `/opt/trustred-cms`. Dort liegen `.env`, `docker-compose.yml`, `data/`, `media/`, `certificates/` und `caddy-config/`. Der Server erzeugt `PAYLOAD_SECRET`. Nur die Anwendung erhält den Prüfwert `SETUP_TOKEN_SHA256`. Setzen Sie niemals gleichzeitig `SETUP_TOKEN` und `SETUP_TOKEN_SHA256`.

**Code vor der ersten Kontoerstellung verloren?** Bereiten Sie dieselbe Adresse erneut vor. Speichern Sie den neuen Code, ersetzen Sie in `.env` ausschließlich die Zeile `SETUP_TOKEN_SHA256` durch die entsprechende Zeile aus dem neuen Skript und führen Sie im Installationsordner `docker compose up -d --wait app` aus. Behalten Sie das Anwendungsgeheimnis. Nach der ersten Kontoerstellung ist der Code gesperrt.

Prüfen Sie `sudo cloud-init status --long` und bei Fehlern vertraulich `/var/log/cloud-init-output.log`. Prüfen Sie als root den Zustand.

```bash
cd /opt/trustred-cms
docker compose config --quiet
docker compose ps
docker compose logs --tail=50 app course-worker https
```

Bei einem reinen Downloadfehler beheben Sie die Verbindung und führen `docker compose pull` und `docker compose up -d --wait` aus. Prüfen Sie HTTPS und `/ready` von außen. Geben Sie Port 3000 niemals öffentlich frei.

## Manuelle Installation

### 1. Server vorbereiten

Prüfen Sie Docker und Compose v2. Legen Sie die Verzeichnisse nur für eine neue Installation an. Die Anwendung läuft mit UID und GID 1001.

```bash
docker --version
docker compose version
```

```bash
sudo mkdir -p /opt/trustred-cms/data /opt/trustred-cms/media
sudo chown -R 1001:1001 /opt/trustred-cms/data /opt/trustred-cms/media
cd /opt/trustred-cms
```

### 2. Konfiguration erstellen

Erzeugen Sie zwei unabhängige Zufallswerte. Behandeln Sie die Ausgabe vertraulich.

```bash
openssl rand -hex 32
openssl rand -hex 32
```

Erstellen Sie `/opt/trustred-cms/.env`. Ersetzen Sie alle Platzhalter einschließlich der 64 Hexadezimalzeichen der freigegebenen Prüfsumme. Geben Sie die exakte öffentliche Browseradresse mit HTTPS und gegebenenfalls Port, ohne Pfad an. Schützen Sie die Datei.

```dotenv
TRUSTRED_IMAGE=synitio/trustred-cms@sha256:<geprüfte-prüfsumme>
DATABASE_URL=file:./data/trustred-cms.db
PAYLOAD_SECRET=ersten-zufallswert-eintragen
SETUP_TOKEN=zweiten-zufallswert-eintragen
TRUSTRED_PUBLIC_ORIGIN=https://cms.example.org
SITE_TIMEZONE=Europe/Berlin
TRUSTRED_RUN_MIGRATIONS=true

S3_BUCKET=
S3_REGION=
S3_ENDPOINT=
S3_ACCESS_KEY_ID=
S3_SECRET_ACCESS_KEY=
S3_FORCE_PATH_STYLE=false
```

```bash
chmod 600 .env
```

Behalten Sie `PAYLOAD_SECRET` dauerhaft bei. Ein Austausch kann Sitzungen und geschützte Daten unbrauchbar machen. Wechseln Sie nach der Einrichtung den separaten `SETUP_TOKEN` und verwahren Sie den Ersatz sicher.

### 3. Dienste festlegen

Speichern Sie diese Datei als `docker-compose.yml`. Beide Dienste müssen dasselbe lokale Verzeichnis `data` sehen. Nur die Anwendung führt beim Start die Datenbankmigration aus.

```yaml
name: trustred-cms

services:
  app:
    image: ${TRUSTRED_IMAGE:?Geprüfte Prüfsumme in TRUSTRED_IMAGE eintragen}
    restart: unless-stopped
    stop_grace_period: 30s
    env_file:
      - .env
    environment: &cms-environment
      DATABASE_URL: ${DATABASE_URL:-file:./data/trustred-cms.db}
      PAYLOAD_SECRET: ${PAYLOAD_SECRET:?Bitte PAYLOAD_SECRET in .env setzen}
      SETUP_TOKEN: ${SETUP_TOKEN:?Bitte SETUP_TOKEN in .env setzen}
      TRUSTRED_PUBLIC_ORIGIN: ${TRUSTRED_PUBLIC_ORIGIN:?Bitte TRUSTRED_PUBLIC_ORIGIN in .env setzen}
      SITE_TIMEZONE: ${SITE_TIMEZONE:-Europe/Berlin}
      TRUSTRED_RUN_MIGRATIONS: ${TRUSTRED_RUN_MIGRATIONS:-true}
    ports:
      - '127.0.0.1:3000:3000'
    volumes:
      - ./data:/app/data
      - ./media:/app/media

  course-worker:
    image: ${TRUSTRED_IMAGE:?Geprüfte Prüfsumme in TRUSTRED_IMAGE eintragen}
    command: ['node', 'scripts/course-worker.js']
    env_file: [.env]
    environment:
      <<: *cms-environment
      TRUSTRED_RUN_MIGRATIONS: 'false'
    depends_on:
      app:
        condition: service_healthy
    volumes:
      - ./data:/app/data
    healthcheck:
      test: ['CMD', 'node', 'scripts/course-health.js']
      interval: 60s
      timeout: 10s
      start_period: 90s
      retries: 3
    restart: unless-stopped
    stop_grace_period: 90s
```

### 4. Erststart

Prüfen Sie vor dem Start die Image-Kennungen. Kontrollieren Sie danach die Migrationen und den Zustand der Dienste.

```bash
docker compose config --images
docker compose pull
docker compose up -d --wait
```

```bash
docker compose ps
docker compose logs -f app
```

Lassen Sie `TRUSTRED_RUN_MIGRATIONS=true` im normalen Betrieb aktiv. Bei einer bestehenden Installation folgen Sie stattdessen den [Aktualisierungsschritten](#aktualisierungen).

### 5. HTTPS einrichten

Ersetzen Sie die Beispieldomain. Verwenden Sie etwa Caddy oder den gezeigten Abschnitt in einem bereits für TLS konfigurierten Nginx-Server.

```caddyfile
cms.example.org {
  reverse_proxy 127.0.0.1:3000
}
```

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Real-IP $remote_addr;
}
```

Überschreiben Sie am vertrauenswürdigen Proxy weitergereichte Angaben zu Host, Protokoll und Clientadresse. Planen Sie für Dateien bis 10 MiB zusätzlich Platz für die Übertragungsdaten ein. Nehmen Sie private Anfragen aus gemeinsamen Zwischenspeichern aus. Protokollieren Sie keine URL-Parameter mit privaten Angaben.

### 6. Erstes Konto anlegen

Öffnen Sie `https://cms.example.org/setup` mit Ihrer eigenen Adresse. Prüfen Sie das Zertifikat. Legen Sie mit dem Einrichtungscode das erste Administratorkonto an. Prüfen Sie anschließend Anmeldung, Organisation, Kontakt, E-Mail, Medien und öffentliche Seiten. Die Kursverwaltung ist zunächst deaktiviert.

## Dauerhafte Daten

Sichern Sie das vollständige SQLite-Verzeichnis, Medien, Konfiguration, Geheimnisse, Image-Prüfsumme und gegebenenfalls Zertifikate gemeinsam. Verwenden Sie für SQLite lokalen Speicher. Bei externen Medien benötigen Sie zusätzlich einen passenden Stand des Objektspeichers.

Für S3-kompatible Medien passen Sie die folgenden Angaben an. Prüfen Sie Berechtigungen, Zugriff und Wiederherstellung vor dem Wechsel. Eine Konfigurationsänderung überträgt vorhandene Dateien nicht automatisch.

```dotenv
S3_BUCKET=trustred-media
S3_REGION=eu-central-1
S3_ENDPOINT=https://s3.example.org
S3_ACCESS_KEY_ID=eigenen-wert-eintragen
S3_SECRET_ACCESS_KEY=eigenen-wert-eintragen
S3_FORCE_PATH_STYLE=false
```

## Sicherung

Sperren Sie externe Zugriffe und pausieren Sie Zeitpläne. Notieren Sie die aktiven Dienste. Bei der geführten Installation stoppen Sie zuerst `https`. Stoppen Sie dann den Hintergrunddienst und nach dessen Beendigung die Anwendung sowie alle weiteren Schreibzugriffe.

```bash
cd /opt/trustred-cms
docker compose ps
docker compose stop course-worker
docker compose stop app
docker compose ps
```

Prüfen Sie den Stillstand. Ergänzen Sie beim Assistenten die Archivliste um `certificates caddy-config`. Das Archiv enthält Geheimnisse. Bewahren Sie es geschützt außerhalb der Installation auf.

```bash
sudo install -d -m 700 /opt/trustred-backups
sudo tar -czf "/opt/trustred-backups/trustred-$(date -u +%Y%m%dT%H%M%SZ).tar.gz" \
  data media .env docker-compose.yml
```

Bei einer regulären Sicherung starten Sie `docker compose start app` und gegebenenfalls `docker compose start https`. Prüfen Sie `/ready`, bevor Sie den zuvor aktiven Dienst mit `docker compose start course-worker` und die bisherigen Zeitpläne wieder starten. Bewahren Sie eine verschlüsselte externe Kopie auf und testen Sie die Wiederherstellung.

## Aktualisierungen

Halten Sie nach der Sicherung den Versand an. Ändern Sie nur `TRUSTRED_IMAGE` auf den genehmigten Stand. Prüfen Sie mit `docker compose config --images app course-worker`, dass beide Dienste dasselbe Image verwenden. Beim Assistenten bleibt Caddy separat festgelegt.

```bash
docker compose pull
docker compose up -d --wait app
docker compose logs --tail=100 app
```

Prüfen Sie Migrationen, `/ready`, öffentliche Seiten, Medien und Zugriffe. Starten Sie beim Assistenten auch den HTTPS-Dienst für den externen Test. Belassen Sie bisher deaktivierte Kurse zunächst in diesem Zustand. Gleichen Sie ausstehende Nachrichten und Zahlungen ab. Starten Sie anschließend mit `docker compose up -d --wait course-worker` den passenden Hintergrunddienst und prüfen Sie zwei Durchläufe.

## Wiederherstellung

Spielen Sie Datenbank, Medien, Konfiguration und passendes Image gemeinsam zurück. Ein älteres Image allein kann neuere Datenstrukturen möglicherweise nicht lesen. Sichern und klären Sie alle nachträglichen Änderungen, Rückmeldungen, Zahlungen und Zustellungen vor einem Rücksprung.

Proben Sie mit einer Kopie auf einem getrennten Rechner. Laden Sie dort vor der Netztrennung das passende Image. Prüfen Sie alle Speicherpfade. Verwenden Sie bei **jedem** Befehl einen freien Projektnamen wie `trustred-restore-test`. Ein anderes Verzeichnis allein schützt bei festem Projektnamen nicht vor Zugriffen auf das echte System. Lassen Sie ausgehende Verbindungen, öffentlichen Proxy und Hintergrunddienst gesperrt.

```bash
docker compose -p trustred-restore-test up -d --no-deps --pull never --wait app
docker compose -p trustred-restore-test exec -T app node -e \
  "fetch('http://127.0.0.1:3000/ready').then(r => process.exit(r.ok ? 0 : 1))"
```

Prüfen Sie über einen privaten Testzugang mit passender öffentlicher Adresse die Seiten, Rechte, Dateien, Prüfsummen und Migrationen. Lassen Sie das produktive DNS unverändert. Beenden Sie nur das Testprojekt mit `docker compose -p trustred-restore-test down`.

## Übungsseite

Öffnen Sie auf einem Rechner mit Docker Compose das ausgecheckte Projektverzeichnis. Der erste Start kann einige Minuten dauern.

```sh
docker compose -f deploy/demo.compose.yaml up -d --build --wait
```

1. Öffnen Sie [localhost:3080](http://localhost:3080/). Wählen Sie **Kurse ausprobieren**. „Erste Hilfe“ zeigt die kostenlose Anmeldung, „Rettung“ einen simulierten Bezahlvorgang und „Atemschutz“ einen belegten Kurs. Verwenden Sie nur erfundene Daten wie `gast@example.test`.
2. Öffnen Sie **Demo-Zugang → Demo-Redaktion öffnen**. Prüfen Sie Anmeldungen, bearbeiten Sie eine Seite oder öffnen Sie den verknüpften Erste-Hilfe-Termin. Alle Gäste teilen ein Konto für Redaktion, Einsätze und Kursverwaltung. Es darf keine Benutzer oder allgemeinen Einstellungen verwalten.
3. Zur vollen UTC-Stunde startet Docker die Übungsseite neu. Warten Sie kurz und laden Sie die Seite erneut. **Alle Sitzungen, hochgeladenen Dateien und Änderungen gehen verloren.** Auch ein manueller Neustart setzt die Seite zurück.

Beenden Sie die Übung im selben Verzeichnis.

```sh
docker compose -f deploy/demo.compose.yaml down
```

Behalten Sie das separate Projekt, die leeren Arbeitsspeicherverzeichnisse und die Neustartregel bei. Jeder Start erzeugt neue Zugangsdaten. E-Mail und Zahlungen sind simuliert. Der CMS-Container hat keinen externen Internetzugang. Binden Sie niemals produktive Daten, Medien, Konfigurationsdateien oder Zugangsdaten ein.

Für eine Schulung setzen Sie vor dem Start `DEMO_ORIGIN` auf die genaue HTTPS-Adresse eines separaten, zugriffsgeschützten Proxys vor dem lokalen Port. Erhalten Sie den ursprünglichen Hostnamen. Alle mit Zugang können Inhalte ändern und Übungsdaten sehen. Stellen Sie den gemeinsamen Redaktionszugang nicht frei ins Internet.

## Hintergrunddienst

Betreiben Sie genau einen Dienst mit derselben SQLite-Datei wie die Website. Er bearbeitet auch Formularnachrichten bei deaktivierten Kursen. Prüfen Sie `docker compose logs --tail=100 course-worker` und `docker compose exec course-worker node scripts/course-health.js`. Beenden Sie den Dienst bei Bedarf geordnet mit `docker compose stop course-worker`. Beachten Sie die [Betriebsprüfungen](OPERATIONS.md) und die [Voraussetzungen für Anmeldungen](COURSES.md).

## Kursdaten übernehmen

TrustRed Courses ist archiviert. Das CMS verarbeitet nur geprüfte Exporte im Format 1. Eine rohe KV-Datei genügt nicht. Bewahren Sie ohne geprüften Export die Sicherung auf und verschieben Sie den Wechsel. Das CMS enthält keinen Exporter.

Verwenden Sie eine genehmigte Quelle pro Ziel, eine eingefrorene Kopie und die separat erfasste Prüfsumme des Manifests. Halten Sie Export, Zuordnung und Sicherung außerhalb von Webverzeichnis, Image und Repository. Prüfen Sie zuerst den [Migrationsablauf](COURSES_MIGRATION.md).

Stoppen Sie Website und Hintergrunddienst während Import und Prüfung. Speichern Sie die geprüfte JSON-Liste außerhalb des Exportverzeichnisses. Führen Sie jedes Quellkonto genau einmal auf. Bei einer leeren Liste verwenden Sie `[]`. Ordnen Sie aktive Personen bestehenden, berechtigten CMS-Konten mit passender E-Mail-Adresse zu. Prüfen Sie privilegierte Konten gesondert. Inaktive Personen bleiben historische Akteure. Der Import erstellt keine Konten oder Berechtigungen.

```json
[
  {"legacyId":"staff","role":"viewer","active":true,"cmsId":14},
  {"legacyId":"retired","role":"approver","active":false,"cmsId":null}
]
```

Nutzen Sie eine geschützte Sitzung mit der Node-Version aus `.nvmrc`. Stellen Sie `TRUSTRED_PUBLIC_ORIGIN` auf die endgültige Adresse. Setzen Sie die Variablen auf den vorhandenen Datenbankpfad ohne `file:`, den genauen Namen der Website, die Quelle, das Exportverzeichnis, die externe Prüfsumme und die geprüfte Zuordnung. Prüfen Sie zunächst nur lesend.

```bash
set -- --database "$TARGET_DB" --site "$SITE_NAME" --source "$SOURCE_ID" \
  --directory "$SNAPSHOT_DIR" --checksum "$MANIFEST_SHA256" --staff "$STAFF_REVIEW"
npm run courses:import -- "$@"
```

Klären Sie Abweichungen, prüfen Sie Speicherbedarf und sichern Sie das Ziel mit Medien. Erst nach Freigabe mit denselben unveränderten Eingaben fortfahren.

```bash
npm run courses:import -- "$@" --apply
npm run courses:verify -- "$@"
```

Beide Befehle müssen erfolgreich sein. Prüfen Sie Mengen, Währungen, Wartelisten, offene Aufgaben und Zuständigkeiten unabhängig. Im Container verwenden Sie `node scripts/import-courses.js` und `node scripts/verify-courses.js` aus dem passenden Image. Binden Sie Eingaben nur lesbar ein und trennen Sie den Container vom Netz. Ersetzen Sie alte Links und Einbettungen. Öffnen Sie den Betrieb erst nach der [Abnahme](OPERATOR_ACCEPTANCE.md).

## Zahlungen und Störungen

Echte PayPal-Buchungen bleiben gesperrt. Gleichen Sie frühere Aufträge vor dem Wechsel ab. Verwenden Sie die Testumgebung nur getrennt vom Echtbetrieb. Bei Unsicherheit folgen Sie dem [Zahlungsabgleich](API.md#zahlungsabgleich). Für weitere Fehler prüfen Sie die [Fehlerhilfe](TROUBLESHOOTING.md) und behandeln Sie Protokolle vertraulich.

```bash
docker compose logs --tail=200 app
```

## Freigabe

Prüfen Sie Änderungen auf `main`. Starten Sie die Erstellung des Docker-Kandidaten und die Freigabe getrennt. Prüfen Sie Commit, Importformat, Migration, Wiederherstellung, Dienst und Prüfsumme. Schützen Sie den Hauptzweig und die Produktionsumgebung. Beschränken Sie Docker-Hub-Schreibrechte auf das Ziel. Verschieben Sie `latest` nur nach dokumentierter Zustimmung auf das geprüfte Image.

Wählen Sie für die Projektwebsite in den GitHub-Einstellungen **Pages → GitHub Actions**. Für die Erstveröffentlichung oder einen erneuten Versuch starten Sie **Publish TrustRed site** auf `main` mit der numerischen Laufkennung der erfolgreichen Produktionsfreigabe von `latest`. Verwenden Sie dafür nicht die Kennung des Kandidaten. Der Vorgang ändert keine Docker-Tags.

Nach weiteren Freigaben veröffentlicht der Arbeitsablauf automatisch die Website, die HTML-Datei, das ZIP-Archiv und die Prüfsummen. Änderungen an den deutschen Seiten behalten den geprüften Assistenten bei. Prüfen Sie nach Fehlern den veröffentlichten Stand. Archivieren Sie die Freigabe und den Assistenten separat. Bewahren Sie Abnahmenachweise und Zugangsdaten außerhalb der Website auf.
