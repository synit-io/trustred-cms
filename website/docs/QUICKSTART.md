# Ihre erste Website mit TrustRed

**Wer kümmert sich um Aktualisierungen und Sicherungen?** Wenn das in Ihrem Team niemand übernehmen kann, schicken Sie unsere [Musteranfrage](#musteranfrage) an einen Hostinganbieter. Sie können das erste Administratorkonto selbst erstellen und die Website anschließend im Browser pflegen.

Wenn Ihr Team den Server betreuen kann, nutzen Sie den Installationsassistenten. Sie füllen zwei Felder aus und kopieren das Ergebnis bei der Bestellung in das Startfeld des Servers. Beim ersten Start installiert der Server Docker, die Website, den Hintergrunddienst und die automatische HTTPS-Verschlüsselung.

Diese Anleitung gilt für **neue Websites**. Verwenden Sie eine freie Adresse wie `neu.example.org`, damit Ihre bisherige Seite erreichbar bleibt. Für bestehende Installationen folgen Sie der [Anleitung zur Aktualisierung](DEPLOYMENT.md#aktualisierungen).

## Anbieter wählen

| Ihre Situation | Eine mögliche Lösung |
| --- | --- |
| Niemand betreut einen Server. | Fragen Sie nach einem betreuten Docker-Server mit festem Preis für Unterstützung und Wiederherstellung. |
| Sie betreuen einen kleinen virtuellen Server selbst. | [Hetzner Cloud](https://docs.hetzner.com/cloud/servers/getting-started/creating-a-server/) in [Deutschland oder Finnland](https://docs.hetzner.com/cloud/general/locations/) bietet das unten beschriebene Feld **Cloud config**. |
| Sie bevorzugen einen anderen EU-Standort. | Prüfen Sie beispielsweise [Scaleway Instances](https://www.scaleway.com/en/docs/instances/how-to/use-cloud-init/) in [Paris oder Warschau](https://www.scaleway.com/en/docs/vpc/concepts/). Der Server muss beim ersten Start ein Skript ausführen können. |
| Ihr IT-Team nutzt bereits Docker. | Geben Sie die [manuelle Anleitung](DEPLOYMENT.md) weiter. Ein vorhandener HTTPS-Dienst kann weiterlaufen. |

Die Beispiele sind unabhängig und unbezahlt. Vergleichen Sie die Gesamtkosten für Server, öffentliche Adresse, Datenverkehr, Sicherungen und Unterstützung. Klären Sie für Website, Sicherungen und E-Mail jeweils, wo Daten verarbeitet werden und wer darauf zugreifen kann.

### Musteranfrage

> Bitte schicken Sie uns ein Angebot für den Betrieb von TrustRed CMS auf einem Linux-Server mit x86-64 in der EU. Website und Hintergrunddienst laufen mit Docker Compose und teilen sich eine dauerhaft gespeicherte lokale SQLite-Datenbank. Auch hochgeladene Dateien müssen erhalten bleiben.
>
> Bitte berücksichtigen Sie HTTPS, Sicherheitsupdates, Überwachung, verschlüsselte externe Sicherungen und eine getestete Wiederherstellung. Wer kümmert sich um Ausfälle und CMS-Aktualisierungen? Können wir Datenbank, Medien und Konfiguration bei einem Wechsel mitnehmen?

Der Dienst muss durchlaufen. Ungeeignet sind Angebote, die bei Inaktivität pausieren, bei Neustarts Dateien löschen oder mehrere Kopien mit getrennten Festplatten starten.

## 1. Installation vorbereiten

Halten Sie die Zugänge zu Ihrem Domainanbieter und Ihrem Serveranbieter sowie einen Passwortmanager bereit. Arbeiten Sie am besten an einem Computer.

1. [Laden Sie den Assistenten herunter](../download.md). Sie benötigen kein Konto bei GitHub. Falls der Browser die Datei blockiert, entpacken Sie das [ZIP-Archiv](https://synit-io.github.io/trustred-cms/Start-TrustRed.zip). Laden Sie die Datei für jede neue Website erneut herunter.
2. Öffnen Sie **Start-TrustRed.html** in einem aktuellen Browser. Die Datei funktioniert offline. Geben Sie die freie Adresse ohne `https://` ein. Wählen Sie für Deutschland **Europe/Berlin**.
3. Klicken Sie auf **Installation vorbereiten**. Sichern Sie den privaten **Setup-Token** sofort im Passwortmanager und lassen Sie den Tab geöffnet. Bei jeder Vorbereitung entstehen ein neuer Code und passende Anweisungen. Nur dieses Paar funktioniert zusammen.

## 2. Server erstellen

Ein virtueller Server (VPS) ist ein gemieteter Computer, der auch dann erreichbar bleibt, wenn Sie Ihren eigenen ausschalten.

- **Standort** – Wählen Sie den vereinbarten Standort in der EU.
- **System** – Ubuntu 24.04 LTS mit x86-64 (AMD64). Arm wird nicht unterstützt.
- **Größe** – Für eine kleine Website sind zwei virtuelle Prozessoren, 4 GB Arbeitsspeicher und 40 GB SSD-Speicher ein Ausgangspunkt. Planen Sie Platz für Bilder und Videos ein und prüfen Sie die Auslastung nach dem Start.
- **Netzwerk** – Wählen Sie eine öffentliche IPv4-Adresse. Erlauben Sie Webzugriffe über die TCP-Ports 80 und 443. Klären Sie vor der Bestellung, wie der SSH-Zugang auf die Adresse des Betreibers beschränkt wird.
- **Sicherung** – Aktivieren Sie Sicherungen und vereinbaren Sie zusätzlich eine Kopie außerhalb des Servers.

Wählen Sie **Serveranweisungen kopieren**. Fügen Sie den gesamten Text ab `#!/bin/bash` bei Hetzner unter **Cloud config** ein. Bei anderen Anbietern heißt das Feld oft **cloud-init user data**. **Geben Sie dort niemals den privaten Code ein.** Fehlt das Feld, fragen Sie vor der Bestellung nach.

Prüfen Sie die laufenden Kosten und erstellen Sie den Server einmal. Die Installation beginnt beim [ersten Start](https://docs.cloud-init.io/en/latest/explanation/format/user-data-script.html). Für einen bereits vorhandenen leeren Server kann Ihr IT-Team die [Anweisungen als Datei](DEPLOYMENT.md#installationsassistent) verwenden. Wählen Sie genau einen Weg.

## 3. Internetadresse verbinden

Kopieren Sie die öffentliche IPv4-Adresse des Servers. Öffnen Sie bei Ihrem Domainanbieter die DNS-Einstellungen. DNS teilt dem Browser mit, wo Ihre Website zu finden ist. Für `neu.example.org` unter `example.org` brauchen Sie folgenden Eintrag.

| Typ | Name | Wert | Gültigkeitsdauer |
| --- | --- | --- | --- |
| A | `neu` | Öffentliche IPv4-Adresse Ihres Servers | Standard |

Manche Anbieter erwarten den vollständigen Namen. Verwenden Sie Ihre eigene Adresse ohne zusätzlichen Proxy. Lassen Sie Einträge für E-Mail und die bisherige Website unverändert. Lassen Sie vorhandene A-, AAAA- oder CNAME-Einträge für denselben Namen vor Änderungen prüfen.

## 4. Konto einrichten

Wählen Sie **Einrichtung öffnen**. Die Adresse sollte etwa `https://neu.example.org/setup` lauten. DNS und das erste [HTTPS-Zertifikat](https://caddyserver.com/docs/automatic-https) brauchen manchmal Zeit. **Brechen Sie bei einer Sicherheitswarnung ab. Geben Sie keinen Code ein.**

1. Tragen Sie Name, E-Mail, ein neues Passwort mit mindestens zwölf Zeichen und den gespeicherten Setup-Token ein. Das Passwort muss sich vom Code unterscheiden.
2. Vervollständigen Sie die Angaben zu Organisation, Kontakt und E-Mail. Prüfen Sie den Empfang einer Testnachricht, bevor Sie sich auf Passwortwiederherstellung oder Formularmeldungen verlassen.
3. Speichern Sie `/manage` als Lesezeichen und melden Sie sich ab und wieder an. Prüfen Sie in einem privaten Browserfenster eine öffentliche Seite und ein Bild.

Prüfen Sie vor der Bekanntgabe den Hintergrunddienst, testen Sie eine Wiederherstellung auf einem getrennten Server und klären Sie die Zuständigkeit für Aktualisierungen. [Kursanmeldungen](COURSES.md) sind anfangs deaktiviert.

## Wenn etwas nicht klappt

- **Falsche Seite oder keine Verbindung** – Prüfen Sie Schreibweise, IPv4-Adresse, DNS-Einträge und Ports 80 und 443. Bestellen Sie während der Wartezeit keinen weiteren Server.
- **Code abgelehnt oder verloren** – Verwenden Sie den passenden Code. Gibt es bereits ein Konto, öffnen Sie `/manage/login`. Andernfalls kann der Betreiber den [Prüfwert ersetzen](DEPLOYMENT.md#installationsassistent).
- **Weitere Probleme** – Nennen Sie Ihrem Betreiber nur Domain, Zeitpunkt und sichtbare Fehlermeldung. Halten Sie Passwörter, Codes, Konfigurationsdateien und Sicherungen geheim.
