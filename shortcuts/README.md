# An Cashloop senden

Für ein eigenes Cashloop-Symbol in der App-Reihe und mehrere Dateien pro Import gibt es die [native iPhone-App](../ios/README.md).

Mit diesem Kurzbefehl gibst du **ein Bonfoto oder eine Finanzguru-XLSX** aus „Fotos“ oder „Dateien“ an Cashloop weiter. Eine native Cashloop-App ist dafür nicht nötig. Der Eintrag befindet sich in der Aktionsliste des iPhone-Teilen-Menüs. [Apple erklärt das Teilen mit Kurzbefehlen](https://support.apple.com/de-de/guide/shortcuts/apd163eb9f95/ios).

## 1. Verbindung prüfen

- Verbinde das iPhone mit dem Heimnetz und öffne Cashloop in Safari über die HTTPS-Adresse deines Servers. Für die Installation auf dem Mac ist das normalerweise `https://<rechnername>.local:8787`. Die Adresse `127.0.0.1` würde auf das iPhone selbst zeigen.
- Die Seite muss ohne Zertifikatswarnung laden. Für den [HTTPS-Zugang auf dem Mac](../deploy/macos/README.md) überträgst du einmalig die **öffentliche** Datei `Cashloop-Home.cer` vom eigenen Mac per AirDrop. Öffne das empfangene Profil und installiere es unter **Einstellungen → Allgemein → VPN und Geräteverwaltung**. Aktiviere anschließend unter **Allgemein → Info → Zertifikatsvertrauenseinstellungen** das Vertrauen für deine eigene „Cashloop Home CA“. [Apple-Anleitung zum Zertifikatsvertrauen](https://support.apple.com/de-de/102390)
- Melde dich mit dem Cashloop-Konto an, in dem die Dateien landen sollen. Öffne **Eingang → iPhone einrichten**. Lass diesen Tab während der Einrichtung geöffnet.

## 2. Den Kurzbefehl installieren

1. Tippe auf **Schlüssel erzeugen**. Die App zeigt den Upload-Schlüssel nur einmal an. Wenn du bereits einen Schlüssel hast, verwende diesen oder wähle bewusst **Schlüssel ersetzen**. Das Ersetzen sperrt den bisherigen Schlüssel auf allen Geräten.
2. Tippe auf **Server kopieren**, anschließend auf **Kurzbefehl laden**. Alternativ kannst du die [signierte Vorlage](../cashloop/static/An%20Cashloop%20senden.shortcut) aus dem Repository herunterladen. Bei einem Download in „Dateien“ öffne **Downloads → An Cashloop senden.shortcut**.
3. Im Dialog der App „Kurzbefehle“ fügst du den kopierten **Server mit Port** ein, zum Beispiel `mein-mac.local:8787`. Das Präfix `https://` und der Pfad sind bereits in der Vorlage enthalten.
4. Wechsle zurück zu Safari, tippe auf **Schlüssel kopieren** und füge ihn bei der zweiten Frage ein. Nur den Schlüssel eintragen, ohne „Bearer“. Bestätige das Hinzufügen des Kurzbefehls.
5. Falls die Fragen auf deiner iOS-Version ausbleiben, öffne in „Kurzbefehle“ die Karte **An Cashloop senden** über **…**. Trage in der ersten Aktion „Text“ den Server mit Port und in der zweiten den Upload-Schlüssel ein.

Der eingerichtete Kurzbefehl enthält den persönlichen Schlüssel in einer Textaktion. Wer ihn kennt, kann in deinem Namen Dateien hochladen. Er berechtigt weder zum Lesen von Buchungen noch zum Anmelden. Gib nur die leere Vorlage weiter. Bei aktivierter iCloud-Synchronisierung kann der konfigurierte Kurzbefehl auf weitere eigene Geräte gelangen. Zum Sperren in Cashloop unter **Eingang → iPhone einrichten → Schlüssel sperren** gehen.

## 3. Den ersten Import testen

1. Wähle in „Fotos“ ein einzelnes Bild eines Kassenzettels aus. Alternativ in „Dateien“ einen Finanzguru-Buchungsexport im XLSX-Format auswählen.
2. Tippe auf **Teilen**, scrolle zu den Aktionen und wähle **An Cashloop senden**. Wenn iOS nach dem Zugriff auf das lokale Netzwerk oder den Server fragt, prüfe die Adresse und erlaube den Zugriff für deinen Cashloop-Server.
3. Warte auf die Antwort „Cashloop – Datei angenommen“. Bei Bildern läuft die Texterkennung vor der Antwort. Lade anschließend den Cashloop-Tab neu und öffne **Eingang**.
4. Prüfe bei einem Bon Händler, Datum, Positionen, Summe und die passende Buchung. Tippe auf **Prüfen und speichern**. Bei XLSX steht der Import im Importverlauf. Ein erneuter Upload derselben Datei erzeugt keine zweite Buchung.

Pro Aufruf eine Datei bis 16 MiB. Unterstützt sind JPEG, PNG, HEIC, WebP und der Finanzguru-XLSX-Export mit EUR-Buchungen. PDF, ZIP und CSV werden nicht als Belege akzeptiert.

## Wenn etwas nicht klappt

| Problem | Lösung |
| --- | --- |
| Die Aktion fehlt im Teilen-Menü | Im Kurzbefehl unter „Details“ die Anzeige im Teilen-Menü aktivieren. Als Eingabe Bilder und Dateien zulassen. Ein Foto oder eine lokale Datei auswählen. |
| Der Aufruf direkt aus „Kurzbefehle“ meldet eine fehlende Datei | Den Kurzbefehl aus „Fotos“ oder „Dateien“ über **Teilen** starten. |
| Server nicht erreichbar oder Zertifikatsfehler | HTTPS-Adresse auf dem iPhone in Safari testen. Netzwerk, Mac-Anmeldung, Servername, Port und Zertifikatsvertrauen prüfen. Keine Zertifikatswarnung umgehen. |
| Upload-Schlüssel ungültig oder HTTP 401 | Zweite Textaktion prüfen. Nach einem Schlüsselwechsel den neuen Wert dort einsetzen. |
| HTTP 400 oder 413 | Eine einzelne unterstützte Datei bis 16 MiB freigeben. Den unveränderten Finanzguru-Export verwenden. |
| Die Datei fehlt im Eingang | Tab neu laden, das verwendete Konto prüfen und den Importverlauf bzw. die Liste der Kassenzettel ansehen. |

## Manueller Aufbau als Alternative

Erstelle einen neuen Kurzbefehl mit dem Namen „An Cashloop senden“. Aktiviere die Anzeige im Teilen-Menü für Bilder und Dateien. Verwende die Aktion **Inhalte von URL abrufen** mit den folgenden Einstellungen.

| Einstellung | Wert |
| --- | --- |
| URL | `https://<rechnername>:8787/api/share?format=text` |
| Methode | `POST` |
| Header `Authorization` | `Bearer <persönlicher Upload-Schlüssel>` mit genau einem Leerzeichen nach Bearer |
| Header `Content-Type` | `application/octet-stream` |
| Anfragetext | **Datei** mit der magischen Variable **Kurzbefehleingabe** |
| Nächste Aktion | **Ergebnis anzeigen** mit der Ausgabe von „Inhalte von URL abrufen“ |

Die Platzhalter einschließlich spitzer Klammern durch die eigenen Werte ersetzen. Der Server erwartet die unveränderten Dateibytes. Ohne `?format=text` liefert die API weiterhin JSON.

## Vorlage pflegen und prüfen

Die [Quelldatei](workflow.json) enthält zwei leere Textaktionen mit Einrichtungsfragen, die POST-Anfrage und die Ergebnisanzeige. Änderungen auf einem Mac mit `./shortcuts/build.sh` signieren und danach das Container-Image neu bauen. Das Skript nutzt Apples [Signaturwerkzeug](https://support.apple.com/en-gb/guide/shortcuts-mac/apd455c82f02/mac) im Modus „anyone“. Apple erhält die Vorlage zur Prüfung. Niemals eine konfigurierte Kopie signieren oder veröffentlichen.

Der [Browser-Test](../tests/flows.cjs) prüft in einem separaten Container den Download und bildet die [Anfrage der Vorlage](../tests/shortcut.cjs) mit Testdaten nach. Der letzte Schritt der Abnahme ist der Import auf einem echten iPhone mit den eigenen Verbindungsdaten.
