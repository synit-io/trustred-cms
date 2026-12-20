# Änderungen an TrustRed CMS

Die Grundlage dieser Übersicht ist der [Git-Verlauf](https://github.com/synit-io/trustred-cms/commits/main/). Änderungen am Projekt können auf einzelnen Installationen noch fehlen. Prüfen Sie vor einer Aktualisierung die freigegebene Image-Prüfsumme.

## In Vorbereitung

- Die deutschsprachige Projektwebsite enthält Produktinformationen, Dokumentation und Downloads. Nach der Freigabe erscheint der geprüfte Installationsassistent als HTML-Datei und ZIP-Archiv.
- Die getrennte [Übungsseite](DEPLOYMENT.md#übungsseite) bietet ein gemeinsames Redaktionskonto, einen verknüpften Termin, kostenlose Anmeldungen, simulierte Zahlungen und eine Warteliste. Sie beginnt jede Stunde mit frischen Daten.

## Installation und Betrieb

- Der Offline-Assistent bereitet einen neuen Ubuntu-Server mit Docker Compose, HTTPS und privatem Einrichtungscode vor. Die [Anleitung](QUICKSTART.md) erklärt die Auswahl eines Anbieters in der EU.
- Kandidat und Produktionsfreigabe sind getrennte Schritte. Vor der Veröffentlichung werden Offline-Import, Aktualisierung und Wiederherstellung mit synthetischen Daten geprüft.
- Der Hintergrunddienst verarbeitet Formularnachrichten und Kursaufträge. Überwachung, Zustandsprüfungen, Rückkehr zum vorherigen Stand und die gemeinsamen Image-Prüfsummen sind dokumentiert.
- Der Container nutzt Node 26.15.1 auf Debian Bookworm slim. Die Umstellung folgte auf sporadische Migrationsabbrüche unter Alpine.

## Kurse

- Katalog, Anmeldungen, E-Mail-Bestätigung, Warteliste, Entscheidungen, Berichte, Kursblöcke und Termine sind in das CMS integriert. Bestehende Installationen starten mit deaktivierten Kursen.
- **Umstellung erforderlich.** Ersetzen Sie bei der [Übernahme](COURSES_MIGRATION.md) alte Zugänge, Links und Rückrufadressen. Klären Sie offene Zahlungen vor dem Abschalten. Prüfen Sie den eingefrorenen Export und den Import vor der Freigabe.
- Echte PayPal-Bestellungen und Abbuchungen sind gesperrt. Unterbrochene Vorgänge können geprüft werden. Einnahmen werden nach Umgebung getrennt.
- Die Migration `20261219_160000_stabilization` und derselbe Image-Stand für Website und Dienst sind erforderlich. Die Aufnahme öffentlicher Kurse in Suchmaschinen ist optional.
- Der lokale Kurstest simuliert Zahlungen, unterdrückt echten Versand und schützt das Zurücksetzen. Die vollständige Übungsumgebung benötigt einen eigenen temporären Speicher.

## Redaktion und Technik

- Die Redaktion schützt Zwischenstände, ausstehende Dateien und Medienverweise. Archive sind seitenweise abrufbar. Suchmaschinenangaben sind bearbeitbar.
- Payload und Erweiterungen wurden auf 3.97.0 und Next.js auf 16.5.3 aktualisiert. Gleichzeitige Änderungen an Kursen und Terminen werden für SQLite koordiniert.
- Die vorherige Payload-Aktualisierung ergänzte die Begrenzung von Passwortanfragen. Die Anwendung benötigt auch lokal ein eigenes Geheimnis. Gespeicherte SMTP-Passwörter werden verschlüsselt.
- Zu große Medien, schwache neue Passwörter und fehlerhafte Anmeldeanfragen werden abgewiesen. Die Anmeldung funktioniert auch bei unterbrochenem JavaScript.
- Wiederholte Datenabrufe werden zwischengespeichert. Tests verwenden getrennte Datenbanken. Abhängigkeiten, Zustandsprüfungen und Wiederherstellung werden im Entwicklungsablauf geprüft.
