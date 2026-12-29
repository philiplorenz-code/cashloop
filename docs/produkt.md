# Cashloop · Produktentscheidungen

**Ziel** · Die Startseite erklärt, was sich verändert hat, wie sich Vermögen und Sparquote entwickeln und welche Ausgaben sich beeinflussen lassen. Jeder Wert führt zu seiner Berechnung. Die Reihenfolge unten beschreibt die Umsetzung. Sämtliche aufgeführten Funktionen gehören zum gewünschten Umfang.

## 1 · Anmeldung, persönliche Daten und Import

Eine Installation unterstützt mehrere Personen. Vorschlag für den Start ist eine Anmeldung auf Einladung mit eigenem, getrenntem Datenbestand je Person. Ein gemeinsamer Haushalt wäre eine spätere explizite Freigabe. Datenzugriff, Dateien, Cache, geplante Jobs, Suchindex, E-Mail, Paperless und OAuth-Verbindungen hängen am angemeldeten Konto. Tests müssen auch den Zugriff über kopierte Links ausschließen.

Die [iPhone-App mit Erweiterung](../ios/README.md) erscheint in der App-Reihe des Teilen-Menüs. Für die Webapp gibt es außerdem einen [Kurzbefehl](../shortcuts/README.md) in der Aktionsliste.

Web-Upload, Kurzbefehl und [iOS Share Extension](https://developer.apple.com/library/archive/documentation/General/Conceptual/ExtensibilityPG/Share.html) bedienen denselben Eingang. Die Extension ist ein kleines Zusatzmodul der iOS-App. Nach „Teilen → Cashloop“ prüft sie Dateityp und Zielkonto, übernimmt die Datei und meldet den Status. Die Erweiterung wartet auf die Bestätigung des Servers einschließlich der Bonerkennung. Fehlschläge bleiben im offenen Teilen-Fenster sichtbar und wiederholbar. Auf dem Gerät Fotos, Dateien, XLSX direkt aus Finanzguru und Netzabbrüche testen.

## 2 · Startseite mit Widgets und gemeinsamen Abfragen

**Überblick** ist die anpassbare Startseite. Reihenfolge, Größe und Sichtbarkeit der Widgets werden persönlich gespeichert. Eine globale Auswahl wirkt auf passende Widgets. Fest gespeicherte Filter tragen eine sichtbare Kennzeichnung. Bei einem Kundenfilter erscheint der Zahlungsfluss mit diesem Kunden. Ein „Vermögen dieses Kunden“ lässt sich daraus nicht ableiten.

**Analyse** öffnet die aktuellen Daten als Diagramm oder Tabelle. Das Formular kombiniert Zeitraum, privat oder geschäftlich, Konto, Rolle, Gegenpartei, Kategorie, Betrag, Codewort, Kennzahl und Gruppierung. Mehrere Werte im selben Feld werden per ODER verbunden, unterschiedliche Felder per UND. Relative Zeiträume wandern mit. Gespeicherte Auswertungen lassen sich als Widget ablegen und wieder bearbeiten.

**Chat** benutzt dieselbe Abfrage wie das Formular. Auf „Zeige die Ausgaben bei Lieferant Nord im letzten Quartal, gruppiert nach Monat“ folgt die Ergebnistabelle mit sichtbaren Filtern und Quellen. „Nur Büromaterial“ verfeinert sie. „Auf die Startseite“ zeigt eine Bestätigung mit Titel, Zeitraum und Vorschau. Die Anwendung validiert Felder und Rechte und berechnet die Zahlen. Die KI erhält keine frei ausführbare Datenbankanweisung. Ohne KI funktionieren Formular und Widgets weiter.

### ChatGPT-Abo als eigener Verbindungsschritt

Im Profil unter „Verbindungen → ChatGPT“ startet jede Person OAuth selbst und kann die Verbindung trennen. Keine manuelle Schlüsselpflege oder Nutzer-Tokens in Umgebungsvariablen. Anmeldung in Cashloop bleibt unabhängig. Vor Freigabe zeigen, welche Daten geteilt werden. Bei fehlender Berechtigung, Widerruf oder erreichtem Limit den Zustand erklären und keinen kostenpflichtigen Ersatz einschalten.

**Stand und Freigabe** · Der lokale OAuth-Ablauf und die Anfrage an die Responses API sind implementiert. Die Freigabe für die konkrete Installation muss separat geprüft werden. · Laut [OpenAI Quickstart](https://developers.openai.com/siwc/quickstart) benötigen KI-Anfragen neben der Identität eine Berechtigung für die Responses API und geeignete Konten. Private Clients sind nur ausgewählt zugelassen. Für die [offene bzw. lokale Variante](https://developers.openai.com/siwc/token-sharing-open-source) ist die konkrete Zulässigkeit zu prüfen. Der [dokumentierte direkte Ablauf](https://developers.openai.com/siwc/token-sharing-open-source/sign-in) verwendet eine lokale Rückleitung auf dem Gerät mit dem Browser. Das ist bei einem entfernten Backend ein eigener [Einrichtungsschritt](https://developers.openai.com/siwc/token-sharing-open-source/self-hosted-vms). Web und iPhone mit fiktiven Daten separat erproben. Kein Wechsel der Repo-Sichtbarkeit vorgesehen. Automatische Berichte und Sparhinweise funktionieren aus berechneten Werten ohne Chat-Zugriff.

## 3 · Einkäufe und Empfehlungen

Bon und Bankbuchung erklären einen einzigen Einkauf, unabhängig von der Importreihenfolge. Teilsummen, Pfand, Rabatte und offene Differenzen ausweisen. Produkte über bestätigte Namen, Mengen und Einheiten vergleichen. Persönliche Codewörter bündeln Varianten. Sensible Belege lokal oder auf eigenem Server erkennen und Klartexte vor externer Verarbeitung schützen, auch in Fragen und Protokollen.

Die Startseite priorisiert wenige Hinweise anhand von Euro-Auswirkung und Verlässlichkeit. Preiserhöhung, zusätzliche Menge, einmaliger Kauf und mutmaßliche Doppelabbuchung benötigen unterschiedliche Erklärungen. Prüfbar machen, aus welchen Buchungen der Hinweis stammt. Potenzielle und bereits eingetretene Einsparungen trennen.

## 4 · Nebengewerbe, Prognosen und Wünsche

Ausgaben und Einnahmen nach Kunden, Lieferanten und privater oder geschäftlicher Verwendung auswerten. Steuerrücklage mit frei gewähltem Satz oder Betrag als Planungsannahme ausweisen. Bereits reservierte Beträge und tatsächliche Zahlungen getrennt führen. Zuordnung zu einer Rücklage ist kein Verbrauch.

In der Analyse die kommenden Monate vorsichtig und erwartbar darstellen. Wiederkehrende Abbuchungen, Fälligkeiten, schwankende Geschäftseinnahmen, Rücklagen und Mindestpuffer offenlegen. Bei unzureichender Historie fehlende Annahmen anfragen. Wünsche mit Preis, Priorität, Termin und Folgekosten nacheinander einsetzen. Für jeden Wunsch den frühesten finanzierbaren Monat oder die verbleibende Lücke zeigen. Eine Simulation verändert weder Kontostand noch Buchungen.

[Paperless-ngx](paperless.md) ist als optionale, nur lesende Dokumentenquelle angebunden. Der Betrieb bleibt ohne eingerichtete Instanz möglich.

## 5 · Monats- und Jahresrückblicke und E-Mail

Der Monatsrückblick zeigt den größten Unterschied zum Vormonat, einen Einkaufstrend, die Sparquote und eine mögliche Aktion. Der Jahresrückblick zeigt den Verlauf, besondere Monate und wiederkehrende Veränderungen. Karten lassen sich antippen, wischen und per Tastatur wechseln. Jede Karte hat einen Weg zur passenden Analyse. Reduzierte Bewegung respektieren, Lücken markieren und sensible Inhalte ausblenden.

Im Profil je Person Versanddienst, verifizierte Zieladresse, Themen, Zeitplan, Zeitzone und Detailgrad verwalten. Erst nach Aktivierung versenden. Responsive HTML-Mail mit Textalternative, neutralem Betreff, Vorschau, Testversand und Abmeldung vorsehen. Standardmäßig keine Beträge oder Produktnamen im Postfach. Der Link öffnet den personalisierten Rückblick nach der Anmeldung. Pro Person, Zeitraum und Bericht höchstens eine reguläre Zustellung. Interaktion findet in der App statt.
