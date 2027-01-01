# Cashloop-Handbuch

[Installation](#lokal-ausprobieren) · [Finanzcheck](#finanzcheck) · [Gehalt](#gehalt-und-monatliche-privatentnahme) · [Steuern](steuern.md) · [Kalender](#zahlungskalender-abonnieren) · [macOS](#auf-dem-mac-starten) · [Daten](#daten-verwenden) · [Tests](#tests)

## Lokal ausprobieren

Mit Docker und Compose im Projektordner starten.

```sh
git clone https://github.com/philiplorenz-code/cashloop.git
cd cashloop
docker compose up -d --build --wait
```

1. [Cashloop lokal öffnen](http://127.0.0.1:8787/) und das Verwaltungskonto einrichten, bevor andere Personen Zugriff erhalten.
2. Unter **Eingang** einen Finanzguru-Export hinzufügen oder unter **Konten** einen Wert von Hand anlegen. Externe Dienste sind optional.
3. Im Kontoeditor den Eigenanteil festlegen und unter **Planung → Finanzcheck** die Auswertung öffnen.

Der Go-Dienst liefert auch die Oberfläche aus. SQLite, Belege und der Schlüssel für Verbindungen liegen im Docker-Volume. Sichere sie gemeinsam und schütze die Sicherung. Vor mobilem Zugriff HTTPS einrichten. Die [Anleitung für macOS](#auf-dem-mac-starten) beschreibt eine Installation mit Colima.

### Container und Kubernetes

Der Workflow auf `main` testet die App und veröffentlicht das Image unter `ghcr.io/philiplorenz-code/cashloop-app:sha-<vollständige-Commit-ID>`. Der Build prüft den Digest nach dem Push. Für [Helm](../deploy/cashloop) den vollständigen Image-Verweis und die eigene HTTPS-Adresse setzen. Bei privater Registry ist ein Lesezugang nötig. Docker Compose baut das Image lokal aus dem Quellcode.

## Finanzcheck

<img align="right" src="finanzcheck-mobil.png" width="212" alt="Mobiler Finanzcheck mit Beispieldaten">

**Was bleibt übrig?** Sieh den letzten vollen Monat nach Buchungsdatum, vergleiche zwölf Monate und prüfe Gehaltsanteil, Fixkosten, Sparquote und Nebeneinkommen. Die Reichweite verwendet die in der Planung hinterlegte Liquidität und drei volle Monate privater Ausgaben.

**Was muss ich prüfen?** Hinweise führen zur betreffenden Ansicht. Dazu gehören fehlende Belege, überfällige Rechnungen, Steuerfristen, eine mögliche Deckungslücke, verspätetes Gehalt, steigende Fixkosten und eine zu hohe geplante Entnahme. Der Höchststand vergleicht bis zu zehn Jahre erfasster Monatswerte. Ergänzte Konten können ihn verändern.

**Wann meldet sich Cashloop?** Unter **Warnschwellen und Push** die Grenzen auswählen, Benachrichtigungen im Profil erlauben und Push auf jedem gewünschten Gerät aktivieren. Auf dem iPhone die HTTPS-Seite in Safari zum Home-Bildschirm hinzufügen und über das Symbol starten. Die installierbare Web-App und die Desktopansicht verwenden denselben Code.

Der Server prüft alle 15 Minuten und meldet neu aktive Hinweisarten gebündelt zwischen 8 und 21 Uhr Berliner Zeit. Auf dem Sperrbildschirm stehen keine Beträge. Die Zustellung setzt eine erreichbare Push-Infrastruktur voraus. Die Fristerinnerungen im Steuerbereich haben eigene Einstellungen.

<br clear="right">

## Vermögen

Unter **Konten → Vermögen** oder `/vermoegen` stehen die Monatsstände für 1, 3, 5 oder 10 Jahre. Unter **Konten → Kontenliste → Bearbeiten** für jedes Konto den eigenen Anteil festlegen. 100 % ist die Voreinstellung. Für ein reines Steuerkonto 0 % und als Zweck „Finanzamt“ eintragen. 50 % zählt bei einem Gemeinschaftskonto die Hälfte des Saldos. Die Zuordnung gilt für den gesamten Verlauf, auch für negative Salden. Änderungen berechnen die Historie neu. Kontenflüsse, Ausgaben, Einnahmen und Sparquote bleiben unverändert.

Der Verlauf verwendet die letzten bekannten Salden aus Finanzguru, die bei erfolgreichem Abruf täglich gespeicherten bunq-Salden und manuelle Werte einschließlich Schulden. Pro Konto und Tag ersetzt der letzte bunq-Abruf den vorherigen Stand und hat beim gleichen Kontoschlüssel Vorrang vor den Exportzeilen. Keine rückwirkenden bunq-Stände vor der ersten Beobachtung. Bei unterschiedlichen Referenzkonten Doppelungen prüfen. Depotwerte nur ergänzen, wenn der Kontosaldo sie noch nicht enthält. Die Depot-Simulation zählt nicht automatisch mit.

## Gehalt und monatliche Privatentnahme

Unter **Konten → Gehaltsentwicklung** oder `/gehalt` stehen die privaten Eingänge der Kategorien Gehalt, Lohn und Lohn / Gehalt nach Bankdatum, mit Vorjahresvergleich und Aufschlüsselung. Der Gehaltsplan verwendet weiterhin den Budgetmonat.

**Einkommen je Konto** zeigt alle externen Gutschriften einschließlich Erstattungen. Wähle das Konto und 2 bis 120 Monate Rückblick (Standard 12, fünf Jahre 60). Cashloop merkt sich die Auswahl beim Wechsel zu **Daueraufträgen** bis zum Neuladen. Wenn vorhanden, ist zunächst das erste Commerzbank-Konto ausgewählt.

Für die gestrichelte Prognose legt Cashloop eine Gerade durch die Monatssummen der abgeschlossenen Monate mit Buchungen. Der Trend ist die durchschnittliche Veränderung in Euro pro Kalendermonat entlang dieser Geraden. Monate ohne Buchungen bleiben Lücken, Monate mit ausschließlich Abgängen oder Umbuchungen zählen mit 0 € Einkommen. Ab zwei beobachteten Monaten zeigt Cashloop Schätzungen für den laufenden und die fünf folgenden Monate, mindestens 0 €. Einmalzahlungen und unvollständige Importe können den Trend verzerren.

**Planung → Gewerbe → Privatentnahme berechnen** verwendet zwölf abgeschlossene Monate. Prüfe die Zuordnung aller Kundeneingänge und gewerblichen Ausgaben, auch Rückzahlungen und Umsatzsteuer. Prüfe, dass Eigenüberträge als Umbuchung markiert sind. Fehlende Monate fließen mit null ein. Ein Vorschlag setzt Buchungen bis zum Beginn des Zeitraums, Kundeneingänge und die aktuelle Bestätigung voraus.

Für das Szenario gilt die kleinere der beiden durchschnittlichen Monatsmargen der letzten zwölf und drei Monate nach geschätzter Rücklage auf positive Monatssalden und zusätzlichen Kosten. Ein Drittel der heute nach Verpflichtungen und Sicherheitspuffer frei verfügbaren Mittel begrenzt den Monatsbetrag zusätzlich. Bei einem negativen Ergebnis bleibt es bei null. Diese vorsichtige Annahme für die kommenden drei Monate ersetzt keine [Liquiditätsplanung](https://www.ihk.de/hannover/hauptnavigation/gruendung-sicherung-nachfolge/unternehmenssicherung/liquiditaetsplanung-5281932). Der Rechner löst keine Zahlung aus.

## Steuern und Artikelabrechnung

Unter **Planung → Steuern** findest du die Aufgabenliste, den Quartalscheck, die lokale Prüfung von ADDISON-PDFs und die Kanzleikorrespondenz. Unter **Eingang → Rechnungen → Artikel abrechnen** lassen sich Veröffentlichungen aus Notion mit Lexware und bestätigten Zahlungseingängen abgleichen.

[Einrichtung, Download-Helfer, Grenzen des Steuerszenarios und Freigaben](steuern.md)

## Vorsorge und Rechnungen

Unter **Planung → Vorsorge** kannst du [Verträge prüfen und Szenarien rechnen](vorsorge.md). Der direkte Einstieg ist `/vorsorge`.

Unter **Eingang → Rechnungen** die Jahres-ZIPs für Belege und Konten aus Lexware Office auswählen. Erst das Bestätigen der Vorschau speichert alle ausgewählten Exporte gemeinsam. Ein erneuter Import ersetzt pro Jahr die enthaltenen Konten- und Eingangsbeleglisten. Die ZIP-Dateien selbst werden nicht in der Datenbank gespeichert.

- **Lexware Office** zeigt Nettoumsatz, Kosten und vorläufiges Betriebsergebnis nach Buchungsdatum. Wähle das Geschäftsjahr und klicke für einzelne Monate auf die Balken. Die Berechnung verwendet den SKR04-Jahreskontenexport (`Export_Konten_von_YYYY-01-01_bis_YYYY-12-31.csv`), Erträge der Klasse 4 abzüglich der Kosten aus 5 und 6. Anlagen und Konto 1370 sind separat ausgewiesen. Gegenkonten, Bankbewegungen und Belege werden nicht nochmals addiert. Die Auswertung ersetzt keinen Jahresabschluss.
- **Eingangsbelege** zeigt die Zeilen aus `Export_RE_von_YYYY0101_bis_YYYY1231.csv` einschließlich Gutschriften nach Belegdatum. Unter „Zu prüfen“ stehen noch ungeklärte Belege.
- **Bankabgleich** verwendet positive EUR-Ausgangsrechnungen aus `Export_RA_*.csv`. Nummer, Kundennummer und Jahr bestimmen die Zuordnung beim Aktualisieren. Bestätigte Bankverknüpfungen bleiben erhalten. Lexware-Bezahldatum und bestätigte Bankzahlungen werden getrennt angezeigt.

## Zahlungskalender abonnieren

1. Im angemeldeten Profil **Kalender → Steuertermine** öffnen. Aktiviere bei Bedarf die Einkommensteuer-Vorauszahlungen und wähle das Steuerjahr. Ein leeres Feld steht für einen Prüftermin. Eine ausdrücklich eingetragene Null unterdrückt den Termin nur für dieses Quartal. Ein individuelles Datum aus dem Bescheid hat Vorrang. Nach Änderungen speichern.
2. Unter **Kalender → Apple Kalender** die gewünschten Inhalte prüfen und **Privaten Link erstellen** wählen. Über **Link kopieren** die einmalig angezeigte Adresse übernehmen.
3. Auf dem iPhone in **Kalender → Kalender → Hinzufügen → Kalenderabonnement hinzufügen** die HTTPS-Adresse einfügen. Am Mac geht das über **Ablage → Neues Kalenderabonnement**. Bei Auswahl von iCloud genügt ein Abo für die verbundenen Geräte. [Apple-Anleitung](https://support.apple.com/de-de/102301)
4. Cashloop liefert ein schreibgeschütztes iCalendar-Abo über alle Konten. Es enthält vorgemerkte Buchungen, geschätzte Daueraufträge und den nächsten erkannten Gehaltseingang innerhalb von 30 Tagen sowie aktivierte künftige ESt-Termine bis Ende des fünften Folgejahres. Beträge und gebuchte Zahlungen der letzten 30 Tage sind optional. Apple bestimmt den Aktualisierungszeitpunkt. Für die Abfrage muss die HTTPS-Adresse für den Kalenderdienst erreichbar sein.

Jeder mit dem Link kann den Feed lesen. Keine Abo-URLs in Zugriffsprotokollen, Tickets oder Screenshots speichern. Bei Verlust **Link ersetzen** und erneut abonnieren. **Link widerrufen** sperrt weitere Abrufe. Bereits geladene Einträge können auf dem Gerät verbleiben, bis das Abo dort entfernt wird.

Die Orientierungstermine beruhen auf [§ 37 EStG](https://www.gesetze-im-internet.de/estg/__37.html) und [§ 108 AO](https://www.gesetze-im-internet.de/ao_1977/__108.html). Cashloop berücksichtigt Wochenenden und Pfingstmontag sowie optional Fronleichnam. Prüfe örtliche Sonderregeln und den aktuellen Vorauszahlungsbescheid. Diese Einträge sind unabhängig vom Bankabgleich und lösen keine Zahlungen aus.

## Auf dem Mac starten

Mit dem eigenen Colima-Profil bleibt der aktive Docker-Kontext unverändert. Im Projektordner ausführen.

```sh
colima start cashloop --activate=false --cpu 2 --memory 3 --disk 16
docker --context colima-cashloop build -t cashloop:local .
docker --context colima-cashloop compose up -d --no-build --wait
```

[Cashloop auf diesem Mac](http://127.0.0.1:8787/) öffnen. Nach einem Neustart genügen die erste und letzte Zeile. Bei bereits laufendem Profil kann der erste Schritt entfallen. Ist kein Buildx installiert, funktioniert hier auch der klassische Build mit vorangestelltem `DOCKER_BUILDKIT=0`.

Das erste Konto übernimmt die Verwaltung. Bei einem vorab geladenen Import verlangt die Einrichtung zusätzlich den einmaligen Code. Das erste Konto immer lokal einrichten, bevor andere Personen Zugriff auf den Dienst erhalten. Unter **… → Einstellungen** lassen sich weitere Personen per Einmalcode einladen. Eine neue Einladung ersetzt die letzte. Sitzungen gelten sieben Tage.

## Vom MacBook oder iPhone zugreifen

Über den optionalen [HTTPS-Zugang für macOS](../deploy/macos/README.md) lässt sich Cashloop im Heimnetz unter `https://<rechnername>.local:8787` aufrufen. Dafür auf dem jeweiligen Gerät einmal das öffentliche Zertifikat der eigenen Cashloop-CA installieren und für TLS zulassen.

### Alternative über einen SSH-Tunnel

Die Adresse `127.0.0.1` bezeichnet immer den gerade verwendeten Mac. Für den Zugriff aus demselben Netz auf dem Mac mit Cashloop unter **Systemeinstellungen → Allgemein → Teilen → Entfernte Anmeldung** nur den gewünschten Benutzer zulassen. Auf dem zweiten Mac im Terminal den folgenden Befehl ausführen und dabei Benutzer und Rechnernamen durch die Angaben der entfernten Anmeldung ersetzen.

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:8787:127.0.0.1:8787 benutzer@rechnername.local
```

Das Terminal geöffnet lassen und [Cashloop](http://127.0.0.1:8787/) im Browser aufrufen. Mit Ctrl+C endet die Weiterleitung. Der Dienst bleibt auf dem Server an die lokale Adresse gebunden.

## Daten verwenden

[Schnellstart mit Klickpfaden](schnellstart.md)

Am Desktop stehen Kalender, Konten, Ausgaben, Eingang und Wünsche oben. Auf dem iPhone findest du sie am unteren Rand. Das Cashloop-Logo führt zum Überblick. Suche und Chat stehen in der Kopfzeile, Planung und Einstellungen unter **…**. Im Chat führt der Pfeil oder die Zurück-Funktion des Browsers zur vorherigen Ansicht.

- **… → Schnellzugriff** sammelt feste Links für Lesezeichen. Die Seite ist unter `/schnellzugriff` erreichbar. Die Freizeitkarte unter den Monatszahlen führt direkt zur Simulation.
- **Einstellungen → Benachrichtigungen** aktiviert Web-Push pro Gerät. Cashloop kann nach neuen Finanzguru-Buchungen und Bonimporten eine Meldung senden. [Push auf dem iPhone einrichten](push.md)

- **Wünsche** sammelt Kaufideen mit optionalem Preis, Link und Notiz. Offene Wünsche mit Preis fließen in die Prognose ein. Gekaufte Wünsche bleiben im Verlauf.
- **Cashloop in ChatGPT** bietet über MCP Zugriff auf die wichtigsten Finanzdaten und Aktionen mit einer widerrufbaren OAuth-Freigabe. [MCP-Einrichtung](mcp.md)

- **Überblick** zeigt die Ausgaben nach Kategorie und ihren Verlauf. Eine Kategorie öffnet die zugehörigen Buchungen. Die Balken wechseln den Zeitraum. Bei einem laufenden Monat oder Jahr kann der vorherige Zeitraum mehr Buchungstage enthalten.
- **Kalender** zeigt Termine nach Bankdatum, die Liquiditätskurve und die Ausgaben des Monats. Wähle einen Tag, um seine Buchungen und den erwarteten Tagesendstand zu sehen. Der Filter nach Bank, Kontogruppe oder Konto gilt für den gesamten Kalender. Ein Ausgabenbalken öffnet die passenden Buchungen. Die 30-Tage-Kurve berücksichtigt auch Termine nach dem nächsten Gehalt. Bei erkanntem Monatsendgehalt schätzt Cashloop die nächste Zahlung am letzten Kalendertag in Höhe der letzten Gutschrift auf demselben Konto. Ein vorgemerkter oder gebuchter Eingang hat Vorrang. Die Schätzung erzeugt keine Bankbuchung.
- **Konten → Salden nach Bank** fasst die bekannten Kontostände je Bank als Balken zusammen. Wähle einen Balken, um die Kontenliste auf diese Bank einzuschränken.
- **Konten → Kontenflüsse** zeigt Umbuchungen zwischen eigenen Konten ab dem Gehaltseingang oder im Kalendermonat. Ein Klick auf einen Betrag öffnet die zugehörigen Überweisungen.
- **Überblick → Filter** grenzt die Auswahl nach Bank und Konto ein. Unter **Konten → Bank zuordnen** kannst du fehlende Banknamen ergänzen oder die Zuordnung ändern. Banknamen ermittelt Cashloop lokal anhand deutscher IBANs mit dem [Bankleitzahlenverzeichnis der Deutschen Bundesbank](https://www.bundesbank.de/de/aufgaben/unbarer-zahlungsverkehr/serviceangebot/bankleitzahlen/download-bankleitzahlen-602592) (Stand 07.12.2026, Felder 1 und 3 bei Merkmal 1).
- **Kontakte** bündelt Zahlungspartner aus gebuchten Ein- und Ausgängen. Suche etwa nach einem Namen, einer Nummer im Verwendungszweck oder einem Betrag. Der Kontakt zeigt den Buchungstag und bietet bei verbundenem Paperless die Rechnungszuordnung. Unter **Namen zuordnen** kannst du verschiedene Schreibweisen zusammenführen. Ein Kontakt mit Ausgaben gilt hier als Lieferant. Die Zuordnung zum Gewerbe erfolgt separat in der Buchung.
- **Einstellungen → Gehalt im Folgemonat** ordnet Gehaltsgutschriften der gewählten Arbeitgeber ab dem 20. dem nächsten Auswertungsmonat zu. Die Einstellung gilt rückwirkend für Überblick, Analyse, Widgets, Chat, Prognose, Rückblick und E-Mail. Kontostände und Buchungstage richten sich nach dem Bankdatum.
- **Daueraufträge** zeigt im Sankey-Diagramm die von Finanzguru markierten Abgänge und auf Wunsch erkannte Monatszahlungen. Cashloop sucht in mindestens drei aufeinanderfolgenden Monaten nach genau einer passenden Überweisung pro Monat mit gleichem Betrag, Ausgangskonto und Ziel. Die Buchungstage dürfen um bis zu drei Tage abweichen. Das Muster ist ein Hinweis auf einen Dauerauftrag. Über **Auch erkannte Monatszahlungen anzeigen** lässt es sich im Diagramm ausblenden. Ein Klick auf den Empfänger öffnet die einzelnen Zahlungen mit ihrer Erkennungsquelle.
- **Was bleibt nach Daueraufträgen?** verwendet einen eigenen Rückblick bis heute, unabhängig vom Zeitraum und Zielfilter des Diagramms. Vom externen Einkommen gehen zuerst alle ausgehenden Daueraufträge ab. Der Schalter für erkannte Monatszahlungen gilt auch hier. Öffne einen Monat, um weitere Ausgaben und den Rest nach Ausgaben zu sehen. Für den Geldfluss kommen eigene Eingänge hinzu und weitere eigene Abgänge gehen ab. Dieser Betrag zeigt die Veränderung durch Buchungen, keinen Kontostand. Die Durchschnittswerte lassen den laufenden Monat und Monate ohne Buchungen aus.
- **Freizeitkonto** erkennt ein eindeutig so benanntes Konto. Unter **Konto & Budget ändern** kannst du das Konto und ein monatliches Ausgabenlimit festlegen. Kontenflüsse, Gehaltsplan und Freizeitkonto verwenden dieselben Überweisungspaare. Beim Freizeitkonto zählt der tatsächliche Eingangstag. Weitere Eingänge ohne erkannten Dauerauftrag können auch geplante Überweisungen enthalten. Die [Simulation](schnellstart.md#freizeitkonto-ohne-zusätzliche-überweisungen) zeigt den benötigten Startbetrag und den Verlauf pro Buchungstag.

Für ältere Daten ergänzt der erneute Upload des identischen Finanzguru-Exports fehlende Bank- und Zahlungsdetails einschließlich des Verwendungszwecks. Alternativ lässt sich auf dem Server `docker --context colima-cashloop compose exec -T cashloop cashloop enrich < data/private/export.xlsx` verwenden. Der Befehl verlangt einen früheren Import mit eindeutigem Eigentümer. Er ergänzt ausschließlich fehlende Details.

- **Eingang** nimmt Finanzguru-XLSX und Bonbilder bis 16 MiB an. Die Excel-Datei muss eine Tabelle, eindeutige Buchungs-IDs und EUR-Beträge enthalten. Nicht auflösbare Splits und andere Währungen brechen den Import ab. Ein Teilimport entfernt keine früheren Buchungen. Geänderte Exportwerte ersetzen den Quellstand unter derselben Buchungs-ID. Korrekturen bleiben separat erhalten.
- **Überblick und Analyse** zeigen gebuchte Zu- und Abflüsse. Zukünftige Zahlungen, Umbuchungen und Originale aufgeteilter Buchungen sind ausgenommen. Unter „Vermögen“ erscheinen die letzten bekannten Salden. Bei mehreren Salden am gleichen Tag entscheidet die Zeilenreihenfolge. Weitere Wertstände und Schulden können manuell erfasst werden. Die Daten sind so vollständig wie der Export. Ein Monat mit mindestens einer Buchung ist kein Nachweis für eine lückenlose Historie.
- **Analyse** bietet Grafik und Buchungen für dieselbe Auswahl. Mit „Im Chat öffnen“ nimmst du die Auswahl in den Chat mit. Über „Als Widget speichern“ legst du sie im Überblick ab. Der [mobile UX-Plan](mobile-ux.md) beschreibt die Bedienwege und Tests.
- **Analyse → Buchungen** öffnet die Liste. Tippe auf die Zeile, um Zahlungspartner, Kategorie, Rolle und Umbuchungsstatus zu korrigieren. „Kunde“ und „Lieferant“ ordnen die Buchung dem Gewerbe zu. Regeln orientieren sich am exakten ursprünglichen Namen. Unter „Eingang“ lassen sie sich für künftige Importe entfernen. Bereits angewandte Änderungen bleiben bestehen.
- **Eingang → Kassenzettel** zeigt zuerst offene Bons. Cashloop verarbeitet Fotos lokal mit Tesseract und verknüpft eindeutige Kontobuchungen anhand des Betrags und eines Datumsfensters von ±3 Tagen automatisch. Prüfe erkannte Artikel, Mengen, Einheiten, Rabatte und Preise. Unter **Einkäufe** siehst du die Auswertung der geprüften Positionen. Der Codewortfilter berücksichtigt bestätigte Zuordnungen zu Bankbuchungen. Die Originalbezeichnung bleibt im Editor und Bild sichtbar.
- **Gewerbe und Prognose** arbeiten mit deinen Planannahmen. Der Rücklagensatz wird auf positive Geschäftsüberschüsse angewandt. Für den Startwert zählt der höhere Betrag aus bereits reservierter Summe und errechnetem Ziel im jüngsten Buchungsmonat. Für den Ausblick zählen bis zu zwölf frühere Monate mit Buchungen. Der vorsichtige Verlauf nutzt das untere Viertel. Lücken, Einmaleffekte und abweichende Fälligkeiten können die Rechnung verzerren.
- **Rückblick** bietet Monats- und Jahreskarten. Über das Profil lässt sich ein SMTP-Dienst mit TLS auf Port 465 einrichten. Ein Bestätigungscode prüft die persönliche Zieladresse. Optional gibt es einen Wochenbericht am Sonntag. Der Monatsversand läuft am ersten Tag des Monats ab der gewählten Uhrzeit in Europe/Berlin, sofern der Dienst läuft. Für Jahresberichte ist das der 1. Januar. Es gibt keinen automatischen zweiten Versandversuch. Beträge sind standardmäßig ausgeblendet.
- **Chat** öffnet eine eigene Ansicht mit einem Eingabefeld. Die Auswahl „Lokal“ wertet Stichwörter, Zeiträume und Codewörter im Browser aus. Über „Details“ lassen sich die zugehörigen Buchungen und Filter öffnen oder ein Widget anlegen. „Neuer Chat“ und Neuladen löschen den Verlauf aus der Ansicht. Er wird von Cashloop nur im Arbeitsspeicher des Tabs gehalten. Optional kann eine freigegebene lokale Installation über [Sign in with ChatGPT](https://developers.openai.com/siwc/quickstart) im Modus „ChatGPT“ die Frage, die aktuellen Summen und bis zu drei vorangegangene ChatGPT-Fragen mit Antworten senden. Lokale Chatnachrichten werden dabei nicht übertragen. Keine API-Schlüssel und keine automatische API-Abrechnung. Voraussetzung sind die Berechtigung für die konkrete App, ein passender Tarif und eine verfügbare Modell-ID. OAuth benötigt den lokalen Browser auf dem Mac mit der Rückkehr zu 127.0.0.1. Nach Ablauf des Tokens erneut autorisieren. Freie KI-Fragen beziehen sich auf die aktuelle Auswertung. Der lokale Filter kennt noch nicht alle Formulierungen.
- **Paperless-ngx** benötigt einen vom Admin eingetragenen HTTPS-Server und ein persönliches Token. Freigegebene Dokumente mit dem Tag „cashloop“ werden seitenweise gelesen. Die App speichert die manuell gewählte Zuordnung, ohne Dokumente zu verändern. Die [Paperless-Anleitung](paperless.md) beschreibt die Freigabe und den Rechnungsabgleich.

## iPhone und Betrieb

In der [iPhone-App](../ios/README.md) meldest du dich mit deinem Cashloop-Konto an und erreichst den Eingang über die untere Navigation. Aktiviere dort unter **Import am iPhone** die Teilen-Funktion. Danach startet **Teilen → Cashloop** den Import direkt aus Finanzguru, Fotos, Dateien oder Mail. Mehrere XLSX-Exporte, Bonfotos, Screenshots und einseitige PDF-Bons lassen sich gemeinsam teilen. Prüfe danach die erkannten Bons im Eingang.

Im Browser findest du unter **Eingang → Import am iPhone** Server, widerrufbaren Upload-Schlüssel und die signierte Vorlage „An Cashloop senden“. Der Kurzbefehl unterstützt ein einzelnes Bonfoto oder eine XLSX-Datei. Beide Wege benötigen HTTPS.

[Einrichtung und Fehlersuche](../shortcuts/README.md) · [Leere Kurzbefehl-Vorlage](../cashloop/static/An%20Cashloop%20senden.shortcut)

[Datensicherung und späterer Umzug auf Kubernetes](betrieb.md) · [Privates Monitoring](monitoring.md) · [Produktziele](produkt.md)

## Tests

```sh
docker --context colima-cashloop run --rm -v "$PWD/cashloop:/src:ro" -w /src golang:1.26-bookworm sh -c 'go test ./... && go vet ./...'
helm lint deploy/cashloop
helm template cashloop deploy/cashloop
```

Die Browserprüfung benötigt ein installiertes Chrome. Sie nutzt ausschließlich einen separaten leeren Container mit synthetischen Testdateien.

```sh
testdir=$(mktemp -d)
npm install --prefix "$testdir" playwright-core@1.66.1
docker --context colima-cashloop run --rm -v "$PWD/cashloop:/src:ro" -v "$testdir:/fixtures" -w /src -e FIXTURES=/fixtures golang:1.26-bookworm go test -run TestBrowserFixtures
docker --context colima-cashloop run -d --name cashloop-check --rm -p 127.0.0.1:18787:8787 -e CASHLOOP_ORIGIN=http://127.0.0.1:18787 cashloop:local
NODE_PATH="$testdir/node_modules" node tests/flows.cjs "$testdir"
node tests/contacts.cjs
node tests/portals.cjs
node tests/allocation.cjs
node tests/transfers.cjs
node tests/leisure.cjs
node tests/network-model.cjs
node tests/network-review.cjs
NODE_PATH="$testdir/node_modules" node tests/banks.cjs
"$testdir/node_modules/.bin/playwright-core" install webkit
NODE_PATH="$testdir/node_modules" node tests/layout.cjs
NODE_PATH="$testdir/node_modules" node tests/network.cjs
NET_ORIGIN=http://127.0.0.1:18787 NODE_PATH="$testdir/node_modules" node tests/network.cjs
docker --context colima-cashloop stop cashloop-check
```

In Issues und Tests gehören ausschließlich fiktive Daten. Private Fotos, Exporte, Schlüssel, Datenbanken und Backups nie veröffentlichen.
