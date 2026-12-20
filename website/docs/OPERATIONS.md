# Laufender Betrieb

Dokumentieren Sie zu jeder [Aktualisierung](DEPLOYMENT.md#aktualisierungen) Image-Prüfsumme, Migration, Zeitzone, verantwortliche Person und Prüfungen. Trennen Sie Übungsrechner von produktiven Mail-, Zahlungs- und Speicherdiensten.

## Bei Dienstbeginn und nach Änderungen

1. Prüfen Sie `/health` für die Anwendung und `/ready` für die Datenbank. Vergleichen Sie die tatsächliche Adresse hinter dem Proxy mit `TRUSTRED_PUBLIC_ORIGIN`. Prüfen Sie den Hintergrunddienst getrennt mit `npm run courses:health` oder im Container mit `node scripts/course-health.js`.
2. Prüfen Sie in den Kurseinstellungen den letzten Versuch und den letzten Fehler jedes Auftrags. Unter **Kommunikation** sehen Sie erfolgreiche Durchläufe, Rückstände, die älteste fällige Nachricht, laufende Aufträge, Fehler und offene Abrechnungen.
3. Melden Sie Zustandswechsel an die zuständige Person. Fassen Sie Wiederholungen nach Installation und Ursache zusammen. Schließen Sie eine Störung erst nach erfolgreichem Lauf und Prüfung der betroffenen Vorgänge.
4. Kontrollieren Sie **Formularversand** auch bei deaktivierten Kursen. Prüfen Sie offene Zahlungen und nachträgliche Nachweise.
5. Prüfen Sie vor einem Neustart laufende Zustellungen und Anfragen beim Zahlungsanbieter. Beenden Sie den Dienst geordnet. Prüfen Sie Migrationen, starten Sie genau einen passenden Dienst und vergleichen Sie nach zwei Zyklen Laufzeiten und Rückstände.

## Wann pausieren neue Anmeldungen?

Der Hintergrunddienst läuft üblicherweise alle fünf Minuten. Website und Dienst teilen dasselbe lokale SQLite-Verzeichnis. Die Datei mit der Endung `.worker.sqlite` verhindert parallele Durchläufe. Löschen Sie diese Datei während des Betriebs nicht. Prüfen Sie bei unklarer SMTP-Übergabe vor jedem erneuten Versand den tatsächlichen Status.

Für neue Anmeldungen müssen die Kurse geöffnet, öffentliche Adresse und SMTP eingerichtet sowie die Datenschutzerklärung veröffentlicht sein. Die letzten erfolgreichen Prüfungen für Betriebsbereitschaft, Zahlungen, Benachrichtigungen und Versand dürfen höchstens zehn Minuten zurückliegen. Zeitstempel in der Zukunft sind ungültig. Auch über zehn Minuten alte fällige oder fehlerhafte Kursnachrichten verhindern neue Anmeldungen.

Die Website prüft diese Bedingungen beim Anzeigen und vor der Reservierung. Änderungen am Datenschutzhinweis erfordern eine neue Einwilligung. Nach Behebung der Störung läuft die Anmeldung im geöffneten Modus automatisch weiter. Wählen Sie **Pausiert**, wenn Sie den Zeitpunkt selbst bestimmen möchten. Bestehende Bestätigungen, Abrechnung und Wiederherstellung bleiben möglich.

| Aufgabe | Obergrenze je Durchlauf |
| --- | --- |
| Zahlungen | 20 fällige Einträge, nach 60 Sekunden keine neuen Abfragen |
| Benachrichtigungen | 100 Empfänger, Fortsetzung ab dem gespeicherten Stand |
| Kursnachrichten | 200 Aufträge, zwei gleichzeitig, neue Gruppen bis 90 Sekunden, Reservierung für zwei Minuten |
| Formularnachrichten | 20 Aufträge, neue Arbeiten bis 30 Sekunden, auch ohne Kurse |

Diese Werte garantieren keine Zustellrate. Testen Sie langsame Zustellungen und Wiederanlauf unter erwarteter Last auf einem isolierten System. Beobachten Sie Alter und Abbau des Rückstands.

## Formularversand

Kontakt-, Mitglieds- und eigene Formulare speichern je Nachricht und Empfänger einen Versandauftrag zusammen mit dem Eingang. Ohne eingerichtete Benachrichtigung wird nur der Eingang gespeichert. Die Website startet nach dem Speichern einen ersten Versuch. Der Hintergrunddienst übernimmt offene Vorgänge.

Prüfen Sie unter `/manage/deliveries` mit Einstellungsrechten die gespeicherte Einsendung. Eine positive SMTP-Antwort bestätigt die Übergabe an den Mailserver. Eindeutige Fehler erlauben insgesamt bis zu fünf Versuche mit wachsendem Abstand. Fehlende Konfiguration oder ungültige Adressen führen zum Überspringen. Klären Sie ungewisse Ergebnisse vor einer manuellen Wiederholung beim Anbieter. Korrigieren Sie ungültige Ziele gesondert. Nach erfolgreicher Übergabe wird der Nachrichtentext aus der Warteschlange entfernt. Das Löschen der Einsendung entfernt auch deren Aufträge.

## Wartung

Testen Sie die [Wiederherstellung](DEPLOYMENT.md#wiederherstellung) regelmäßig getrennt vom Echtbetrieb. Prüfen Sie vor der Wiederaufnahme des Versands bereits erfolgte externe Aktionen. Dokumentieren Sie Ausnahmen und Zuständigkeiten. Prüfen Sie bei Änderungen am Versand, an Anbietern oder Sicherungsfristen auch Aufbewahrung und [Fehlerverfahren](TROUBLESHOOTING.md).
