# Aufbau von TrustRed CMS

Die öffentliche Website, der Redaktionsbereich und Payload CMS laufen in einer gemeinsamen Next.js-Anwendung. Payload verwaltet Inhalte, Medien, Anmeldung, Rollen, Formulare, Einstellungen und Seitenaufbau.

## Bereiche

| Adresse | Aufgabe |
| --- | --- |
| `/` | Öffentliche Seiten und Detailansichten veröffentlichter Inhalte |
| `/manage` | Redaktion, Einsätze, Formulare, Einstellungen und Kursverwaltung je nach Berechtigung |
| `/admin` | Technische Verwaltung in Payload, einschließlich gespeicherter Versionen |
| `/api` | [HTTP-Schnittstellen](API.md) mit Zugriffskontrollen |

Die öffentliche Website lädt die freigegebenen Inhalte für die jeweilige Adresse. Seiten setzen sich aus geordneten Blöcken zusammen. Beiträge, Einsätze und Termine haben eigene Detailansichten. Einstellungen bestimmen unter anderem die Darstellung, Navigation und Kontaktdaten. Eine Vorschau ersetzt die Prüfung als abgemeldeter Besucher nicht.

## Daten und Zugriff

Die lokale SQLite-Datenbank liegt im dauerhaften Datenverzeichnis. Medien liegen separat lokal oder in einem S3-kompatiblen Speicher. Sichern Sie Konfiguration, Datenbank und Dateien gemeinsam. Nur der Webdienst führt beim Containerstart ausstehende Migrationen aus. Beispieldaten werden separat angelegt.

Anmeldung und Rollen kommen aus Payload. Der Verwaltungsbereich prüft Berechtigungen auf dem Server. Die lokale Payload-API umgeht Zugriffsprüfungen standardmäßig. Übergeben Sie für Benutzeraktionen den Benutzer und `overrideAccess: false`. Reichen Sie in verschachtelten Aufrufen innerhalb von Hooks `req` weiter, damit Änderungen zur selben Transaktion gehören.

## Kurse und Hintergrunddienst

Kurse sind optional und zunächst deaktiviert. Die Kursverwaltung nutzt CMS-Konten mit eigenen Berechtigungen. Teilnehmende benötigen kein CMS-Konto. Die Kursseiten führen über serverseitig geprüfte Aktionen zur Anmeldung und ausdrücklichen E-Mail-Bestätigung. Einwilligung, Verfügbarkeit und Status werden beim Schreiben erneut geprüft.

Die Anwendung speichert Versandaufträge dauerhaft. Ein Hintergrunddienst pro Installation verarbeitet Zahlungen, Benachrichtigungen, Kursnachrichten und offene Formularnachrichten. Er und die Website benötigen dasselbe Image und denselben lokalen Datenpfad. Eine erfolgreiche Datenbankprüfung belegt noch keinen erfolgreichen Versand. [Betriebsprüfungen](OPERATIONS.md)

## Betrieb und Grenzen

Ein vorgeschalteter Proxy übernimmt HTTPS und setzt vertrauenswürdige Weiterleitungsangaben. Geben Sie den Anwendungsport nicht öffentlich frei. Die [Übungsseite](DEPLOYMENT.md#übungsseite) verwendet eigene temporäre Speicher ohne Verbindung zu produktiven Diensten. Das CMS hat zur Laufzeit keine Abhängigkeit vom archivierten TrustRed Courses. [Datenübernahme](COURSES_MIGRATION.md)
