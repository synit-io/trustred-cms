# Fehler eingrenzen

Notieren Sie Zeitpunkt, betroffenen Ablauf, Commit und Prüfsumme des Images. Geben Sie keine Anmeldedaten, privaten Links, persönlichen Daten, Datenbanken oder vollständigen Konfigurationsdateien weiter.

## Zugang und Inhalte

| Problem | Prüfung und nächster Schritt |
| --- | --- |
| Anmeldung scheitert | Prüfen Sie Adresse, Konto und Rolle. Beachten Sie die Wartezeit. Nutzen Sie bei vergessenem Passwort die Wiederherstellung. Lassen Sie dauerhafte Zugriffssperren prüfen. |
| Einrichtungscode abgelehnt | Prüfen Sie, ob bereits ein Konto existiert. Verwenden Sie dann die Anmeldung. Sonst prüfen Sie Server und [Einrichtungscode](DEPLOYMENT.md#installationsassistent). |
| Speichern oder Hochladen scheitert | Lassen Sie den Tab geöffnet. Vergleichen Sie den aktuellen Stand in einem zweiten Tab und prüfen Sie die Mediathek vor einem weiteren Versuch. [Hilfe für die Redaktion](EDITORIAL.md) |
| Bild lässt sich nicht löschen | Prüfen Sie alle Verwendungen einschließlich geschützter Kursdaten. Lassen Sie veraltete Verweise durch eine berechtigte Person entfernen. Umgehen Sie die Sperre nicht. |
| Warnungen fehlen oder sind veraltet | Prüfen Sie Abrufzeit, Quelle und Gültigkeitsdauer direkt beim Anbieter. Eine fehlende Meldung bedeutet keine Entwarnung. |

## Kurse und E-Mail

| Problem | Prüfung und nächster Schritt |
| --- | --- |
| Kurse lassen sich nicht öffnen | Prüfen Sie unter **Betriebsbereitschaft** die Adresse `/kurse`, den Datenschutz, SMTP und alle Aufträge. Testen Sie abgemeldet. |
| Dienst aktiv, Anmeldung pausiert | Prüfen Sie Zeitstempel für Zahlungen, Benachrichtigungen und Versand, die älteste fällige Nachricht und die Systemzeit. Beobachten Sie nach der Korrektur zwei Durchläufe. |
| Zahlung unterbrochen | Übernehmen Sie den Fall und vergleichen Sie [Zahlungsnachweise](API.md#zahlungsabgleich). Veranlassen Sie keine zweite Abbuchung. Lassen Sie den Fall bis zur Klärung gesperrt. |
| Bestätigung fehlt | Prüfen Sie Kursnachrichten und SMTP-Verlauf. Fordern Sie für eine berechtigte offene Anmeldung einen Ersatzlink an. Geben Sie ihn nicht weiter. |
| Formulareingang ohne Nachricht | Prüfen Sie unter **Formularversand** jeden Empfänger und den SMTP-Verlauf. Wiederholen Sie nur nach geklärter Übergabe. |

## Ausfall nach einer Aktualisierung

Prüfen Sie `/health`, `/ready`, Speicherplatz, Zugriffsrechte, Migrationsprotokoll und die Prüfsummen beider Dienste. Stoppen Sie bei unklarem Datenstand weitere Schreibzugriffe. Folgen Sie dem [Wiederherstellungsverfahren](DEPLOYMENT.md#wiederherstellung). Prüfen Sie vor der Freigabe [Betriebszustand und Versand](OPERATIONS.md).
