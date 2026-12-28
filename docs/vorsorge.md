# Vorsorge und Versicherungen

1. Im eigenen Konto **Planung → Vorsorge → Vertrag anlegen** öffnen. Das gemeinsame Demo-Profil nur für fiktive Unterlagen verwenden.
2. Pro Vertrag die Police, Bedingungen, aktuelle Standmitteilung und Nachträge zusammen auswählen. Irrelevante Daten vor dem Upload schwärzen. Vertragsart wählen und speichern. Unter dem Dateinamen lassen sich die erkannten Seiten prüfen. Originale separat aufbewahren.
3. Für eine Analyse im Cluster zuerst [Cashloop mit ChatGPT verbinden](mcp.md). Bei einer bestehenden Verbindung die Werkzeugliste in ChatGPT aktualisieren. Im Vertrag **Für ChatGPT freigeben** wählen. Den angezeigten Auftrag in einen Chat mit der Cashloop-Verbindung kopieren. Der Code gilt für diesen Nutzer und diesen Vertrag 15 Minuten. ChatGPT liest die Seiten mit `vorsorge_lesen` und schickt mit `vorsorge_vorschlagen` einen Prüfbericht zurück. **Ergebnis laden** oder den Vertrag erneut öffnen. Bei einer zugelassenen lokalen Installation mit aktiver Abo-Verbindung ist auch **Mit ChatGPT analysieren** verfügbar.
4. Die Fundstellen, aktuellen Werte, Vertragsbedingungen und Laufzeiten am Original prüfen. Einzelne Werte per Schaltfläche übernehmen oder manuell eintragen. Das Kontrollkästchen bestätigen und **Speichern und auswerten** wählen. Bei neuen Unterlagen oder einem neuen Bericht wird die Simulation bis zur Prüfung pausiert.

## Was Cashloop berechnet

- **Berufsunfähigkeit** summiert bestätigte volle Monatsrenten, wenn Eintrittstag, Versicherungsbeginn und Schutzende zusammenpassen und ein erfasstes Leistungsende noch nicht verstrichen ist. Datumsgrenzen gelten einschließlich. Die Lücke ist der eingegebene Bedarf abzüglich dieser Renten, mindestens null. Für die Überbrückung wird der volle Bedarf mit den angenommenen Monaten ohne Leistung multipliziert. Steuer, Krankenversicherung, Anrechnung, Karenzzeit, Leistungsausschlüsse und tatsächliche Anerkennung sind individuell zu prüfen.
- **Renten** zeigen garantierte und prognostizierte Monatsbeträge sowie eine mögliche Kapitaloption separat. Die Angaben aus dem Vertrag gelten mit den dort genannten Voraussetzungen.
- **Fonds** rechnen vom angegebenen Stand mit einer konstanten effektiven Jahresrendite nach Kosten, monatlicher Verzinsung und Einzahlung am Monatsende. Nur den tatsächlich angelegten Sparanteil verwenden. Eine leere Sparrate bleibt unbekannt. Für einen ruhenden Fonds 0 eintragen.

## Daten und Grenzen

Cashloop verarbeitet PDF, Foto oder UTF-8-Text auf dem Server. Pro Vertrag sind 20 Dokumente mit jeweils bis zu 16 MB und zusammen rund 700 KB Text möglich. Bis zu 250 PDF-Seiten je Datei, davon bis zu 12 Seiten mit wenig Text per OCR. Teilweise gescannte Dokumente und Tabellen besonders prüfen. Für die direkte lokale KI-Auswertung gilt eine Grenze von 150 KB Text.

Cashloop speichert Vertragswerte, Notizen, Text und Prüfbericht verschlüsselt in SQLite. Der Schlüssel liegt auf demselben Volume. Das Original wird verworfen. Bei einer KI-Freigabe erhält ChatGPT den Dokumenttext. Der Code endet nach einem erfolgreichen Vorschlag, beim Speichern, Widerrufen oder Löschen und spätestens nach 15 Minuten. Ein Widerruf entfernt bereits übermittelte Daten nicht aus ChatGPT. Löschen entfernt die Akte aus der aktiven Datenbank. Vorhandene Backups können frühere Stände enthalten.

Die Prüfung kontrolliert, ob zitierter Text und vorgeschlagene Zahlen in der erkannten Quelle vorkommen. Eine inhaltliche Fehlinterpretation bleibt möglich. Eine KI-Einschätzung ist keine Leistungszusage.
