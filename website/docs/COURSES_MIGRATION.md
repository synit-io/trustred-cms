# Von TrustRed Courses zum CMS wechseln

Die eigenständige Anwendung ist archiviert. Das CMS übernimmt Geschäftsdaten einmalig aus einem geprüften Offline-Export. Es benötigt weder Deno noch Deno KV. Konten, Sitzungen, alte Schnittstellen und Links werden nicht automatisch übernommen. Bestehende CMS-Websites können die Kursverwaltung deaktiviert lassen.

**Beginnen Sie nur mit einem geprüften Export.** Eine lokale KV-Datei genügt nicht. Das CMS enthält keinen Exporter. Fehlen Export oder unabhängiger Prüfnachweis, sichern Sie die Quelle und verschieben Sie die Umstellung.

## 0. Ausgangslage sichern

- [ ] Erfassen Sie für jede selbst betriebene Installation Quelle, Zuständigkeiten, Speicherorte, Sicherungen, Integrationen und laufende Vorgänge.
- [ ] Sichern Sie den eingefrorenen Export im Format 1 und die separat protokollierte Manifest-Prüfsumme. Verwerfen Sie vorläufige Exporte für die Übernahme.
- [ ] Dokumentieren Sie den Ausgangsstand mit Mengen, Status, Wartelisten, Einnahmen je Währung, fälligen Nachrichten und Ausnahmen. Verwenden Sie keine personenbezogenen Daten in Prüfberichten.

## 1. Ziel vorbereiten

- [ ] Proben Sie auf einer getrennten, migrierten Kopie ohne Zugriff auf produktive E-Mail-, Speicher- und Zahlungsdienste. Sichern Sie SQLite und Medien gemeinsam.
- [ ] Halten Sie Kurse deaktiviert. Klären Sie bestehende Seiten mit der Adresse `/kurse`. Prüfen Sie öffentliche Adresse, Zeitzone und Datenschutz.
- [ ] Legen Sie Konten und Berechtigungen separat an. Ordnen Sie lesende und redaktionelle Altkonten `course-viewer`, Prüfende `course-approver` und bisherige Kursadministratoren einschließlich früherer Superadministratoren `course-admin` zu. Prüfen Sie zusätzliche Rechte unabhängig.

## 2. Kurse überprüfen

- [ ] Vergleichen Sie Entwurf, Aktivierung und Archivierung, Kurzadressen, Beschreibung, Ort, lokale Uhrzeit, Beginn und Ende sowie Anmeldefristen.
- [ ] Prüfen Sie Platzgrenzen, Warteliste, Gebühren, Währungen und Erinnerungen. Berücksichtigen Sie Folgen einer Änderung für bereits angemeldete Personen.

## 3. Anmeldungen prüfen

- [ ] Testen Sie mit erfundenen Daten Einwilligung, doppelte Eingaben, abgelaufene Links, erneute Ausstellung und ausdrückliche Bestätigung.
- [ ] Vergleichen Sie Zulassung, Ablehnung, Absage, Nachrücken und den Entscheidungsverlauf. Kontrollieren Sie gleichzeitige Anfragen für den letzten Platz.

## 4. Versand prüfen

- [ ] Ordnen Sie offene Aufträge, Empfänger, Vorlagen und Zustellungen zu. Klären Sie laufende Versandversuche vor dem Umstieg.
- [ ] Prüfen Sie Wiederholungen, Erinnerungen, Wiederanlauf und die [Überwachung des Hintergrunddienstes](OPERATIONS.md). Wiederholen Sie unklare Zustellungen erst nach Abgleich.

## 5. Teilnehmende und Berichte

- [ ] Vergleichen Sie Übersicht, Filter, Detailansicht, interne Notizen, Kommunikation und Verlauf mit der freigegebenen Vorlage.
- [ ] Prüfen Sie den [CSV-Export](API.md#export) einschließlich Spaltenfolge, Zeitpunkt und Summen je Umgebung und Währung.

## 6. Zahlungen abgleichen

- [ ] Klären Sie vor dem Abschalten offene Aufträge, Reservierungen, Abbuchungen und Erstattungen beim ursprünglichen Anbieter. Prüfen Sie verspätete Rückmeldungen.
- [ ] Lassen Sie unklare Fälle gesperrt. Eine Rückkehr vom Zahlungsanbieter ist kein Zahlungsnachweis. [Vorgehen beim Abgleich](API.md#zahlungsabgleich)
- [ ] Halten Sie echte Zahlungen gesperrt. Üben Sie Zahlungen nur auf einem isolierten Testsystem.

## 7. Website umstellen

- [ ] Ersetzen Sie Einbettungen auf CMS-Seiten durch den Kursblock und externe Verweise durch direkte Links auf `/kurse` oder `/kurse/<slug>`. Ersetzen Sie alte Anmelde- und Rückrufadressen.
- [ ] Testen Sie Katalog, Terminverknüpfungen, rechtliche Angaben, Mobilansicht und Zugänglichkeit. Prüfen Sie die Sichtbarkeit im deaktivierten, pausierten und geöffneten Zustand.

## 8. Import proben und durchführen

- [ ] Stoppen Sie alle schreibenden Prozesse, Website und Hintergrunddienst. Verwenden Sie für Probe und endgültige Übernahme jeweils eine gesicherte Ausgangslage. Halten Sie die Eingaben während eines Durchlaufs unverändert.
- [ ] Folgen Sie den [Importbefehlen](DEPLOYMENT.md#kursdaten-übernehmen). Führen Sie die reine Prüfung, den genehmigten Import und die unabhängige Verifikation getrennt aus. Prüfen Sie bei Wiederholung auf doppelte Einträge.
- [ ] Vergleichen Sie Mengen, Beziehungen, offene Nachrichten, Wartelisten und Beträge mit dem Ausgangsstand. Prüfen Sie Konflikte einzeln. Stellen Sie für berechtigte offene Anmeldungen neue CMS-Bestätigungslinks aus.

## 9. Freigabe und Rückkehr

- [ ] Proben Sie Wiederherstellung und Abbruch. Dokumentieren Sie den Zeitpunkt, ab dem neue Eingaben und externe Aktionen vor einer Rückkehr einzeln abgeglichen werden müssen.
- [ ] Prüfen Sie den genehmigten Stand von Website und Hintergrunddienst. Starten Sie zunächst pausiert. Öffnen Sie kostenlose Anmeldungen erst nach der [Abnahme dieser Installation](OPERATOR_ACCEPTANCE.md).
- [ ] Beobachten Sie Fehlerraten, Warteschlangen, Anmeldungen und Zustellungen. Bei Abweichungen pausieren Sie die Anmeldung und folgen dem [Wiederherstellungsplan](DEPLOYMENT.md#wiederherstellung).
- [ ] Lassen Sie die Stilllegung der Altanwendung, Aufbewahrung der Sicherungen und spätere Löschung gesondert genehmigen. Bewahren Sie die Nachweise geschützt auf.
