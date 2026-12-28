# Cashloop ausprobieren

[Interaktiver Entwurf](cashloop.html) · Die einzelne Datei lokal im Browser öffnen. Alles läuft mit fiktiven Daten aus 2025. Zurücksetzen durch Neuladen. Kein Server, keine externen Dienste und keine dauerhafte Speicherung. Die zweite Navigationszeile macht die zu prüfenden Entwürfe direkt erreichbar.

| Schritt | Klickweg und Prüffrage |
| --- | --- |
| 01 · Überblick und Replay | „Replay“ öffnen und zwischen Monat und Jahr wechseln. Die vier Karten unterstützen Klick, Wischen und Pfeiltasten. In der Mailvorschau sind Beträge standardmäßig verborgen. |
| 02 · Widgets und Chat | In „Chat“ zuerst „Alle Lieferanten im Dezember“, dann „Nur Büro“ und „Auf die Startseite“ wählen. Im Formular die 95 € prüfen. Widget benennen, Zeitbezug festlegen und speichern. Auf der Startseite kann man eigene Widgets bearbeiten, verschieben und entfernen. |
| 03 · Statistik und Einkäufe | In „Analyse“ Grafik, Gruppierung und Buchungen vergleichen. „Einkäufe“ zeigt getrennt, welche Mehrkosten aus Menge und Preis stammen. Der Beispielbon erklärt 43 € von 468 €. |
| 04 · Kassenzettel | Eine Position wählen, das Codewort ändern und „Alle Treffer öffnen“ antippen. Der erste Artikel kostet in den beiden erfassten Monaten zusammen 33 €. |
| 05 · Gewerbe | Auf „Gewerbe“ die Rücklage von 30 auf 40 Prozent ändern und übernehmen. Von 1.149 € bleiben 459,60 € reserviert, davon sind bereits 200 € im Beispiel zurückgelegt. Der Umsatz bleibt unverändert. |
| 06 · Prognose | „Vorsichtig“ wählen, Puffer ändern und einen Wunsch vorziehen. Die durchgezogene Linie zeigt den Verlauf mit Käufen. Die gestrichelte Vergleichslinie bleibt von der Reihenfolge unabhängig. |
| 07 · Dokumente | Den Dokumenttyp „Eingangsrechnung“ wählen. Die Rechnung von Papierwerk zuordnen und die zugrunde liegende Zahlung öffnen. [Konventionen für Paperless](../docs/paperless.md). |
| 08 · Profile | Auf den Profilbuchstaben tippen. Verbindung, Einladung und E-Mail-Zeitplan simulieren. Über „Profil wechseln“ das zweite Beispielkonto öffnen. Die Trennung im Browser illustriert die Bedienung und bietet keinen Zugriffsschutz. |
| 09 · iPhone | Unter „iPhone“ Kurzbefehl oder Share Extension und einen Dateityp auswählen. In der Telefonansicht die Übernahme antippen und die Rückmeldung im Eingang ansehen. Zusätzlich enthält das [Swift-Paket](ios/Package.swift) native Ansichten für die Importstrecke. |

## Was die Vorschau vereinfacht

- Die Demo bündelt Buchungen pro Gegenpartei und Monat. Der Betragsfilter wirkt auf diese Summen. Die Werte der beiden Beispielbons bilden einen Ausschnitt. Die App hat noch keine OCR, keine realen Importe und keinen Zugriff auf Paperless.
- Die Abfrage hat pro Filterfeld einen Wert. Der lokale Chat erkennt Beispielsätze und Stichwörter. Er hat keinen Modellzugriff. Verbindungen, Anmeldung, Einladungen und Versand sind simuliert.
- Die Prognose startet mit einem eigenen liquiden Betrag von 2.500 €. Von ihm gehen der Puffer und der höhere Betrag aus Rücklagenziel und bereits reserviertem Betrag ab. Den monatlichen Zuwachs liefern der Durchschnitt oder der drittschwächste Monat der fiktiven Historie nach Rücklage. Daten für eine echte Prognose werden nicht abgerufen.

## iPhone und Teilen

Für den ersten Importversuch ist eine Webapp mit einem einmalig eingerichteten [Kurzbefehl im Teilen-Menü](https://support.apple.com/en-gb/guide/shortcuts/apd163eb9f95/9.0/ios/26) vorgesehen. Die Aktion [Inhalte von URL abrufen](https://support.apple.com/de-at/guide/shortcuts/apd58d46713f/ios) kann Dateien an den späteren Upload-Endpunkt übermitteln. Die Oberfläche allein kann sich unter iOS derzeit [nicht als Web Share Target registrieren](https://bugs.webkit.org/show_bug.cgi?id=194593).

Für den eigenen App-Eintrag ist eine [Share Extension in einer iOS-App](https://developer.apple.com/library/archive/documentation/General/Conceptual/ExtensibilityPG/ExtensionCreation.html) vorgesehen. Das [SwiftUI-Modul](ios/Sources/CashloopViews/ImportPreview.swift) bildet die Ansichten für Übergabe, Eingang, Belegpositionen, Codewort und XLSX-Status mit Beispieldateien ab. In Xcode das Paket öffnen und die Vorschau von CashloopImportPreview wählen. Das Paket enthält weder eine installierbare App noch ein registriertes Extension-Target. Auf dem Gerät steht der Test mit Fotos, Dateien und dem tatsächlichen Finanzguru-Export aus.

## Reproduzierbare Tests

Die [Klicktests](tests/flows.cjs) verwenden Node.js, Playwright Core und ein lokal installiertes Chrome. Sie prüfen vier Breiten, die zentralen Abläufe sowie ausbleibende externe Anfragen. Ab dem Projektstamm in einer POSIX-Shell ausführen.

```sh
testdir=$(mktemp -d)
npm install --prefix "$testdir" playwright-core@1.66.1
NODE_PATH="$testdir/node_modules" node design/tests/flows.cjs
swift build --package-path design/ios
```

Der letzte Befehl baut das Ansichtsmodul mit dem SDK des Hosts. Für einen iPhone-Test sind Xcode und das iOS-SDK erforderlich.
