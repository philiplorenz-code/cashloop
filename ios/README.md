# Cashloop auf dem iPhone

Die iPhone-App zeigt die mobile Cashloop-Oberfläche in WebKit. Nach der Anmeldung landest du in der Übersicht. Über die untere Navigation erreichst du unter anderem Konten, Ausgaben und den Eingang. Die integrierte Share Extension nimmt Dateien aus dem Teilen-Menü entgegen. Für die App brauchst du eine Verbindung zu deinem HTTPS-Server.

## Installieren und anmelden

1. Öffne [Cashloop.xcodeproj](Cashloop.xcodeproj) in Xcode. Wähle für **Cashloop** und **Share** unter **Signing & Capabilities** dasselbe Team. Ist die Bundle-ID belegt, ändere im Projekt unter **Build Settings** den Wert `CASHLOOP_ID` auf eine eigene eindeutige ID. Beide Targets und der gemeinsame Schlüsselbund verwenden diesen Wert.
2. Wähle das Schema **Cashloop**, dein iPhone mit iOS 17 oder neuer und **Run**. Updates mit derselben Bundle-ID und demselben Team behalten die bereits eingerichtete Verbindung.
3. Melde dich mit deinem Cashloop-Benutzernamen und Passwort an. Die App verwendet den bisherigen Server oder die beim Build hinterlegte Adresse (`CASHLOOP_SERVER`). Fehlt beides, fragt sie beim ersten Start nach der HTTPS-Adresse. Unter dem Login kannst du den Server ändern. [Hinweise zu Heimnetz und Zertifikat](../shortcuts/README.md#1-verbindung-prüfen)

## Zugang für eine Neuinstallation sichern

1. Aktiviere auf dem iPhone unter **Einstellungen → dein Name → iCloud → Passwörter → Dieses iPhone synchronisieren** den [iCloud-Schlüsselbund](https://support.apple.com/de-de/109016). Unter iOS 17 heißt der Eintrag **Passwörter und Schlüsselbund**.
2. Melde dich bei Bedarf ab. Wähle **Anmelden und Zugang sichern** und bestätige nach der Anmeldung **Sichern**. Die App speichert eine Verbindung mit Server, Benutzername und Passwort im privaten Schlüsselbund der Haupt-App. Wiederhole das nach einem Passwortwechsel. Eine weitere Sicherung ersetzt die vorherige.
3. Prüfe vor dem Löschen, ob **Aus iCloud-Schlüsselbund ausfüllen** nach der Abmeldung funktioniert. Das prüft nur die lokale Kopie. Die App kann den Abschluss der Synchronisierung nicht bestätigen. Prüfe die Wiederherstellung möglichst auf einem zweiten Gerät und bewahre die Zugangsdaten zusätzlich sicher auf.
4. Installiere Cashloop mit demselben Apple Account, Team und derselben Bundle-ID neu. Ohne lokale Konfiguration übernimmt die App die gesicherte Serveradresse. Falls die Synchronisierung länger dauert, nutze **Server ändern → Gesicherte Serveradresse einsetzen → Cashloop öffnen**. Tippe auf **Aus iCloud-Schlüsselbund ausfüllen**, bestätige mit Face ID, Touch ID oder Gerätecode und wähle **Anmelden**.
5. Unter **Eingang → Import am iPhone** kannst du **Teilen aus Sicherung aktivieren**. Cashloop prüft den Schlüssel vor der Aktivierung. Die Sicherung enthält nur in der App erzeugte Schlüssel für dasselbe Konto und denselben Server. Neu erzeugte Schlüssel aktualisieren die passende Sicherung automatisch. Manuell eingefügte Schlüssel ohne bestätigte Kontozuordnung bleiben lokal.

**Server ändern → Sicherung löschen** entfernt die Sicherung auf den synchronisierten Geräten. Abmelden und lokales Deaktivieren lassen die Sicherung bestehen. Sitzungen, die App selbst und die Datenbank sind kein Teil dieser Sicherung. Buchungen, Belege und Einstellungen bleiben auf dem Server. Sichere den Server separat.

## Teilen einrichten

Öffne **Eingang → Import am iPhone** und tippe auf **Teilen aktivieren**. Die App legt den persönlichen Upload-Schlüssel im gemeinsamen [Geräteschlüsselbund](https://developer.apple.com/documentation/security/sharing-access-to-keychain-items-among-a-collection-of-apps) ab. Die Erweiterung erhält keinen Zugriff auf die Sitzung der Haupt-App. Bei einem bereits vorhandenen Schlüssel kannst du ihn eingeben oder bewusst ersetzen. **Schlüssel ersetzen** sperrt den bisherigen auch für andere Geräte und Kurzbefehle.

Bei älteren Servern prüft die App einen manuell eingegebenen Schlüssel mit einem leeren Upload. Das kann in den Servermetriken als abgelehnter Import erscheinen. Bei Heimnetz-Zugriff erlaube die lokale Netzwerkverbindung.

Öffne das Teilen-Menü für einen Bon oder Export. Über **Mehr → Bearbeiten** kannst du Cashloop zu den Favoriten hinzufügen. Ohne Xcode kannst du weiterhin den [Kurzbefehl in der Aktionsliste](../shortcuts/README.md) verwenden.

## Importieren

- **Finanzguru** → Buchungen als XLSX exportieren → **Teilen → Cashloop**. Verwende den unveränderten EUR-Export. Alternativ die gespeicherte Datei aus „Dateien“ teilen.
- **Fotos, Dateien oder Mail** → Bonfoto, Screenshot oder PDF-Anhang öffnen → **Teilen → Cashloop**. Teile den Anhang selbst. Ein Link zur Rechnung reicht nicht.
- Du kannst mehrere Dateien auswählen, bis 16 MiB je Datei. Bilder als JPEG, PNG, HEIC/HEIF oder WebP werden unverändert übertragen. Einseitige PDF-Bons werden auf dem iPhone als JPEG gerendert. Das Original-PDF bleibt bei dir. Mehrseitige oder gesperrte PDFs separat als einzelne Bons bereitstellen.
- Lass das Teilen-Fenster bis zur Bestätigung offen. Die Verarbeitung läuft nacheinander. **Erneut versuchen** wiederholt nur fehlgeschlagene Dateien. Ein Abbruch nimmt bestätigte Importe nicht zurück. Bei Verbindungsabbruch kann der Server die Datei bereits erhalten haben. Identische Dateien erkennt Cashloop wieder.
- Öffne **Cashloop → Eingang**. Ziehe die Seite bei Bedarf zum Aktualisieren nach unten. Prüfe bei Bons Händler, Positionen, Summe und zugeordnete Buchung. Im Importverlauf stehen die Finanzguru-Importe.

Das Teilen bleibt nach der Abmeldung aktiv. **Auf diesem iPhone deaktivieren** löscht die lokale Verbindung. **Schlüssel sperren** im Web-Eingang entzieht allen Kopien den Zugriff. Der Schlüssel erlaubt die Verbindungsprüfung und Uploads, aber keinen Abruf von Kontodaten. Die Erweiterung sendet ausschließlich an den eingerichteten HTTPS-Server und folgt keinen Weiterleitungen.

## Prüfen

`./ios/test.sh` auf dem Mac prüft die Aktivierungsregel, die Übergabe von Testdateien, Größen- und Formatgrenzen sowie PDF-Konvertierung. Mit Xcode baut das Skript die App für den Simulator und prüft, ob die Erweiterung enthalten ist. Mit den Command Line Tools erfolgt eine Typprüfung über Mac Catalyst.

Auf dem iPhone zusätzlich den direkten Export aus Finanzguru, mehrere Fotos, einen PDF-Bon aus Mail, einen abgebrochenen Upload mit Wiederholung und einen gesperrten Testschlüssel prüfen. Bei Heimnetzproblemen die [Netzwerkfreigabe](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy) der Cashloop-App kontrollieren.

### Geräteabnahme mit Testdaten

Eine eigens signierte Testinstallation mit separater Bundle-ID und Testkonto verwenden. Die produktive Installation bleibt unangetastet.

1. Einen Testbon teilen, dasselbe XLSX zweimal importieren und im Browser prüfen, dass genau ein zugeordneter Einkauf erscheint. Eine Position mit dem Codewort „Blau“ markieren und den Betrag in der lokalen Chatantwort mit der Analyse vergleichen.
2. Im Flugmodus eine weitere Datei teilen. Die Erweiterung muss den Fehler zeigen. Das Fenster offen lassen, die Verbindung herstellen und erneut senden. Nach dem Schließen des Fensters gibt es keine dauerhafte Warteschlange.
3. Den Zugang sichern und auf einem zweiten Testgerät mit demselben Apple Account, Team und Bundle-ID prüfen. Erst nach dieser Kontrolle die Testinstallation entfernen. Nach Neuinstallation die Verbindung und das Teilen wieder aktivieren. Buchungen, Belegbild und persönliche Einstellungen mit dem Server vergleichen.
4. Bei verzögerter Synchronisierung zunächst ohne gesicherten Zugang starten. Kein neues Konto und keine neue Sicherung anlegen. Sobald die Daten eintreffen, Server und Benutzer prüfen. Einen gesperrten Upload-Schlüssel darf die App nicht aktivieren.

Für die Abnahme Build, iOS-Version, Ergebnis und offene Schritte festhalten. Keine Zugangsdaten, echten Belege oder Bildschirmfotos persönlicher Daten aufnehmen.
