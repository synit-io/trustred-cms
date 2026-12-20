# HTTP-Schnittstellen

Payload stellt unter `/api` eine [REST-Schnittstelle](https://payloadcms.com/docs/rest-api/overview) mit Anmelderegeln, Filtern, Sortierung und Seitenaufteilung bereit. `GET /api/posts?page=2&limit=20` liefert ohne Anmeldung veröffentlichte Beiträge. Für Formulare sind Inhaltsrechte, für Eingänge Einstellungsrechte nötig. Öffentliche Formulare verwenden serverseitige Aktionen von Next.js. Der Formularblock heißt in GraphQL `PageFormBlock`, gespeichert bleibt `form`.

## Allgemeine Routen

| Anfrage | Ergebnis |
| --- | --- |
| `POST /manage/auth/login` | `email` und `password` als JSON oder Formulardaten. Bei Erfolg liefert die JSON-Variante `200` mit `ok`, `redirectTo`, `user` und einem für Skripte gesperrten Sitzungscookie. |
| `POST /manage/auth/logout` | Ohne Anfragetext, mit gleicher Herkunft. Die Sitzung wird beendet und das Cookie läuft ab. |
| `GET /termine/:slug/ics` | Kalenderdatei für einen öffentlichen Termin. Fehlende Termine liefern `404`. |
| `GET /health` | Prüft den HTTP-Prozess ohne Anmeldung. |
| `GET /ready` | Prüft die Datenbank ohne Anmeldung. Bei fehlender Bereitschaft folgt `503`. |

## Kurseinstellungen

Nur `organization-admin` und `super-admin` dürfen `/api/globals/course-settings` über GET und POST verwalten. Ausgangszustand ist `disabled`. Für Tests mit sichtbarem Katalog ohne neue Anmeldungen verwenden Sie `{"mode":"paused"}`. Zum Öffnen gelten die [Betriebsvoraussetzungen](OPERATIONS.md). Schreibende Kursaktionen benötigen die genaue Herkunft aus `TRUSTRED_PUBLIC_ORIGIN`. Für Kursdatensätze gibt es keine automatisch erzeugten REST- oder GraphQL-Operationen.

Import und Prüfung erfolgen [offline](DEPLOYMENT.md#kursdaten-übernehmen). Die Webprüfungen erfassen den Hintergrunddienst nicht. Verwenden Sie zusätzlich `npm run courses:health`.

## Öffentliche Kursseiten

- `/kurse` zeigt den Katalog, `?page=2` die nächste Seite.
- `/kurse/[slug]` zeigt Details und verfügbare Aktionen. `/kurse/[slug]/anmeldung` enthält die Anmeldung.
- `/kurse/bestaetigen` verarbeitet nach ausdrücklicher Zustimmung den privaten Teil des E-Mail-Links.
- `/kurse/bestaetigung-erneut-senden` ermöglicht die Kursauswahl oder einen Verweis mit `courseId`.
- `/kurse/zahlung/erfolg` und `/kurse/zahlung/abbruch` zeigen vorübergehend das Ergebnis. Die Adresse allein belegt keine Zahlung.

Behandeln Sie Anmeldung, Bestätigung und Zahlungsrückgaben vertraulich. Deaktivieren Sie gemeinsame Zwischenspeicher und entfernen Sie Abfrageparameter aus Protokollen.

## Anmeldung

Die POST-Aktionen benötigen dieselbe Herkunft und URL-kodierte Formulardaten bis 64 KiB.

| Pfad | Eingaben und Wirkung |
| --- | --- |
| `/kurse/aktion/create` | `courseId`, `firstName`, `lastName`, `street`, `houseNumber`, `postalCode`, `city`, `email`, optional `phone`, `consentAccepted=on` und `disclosureVersion` aus dem Formular. Fordert eine Bestätigung an, ohne einen Platz zu reservieren. |
| `/kurse/aktion/resend` | `courseId` und `email`. Gleiche Antwort bei Treffer, Wartefrist und unbekannter Adresse. |
| `/kurse/aktion/confirm` | `token` aus dem privaten Linkteil. Verbraucht den aktuellen Link und veranlasst eine Eingangsbestätigung. |
| `/kurse/aktion/paypal` | Zusätzlich `amountCents` und `currency` aus dem angezeigten Angebot. Nur für die Testumgebung. |

Bei `409` und `X-Course-Refresh: 1` Preis und Hinweis neu laden und erneut zustimmen lassen. Für neue Anmeldungen gelten fünf Versuche pro Kurs und E-Mail-Adresse je Stunde und 20 je Clientadresse in zehn Minuten. PayPal prüft zusätzlich eine eigene Adressgrenze. Ersatzlinks haben eigene Grenzen.

## Zahlungsabgleich

Echte Bestellungen und Abbuchungen sind gesperrt. Bestehende Vorgänge lassen sich beim ursprünglichen Konto nachschlagen. Eine Zustimmung ohne Abbuchungsnachweis erfordert Prüfung. Verwenden Sie simulierte Zahlungen nie für echte Plätze.

Bei erfolgreicher Testbestellung führt `303` zur geprüften Freigabeadresse. Mit `Accept: application/json` steht sie in `approval`. `GET /kurse/paypal/return` und `GET /kurse/paypal/cancel` erwarten jeweils genau einen `state` und einen passenden `token`. Zusammen gelten 60 Rückgaben pro Adresse in zehn Minuten. Ohne vertrauenswürdige Adresse gilt eine gemeinsame Grenze. Ein CMS-Konto ist nicht nötig.

Nach gültiger Rückgabe führt `303` auf eine bereinigte Ergebnisadresse. Ein signiertes, für Skripte gesperrtes Cookie unter `/kurse/zahlung` enthält nur Ergebnis und Ablaufzeit für zwei Minuten. Nur eine vom Anbieter bestätigte Abbuchung kann eine bezahlte Anmeldung auslösen.

1. Übernehmen Sie den Fall unter **Zahlungsabgleich**. Vergleichen Sie Konto, Umgebung, Betrag, Währung und Referenzen mit dem ursprünglichen Auftrag.
2. Prüfen Sie beim Anbieter Bestellung und Abbuchung getrennt. Eine gespeicherte Anforderungskennung belegt weder Erfolg noch Fehlschlag. Weder Zeitablauf noch ein doppelter Aufruf rechtfertigen eine neue Belastung.
3. Lassen Sie unklare Vorgänge gesperrt. Dokumentieren Sie nur unkritische Nachweiskennungen. Prüfen Sie nachträgliche Rückmeldungen auch nach Abschluss.

## Export

`GET /manage/courses/exports/registrations.csv` benötigt aktivierte Kurse und Prüf- oder Administrationsrechte. Fehlende Rechte ergeben `403`, ungültige Filter `400`. Die private UTF-8-Datei enthält alle passenden Seiten, neueste Anmeldungen zuerst. Filtern Sie mit `q`, `status`, `courseId` und den einschließlich geltenden Datumsgrenzen `dateFrom` und `dateTo` in der lokalen Zeitzone (`YYYY-MM-DD`).

CSV v2 ergänzt die ersten 19 Spalten um `payment_environment`, `revenue_environment` und `exported_at`. Passen Sie starre Leser an. Die Datenbankansicht endet spätestens nach zwei Minuten. Verwerfen Sie unterbrochene Dateien und wiederholen Sie den Export mit engeren Filtern.

## Aufbewahrung

Legen Sie Fristen für Anmeldungen, Einwilligungen, Zahlungsnachweise, Prüfaktivitäten, Nachrichten und Sicherungen getrennt fest. Prüfen Sie die Zielinstallation und den genehmigten UTC-Stichtag. Der folgende Aufruf zählt zunächst nur geeignete doppelte Zahlungseingaben.

```sh
npm run courses:retire-input -- --before 2025-01-01T00:00:00.000Z
```

Im Image verwenden Sie `node scripts/retire-course-input.js --before 2025-01-01T00:00:00.000Z`. Ersetzen Sie das Beispieldatum. **Erst nach ausdrücklicher Freigabe** ersetzt `--apply` höchstens 100 passende Kopien unwiderruflich durch eine Markierung. Dokumentieren Sie jede Menge und prüfen Sie vor dem nächsten Durchgang erneut.

Maßgeblich ist die letzte Zahlungsänderung. Nur freigegebene Reservierungen ohne Abbuchung und abgeschlossene Zahlungen mit passender erhaltener Anmeldung kommen infrage. Aktive Reservierungen, Importe und offene Untersuchungen sind ausgenommen. Prüfen Sie nach Wiederherstellung einer älteren Sicherung erneut.
