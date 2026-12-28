# Paperless-ngx mit Cashloop verbinden

Paperless bleibt das Archiv. Cashloop liest die freigegebenen Metadaten,
ordnet Dokumente zu Rechnungen oder Bankbuchungen zu und öffnet das Original
im Paperless-Frontend. Rechnungsdateien und OCR-Volltexte werden nicht in
Cashloop gespeichert. Die Verbindung nutzt die offizielle
[Paperless-REST-API](https://docs.paperless-ngx.com/api/) mit persönlichem Token.

## Einrichten

1. Stelle Paperless über eine HTTPS-Adresse bereit, die der Cashloop-Server
   erreichen kann. Nutze eine [aktuelle Paperless-Version](https://github.com/paperless-ngx/paperless-ngx/releases/latest).
2. Lege in Paperless ein Konto mit Leserechten für die benötigten Dokumente
   und Metadaten an. Erstelle für dieses Konto einen API-Token. Der
   Cashloop-Tag steuert die Anzeige. Zugriffsschutz erfolgt über
   [Benutzer- und Dokumentberechtigungen in Paperless](https://docs.paperless-ngx.com/usage/#permissions).
3. Trage in Cashloop unter **Profil → Paperless-ngx** die Serveradresse und den
   Token ein. Der Admin legt die Serveradresse fest. Weitere Cashloop-Nutzer
   verbinden ihren jeweiligen Paperless-Token.
4. Öffne **Eingang → Dokumente** und prüfe, ob die Beispieldokumente erscheinen.
   **Eingang → Automatisierungen** kann den Abruf manuell oder alle sechs
   Stunden prüfen.

## Tags und Felder

| In Paperless | Eintrag |
| --- | --- |
| Freigabe-Tag | `cashloop` genau so schreiben |
| Dokumenttyp | `Ausgangsrechnung`, `Gutschrift` oder `Eingangsrechnung` |
| Korrespondent | Kunde oder Lieferant laut Dokument |
| Dokumentdatum | Rechnungsdatum |
| Optionales benutzerdefiniertes Textfeld | `Rechnungsnummer`, identisch mit der Nummer im Lexware-Export |
| Bereich | Genau einer je freigegebenem Dokument, `cl-privat` oder `cl-gewerbe` |
| Unabhängige Merkmale | `cl-steuerrelevant` oder `cl-gemischt`. Persönliche Codewörter bleiben in Cashloop. |
| Weitere optionale Felder | Bruttobetrag, Währung und Fälligkeit für das Archiv. Cashloop übernimmt diese Werte aus dem Rechnungsimport. |

In **Gewerbe → Rechnungen abgleichen** öffnest du die Rechnung und bestätigst
Bankzahlungen und Belegzuordnung separat. Cashloop schlägt passende
Paperless-Belege anhand der Rechnungsnummer, des Titels oder einer Kombination
aus Geschäftspartner und Datum vor. Über den Beleglink öffnet sich das
Original in Paperless. Geänderte oder fehlende Berechtigungen werden im
Rechnungsabgleich als fehlender Beleg angezeigt.

Getestet mit der Paperless-ngx-Version 3.6.3. Der Test umfasst einen
freigegebenen Beleg, einen Beleg ohne Freigabe-Tag, ein benutzerdefiniertes
Rechnungsnummernfeld und paginierte Antworten.
