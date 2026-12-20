# Kurse verwalten

Bei einem Wechsel von der eigenständigen Anwendung beginnen Sie mit der [Datenübernahme](COURSES_MIGRATION.md). Für eine neue Website gilt die [Installationsanleitung](DEPLOYMENT.md). Trennen Sie Übungs- und Echtdaten und sichern Sie vor Aktualisierungen Datenbank und Medien.

## Anmeldung öffnen

1. Melden Sie sich als Organisations- oder Systemadministrator unter `/manage/login` an. Öffnen Sie `/manage/settings/courses`. Beginnen Sie mit **Pausiert**. Klären Sie vorher, ob eine Seite die Adresse `/kurse` belegt.
2. Veröffentlichen Sie die freigegebene Datenschutzerklärung direkt unter `/datenschutz`. Prüfen Sie Inhalt und rechtliche Verweise abgemeldet. Richten Sie die öffentliche HTTPS-Adresse und den Mailversand über SMTP ein. Prüfen Sie den tatsächlichen Empfang einer Testnachricht aus **Einstellungen**.
3. Starten Sie den passenden [Hintergrunddienst](DEPLOYMENT.md#hintergrunddienst). Prüfen Sie **Betriebsbereitschaft** und **Kommunikation**. Bei [Störungen](OPERATIONS.md) pausieren neue Anmeldungen automatisch.
4. Suchen Sie unter **Kurszugänge** ein bestehendes CMS-Konto über die E-Mail-Adresse. Vergeben Sie nur die nötigen Rechte. Leserechte erlauben die Listenansicht. Prüfende bearbeiten Anmeldungen, Kommunikation und Zahlungen. Die Kursadministration darf zusätzlich Kurse und Zugänge verwalten sowie unterbrochene Bestellungen untersuchen. Andere Rollen bleiben beim Entzug eines Kurszugangs erhalten. Prüfen Sie die Wirkung in einer zweiten Sitzung.
5. Bieten Sie im regulären Betrieb kostenlose Kurse an. Bei kostenpflichtigen Kursen können Preise sichtbar sein. Echte Bestellungen und Abbuchungen sind gesperrt. Nutzen Sie PayPal-Tests nur auf einem getrennten System.
6. Wählen Sie nach der Prüfung **Geöffnet**. Beim Pausieren bleiben Katalog, Bestätigungen, Versand und Wiederherstellung verfügbar. Vor dem Abschalten pausieren Sie zunächst und klären offene Vorgänge.

## Kurse veröffentlichen

Erstellen Sie unter **Kurse** einen Entwurf. Tragen Sie eine eindeutige Kurzadresse, Beschreibung, Ort, Beginn, Ende, Zeitzone, Plätze, Anmeldezeitraum und Wartelistenregel ein. Prüfen Sie Gebühren, Währung und Erinnerungsfrist.

Aktivieren Sie den Kurs. Prüfen Sie als Gast den Katalog unter `/kurse` und die Detailseite unter `/kurse/<slug>`. Zeigen Sie im Kursblock kommende oder ausgewählte Kurse an. Verknüpfen Sie bei Bedarf einen Termin mit dem Kurs. Ersetzen Sie alte Einbettungen und Links durch den Block oder direkte Verweise.

Die Aufnahme in Suchmaschinen ist optional. Prüfen Sie bei `TRUSTRED_INDEX_COURSES=true` die Sitemap. Private Links gehören nicht ins Menü. Prüfen Sie vor Änderungen oder Archivierung die betroffenen Anmeldungen und danach die vorgesehenen Nachrichten. Bewahren Sie den Verlauf auf.

## Anmeldungen prüfen

1. Teilnehmende geben ihre Daten und Einwilligung ohne CMS-Konto ab. Bei geänderten Preisen oder Datenschutzhinweisen müssen sie erneut prüfen und zustimmen. Eine Zahlung allein sichert keinen Platz.
2. Der Bestätigungslink führt zu einem ausdrücklichen Bestätigungsschritt. Bei Ablauf kann ein neuer Link angefordert werden. Der bisherige Link wird dadurch ungültig. Kopieren Sie auch keine Teile davon in Supportanfragen.
3. Filtern Sie **Anmeldungen** nach Kurs und Status. Prüfen Sie Bestätigung und Zahlungsnachweis. Halten Sie interne Notizen und Nachrichten an Teilnehmende getrennt. Prüfen Sie nach der Entscheidung den Verlauf.
4. Achten Sie unter **Warteliste** auf die Reihenfolge. Lassen Sie nur berechtigte Personen bei einem freien Platz nachrücken. Laden Sie bei gleichzeitigen Änderungen neu. Prüfen Sie Reihenfolge und Nachricht. Klären Sie bei Absagen mögliche Erstattungen gesondert.
5. Kontrollieren Sie unter **Kommunikation** Eingang, Entscheidung, Änderungen und Erinnerungen. Klären Sie bei ungewisser Zustellung zuerst den Empfang. Ein erneuter Versand ist keine neue Entscheidung.

## Abgleich und Export

Übernehmen Sie offene Fälle unter **Zahlungen** und **Zahlungsabgleich**, auch bei verspäteten Nachweisen. Folgen Sie dem [Prüfverfahren](API.md#zahlungsabgleich). Lassen Sie ungeklärte Fälle gesperrt. Vermerken Sie nur unkritische Nachweiskennungen.

Exportieren Sie nur berechtigte Daten mit dem vorgesehenen Kurs und Filter. Bewahren Sie Zeitpunkt, Bezug der Gesamtsummen auf den ganzen Kurs, Umgebung und Währung mit der CSV-Datei auf. Trennen Sie echte, simulierte, historische und unbekannte Zahlungen. Verwerfen Sie unvollständige Downloads. Schützen Sie Exporte wie die Anmeldedaten selbst.

Legen Sie vor der Bereinigung von Zahlungsdaten Zweck und Aufbewahrung fest. Bewahren Sie notwendige Angaben für laufende Anmeldungen, Bestätigungen und Prüfungen auf. Prüfen Sie die Fristen für Sicherungen getrennt.
