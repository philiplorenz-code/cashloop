# Cashloop am iPhone · Review und Umsetzungsplan

Stand 23. Dezember 2026. Ziel ist ein kurzer Weg vom Monatswert bis zur geklärten Buchung. Die zweite Kernaufgabe ist das Prüfen eines Einkaufs direkt nach dem Teilen eines Bons. Die bestehende Webapp, ihre Berechnung und die fünf Hauptziele bleiben erhalten.

## Ausgangslage

Zwei getrennte Prüfungen mit Impeccable (Critique und Craft Floor), Playwright, WebKit und Chromium. Grundlage sind synthetische Buchungen, Belege und lange Namen. Die vorhandenen 870 Layoutfälle bestanden bereits vor dem Umbau. Sie prüften Seitenbreite und Überschneidungen, übersahen aber zerrissene Beträge, verlorene Positionen und unnötige Schritte. Das ist eine Expertenprüfung ohne Nutzertest am physischen iPhone.

## Reihenfolge und Abnahme

| Priorität | Beobachtung | Änderung | Woran wir Erfolg erkennen |
| --- | --- | --- | --- |
| 1 | „Buchungen“ wechselt von Analyse zu Mehr | Grafik und Liste teilen eine Abfrage und einen Hauptreiter | Beide Modi zeigen Analyse als aktiv. Der ausgewählte Modus ist auch für Screenreader erkennbar. Zurück stellt den vorherigen Modus wieder her. |
| 1 | „Zur Analyse“ und Speichern schicken auch aus Kontakten oder Daueraufträgen zur Grafik | Den tatsächlichen Rückweg merken | Die Ursprungsliste, ihr Filter, aufgeklappte Gruppen und die Scrollposition kommen zurück. Auf dem Gerät bleiben nur flüchtige Navigationsdaten. |
| 1 | Auf 320 px steht ein Teil des Eurobetrags in der nächsten Zeile | Kennzahlen auf engem Raum untereinander mit rechtsbündigen Werten setzen | Der Test prüft jede Betragszeile separat. |
| 1 | Tab verlässt das offene Menü und der Fokus landet dahinter | Menü beim Verlassen schließen | Tab und Escape führen zu einem sichtbaren Fokus. |
| 1 | Nach „Weitere Filter“ liegt „Anwenden“ auf 390 px erst bei etwa 1196 px | Zeitraum, Kategorie, Zahlungsart, Bank und Konto zuerst. Weitere Kriterien aufklappbar, Abschluss unten erreichbar | Auch bei geöffneten Zusatzfeldern lässt sich anwenden. Kein Feld verschwindet dauerhaft hinter der Leiste. |
| 2 | Filter, Widget und Titel erscheinen mehrfach | Eine Abfrage mit Gruppierung, Chat und einer Speicheraktion. Widget auf der Startseite bei der Anpassung platzieren | Aktionen sind vor der langen Liste erreichbar. Die Vorschau zeigt Betrag und Anzahl. |
| 2 | Lange Kontonamen verdrängen Datum und Kategorie. Nur der Name öffnet die Buchung | Eine durchgehend antippbare Zeile mit festem Betragsbereich. Kontodetails in der Buchung | Ein Tipp auf den Betrag öffnet das Detail. Abweichender Gehaltsmonat und echter Buchungstag bleiben unterscheidbar. |
| 2 | Der Eingang zeigt erst Regeln und Historie. Einkäufe wiederholt alle Bons | Upload und offene Bons im Eingang bündeln. Auswertung und Codewörter in Einkäufe, mit direktem Wechsel | Offene Bons stehen zuerst. Der Weg zum Bon bleibt auch ohne geprüfte Artikel sichtbar. |
| 2 | Korrigierter Bon erfordert Speichern und erneutes Öffnen | Kandidaten direkt nach Datum und Summe neu berechnen | Ungültige Zuordnungen verschwinden, gültige bleiben, neue Treffer sind vor dem Speichern wählbar. |
| 3 | Wechselnde Begriffe, knappe Touchflächen und mehrfach verlinkte Einstellungen | Rückblick einheitlich benennen, kurze deutsche Daten und klare Beschriftungen, größere Ziele | Wichtige Zeilen und Korrekturoptionen bieten mindestens 44 CSS-Pixel Höhe. |

## Prüffolge und Auslieferung

1. Überblick mit einem schmalen iPhone öffnen, Kategorie wählen, Buchung öffnen, zurückgehen. Anschließend Grafik, Liste und Browser-Zurück prüfen.
2. Bank und Konto eingrenzen, Zusatzfilter öffnen, anwenden. Widget aus der Analyse speichern. Chat mit dem gleichen Ausschnitt öffnen.
3. Foto in einer isolierten Instanz importieren, Summe und Tag korrigieren, zuordnen und Artikel prüfen. Wiederholte XLSX-Importe mit Testdaten ausführen.
4. Layoutmatrix mit langen Texten, Hoch- und Querformat, leerem und gefülltem Zustand prüfen. Bestehende Tests für Kontakte, Banken und Geldflüsse ergänzen. Keine privaten Daten in Screenshots oder Commits übernehmen.
5. Geprüftes Image über einen Pull Request nach main bringen. Auf dem Mac mini das bisherige Image für einen Rückwechsel behalten. Gesundheit und ausgelieferte Dateien über die lokale HTTPS-Adresse vergleichen.

## Ergebnis der Umsetzung

- Im Überblick ersetzt bis 600 px ein schmaler, nach Ausgaben gewichteter Balken den Ring. Die gleichen Farben verbinden ihn mit der Rangliste. Auf größeren Geräten bleibt der Ring erhalten.
- Die Trefferzahl steht direkt auf „Anwenden“. Auf kleinen Bildschirmen scrollen nur die Felder zwischen Titel und Aktionsleiste. Die Startseite bietet neue Widgets über „Startseite anpassen“ an. In der Analyse bleiben „Im Chat öffnen“ und „Als Widget speichern“ vor den Ergebnissen.
- Eingehende Bons werden an einer Stelle geprüft. Für die Artikelauswertung bleiben nur geprüfte Positionen relevant. Das bisherige Zeitfenster von drei Tagen vor oder nach dem Bon und der exakte Betrag gelten weiter.
- Beim ersten Entwurf überdeckte die Aktionsleiste Felder. Die überarbeitete Prüfung scrollt jedes Feld einzeln ins Sichtfeld und kontrolliert per Trefferprüfung, dass es bedienbar ist. Eine zweite Korrektur betraf zu kleine Kategoriezeilen am Tablet und umgebrochene Beträge beim Einblenden der Seitenleiste.
- Die Layoutmatrix umfasst 29 Ansichten bei 15 Fenstergrößen von 320 bis 1440 Pixeln in zwei Browser-Engines. Hinzu kommen interaktive Prüfungen von Menüfokus, Browser-Zurück, Scrollposition, Rückkehr zur offenen Dauerauftragsgruppe, Weitergabe der Auswahl an Chat und Widget sowie der Bonzuordnung. Eine echte iOS-Bildschirmtastatur und VoiceOver waren nicht Teil der Prüfung.

Die konkreten Bedienwege stehen im [Schnellstart](schnellstart.md). Die Testbefehle stehen im [Handbuch](handbuch.md#tests).

## iPhone-App · Abnahme auf dem 15 Pro

- Die App überlässt die Abstände zu Dynamic Island, Seitenrändern und Home-Indikator iOS. Die Webansicht verwendet die verbleibende Fläche in beiden Ausrichtungen.
- Die fünf Hauptziele bleiben unten erreichbar. Im Querformat stehen Symbol und Name nebeneinander. Auswahl und Tastaturfokus bleiben unterscheidbar.
- Die Anmeldung zeigt Server, Anmeldeaktion und Fehlermeldungen auch mit wenig Platz. Eingabefelder verwenden mindestens 16 Punkt, die primären Touchflächen mindestens 44 Punkt Höhe.
- Bei geöffneter Bildschirmtastatur weicht die untere Navigation den Eingabefeldern. Nach dem Schließen ist sie wieder sichtbar. Pinch-Zoom bleibt möglich.
- Im Eingang bleiben Dateiauswahl, lange Dateinamen, Import und die Kassenzettel ohne seitliches Scrollen erreichbar. Tests verwenden synthetische Daten.
