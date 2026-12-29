# Steuern und Artikelabrechnung

**Planung → Steuern** öffnet die persönliche Arbeitsliste unter `/steuern`. **Eingang → Rechnungen → Artikel abrechnen** öffnet `/artikel`. Beide sind unter Schnellzugriff verlinkt. Sämtliche externen Zugriffe benötigen eine eigene Einrichtung. Eine Installation der Webapp bringt keine Portalberechtigungen mit.

## Lexware Office und ADDISON Direkt

Für [Lexware Office S, M und L](https://help.lexware.de/de-form/articles/548863-alles-rund-um-public-api) ist der Dateiexport der Ausgangspunkt. Unter [Einstellungen → Export → Weitere Exporte](https://help.lexware.de/de-form/articles/548298-weitere-exporte-listen-belege-und-konten-aus-lexware-office-exportieren) die für den Tarif verfügbaren Listen oder Jahresarchive herunterladen. In Cashloop unter Eingang → Rechnungen die CSV der Ausgangsrechnungen oder die Jahres-ZIPs für Konten und Belege auswählen. Mandant, Zeitraum, Vorschau und Summen vor der Übernahme prüfen. Der [bestehende geführte CSV-Ablauf](automatisierungen.md) benötigt passende lokale Beschriftungen.

In [ADDISON Direkt](https://taasupportportal.wolterskluwer.com/de-DE/de/de-de/artikel/dokumente-und-a-3878141) unter **Von meiner Kanzlei → Dokumente** den richtigen Mandanten und das Steuerjahr prüfen und einzelne PDFs herunterladen. Bei fehlender Kachel die Freischaltung mit der Kanzlei klären. Der normale Download funktioniert unabhängig vom Helfer.

### Optionaler Download-Helfer auf dem Mac

Der Helfer öffnet ein vorübergehendes Chrome-Profil. Anmeldung, zweiter Faktor, Auswahl und Download bleiben in deiner Hand. Er liest keine Anmeldedaten aus und speichert keine Sitzung für den nächsten Durchlauf. Verwende nur ein vertrauenswürdiges Gerät. Auch ein Browserprozess mit temporärem Profil hat während der Sitzung Zugriff auf das angemeldete Portal. Prüfe vor dem Einsatz, ob dein Anbieter und die Kanzlei diese Nutzung erlauben.

```sh
npm install --prefix "$HOME/.local/cashloop-browser" playwright-core
export NODE_PATH="$HOME/.local/cashloop-browser/node_modules"
node scripts/portal-download.cjs lexware "$HOME/cashloop-private/exports"
node scripts/portal-download.cjs addison "$HOME/cashloop-private/bescheide" https://kanzlei.example.invalid
```

Die Beispieladresse durch die bekannte Portaladresse aus dem Kanzleischreiben ersetzen. Nur den HTTPS-Ursprung ohne Pfad oder Einladungscode angeben. Adressprüfung mit JA bestätigen. Vor jedem Download Enter drücken, anschließend im selben Tab innerhalb von 90 Sekunden genau eine Datei herunterladen. Mit q beenden.

Der Helfer akzeptiert nur den bestätigten Ursprung, bei Lexware ausschließlich `https://app.lexware.de`. Ein fremder Downloadserver, ein neues Fenster oder ein abweichender Anmeldepfad kann einen manuellen Download erfordern. Keine Weiterleitungen freischalten, um ein unerwartetes Ziel zu akzeptieren. Die Prüfung umfasst Endung, grundlegendes Dateiformat und höchstens 16 MiB. Sie ersetzt keine Schadsoftwareprüfung. Ein erneuter Download desselben Inhalts überschreibt keine Datei. Die Dateien liegen lokal unverschlüsselt im privaten Zielordner. Nach dem Abgleich gemäß eigener Archivierung löschen oder geschützt ablegen.

## Bescheid, Aufgaben und Prüfbericht

1. **ADDISON & Belege** liest PDF, Foto oder Text auf dem Cashloop-Server. Erkannten Text und vorgeschlagene Fristen mit dem Original vergleichen. Die Datumsregeln erkennen nur ausgewählte Formulierungen. Der Entwurf enthält die Fundstelle. Erst Speichern legt die Aufgabe an. Beim Verlassen des Steuerbereichs verschwindet der ausgelesene Volltext.
2. **Aufgaben** hält nächste Aktion, Steuerjahr, Frist, Quelle, Nachweise, Frage und Zuständigkeit fest. Fristen ohne bestätigtes Datum bleiben offen. Die nächste datierte Aufgabe erscheint im Überblick und Kalender. Für Meldungen Push am Gerät aktivieren und Vorlauf pro Aufgabe wählen. Ab 8 Uhr Berliner Zeit prüft der laufende Server alle 15 Minuten. Verpasste Stufen werden zusammengefasst. Push ist eine Erinnerungshilfe. Bei Ausfall des Geräts oder Dienstes ist eine Zustellung nicht gewährleistet.
3. Unter **Kalender → Steuertermine** je Quartal des Bescheids Betrag und abweichenden Termin eintragen. 0 bedeutet ausdrücklich keine Zahlung. Ein leeres Feld bleibt ungeklärt.
4. Im **Quartalscheck** geprüfte Jahresannahmen eintragen. Grundlage sind das zu versteuernde Einkommen ohne Nebentätigkeit, der bestätigte EÜR-Gewinn und die anrechenbare Lohnsteuer. Die Bank zeigt Nettogehaltseingänge, der Lexware-SKR04-Export ein vorläufiges Ergebnis. Beide dienen nur zum Abgleich. Eine EÜR wird hier weder aus dem Kontoergebnis noch aus Nettogehältern abgeleitet.
5. Nur eindeutige Bankzahlungen des Jahres mit exakt passendem Betrag bestätigen. Bei Teilzahlungen, Verrechnungen, unklaren Zuordnungen oder Jahreswechsel den Sachverhalt separat prüfen. Eigene Umbuchungen zählen nicht. Für ein Steuerjahr lässt sich ein ausschließlich dafür verwendetes, synchronisiertes bunq-Konto zuordnen. Ab sieben Tagen ohne aktuellen Abruf die Daten aktualisieren.
6. Das ESt-Szenario verwendet [§ 32a EStG](https://www.gesetze-im-internet.de/estg/__32a.html) für 2026 mit Einzel- oder Splittingtarif. Es berücksichtigt weder Soli, Kirchensteuer, Gewerbesteuer, Umsatzsteuer, Sondertarife noch weitere Steuerermäßigungen. Für andere Jahre bleibt die Tarifberechnung offen. Der Saldo setzt die Zahlung künftiger Vorauszahlungen voraus. In die Deckungslücke fließen diese Termine und eine positive Abschlusszahlung ein. Eine mögliche Erstattung ist kein verfügbares Guthaben. Fehlende fällige Nachweise sperren den Saldo. Keine Zahlungsaufträge und keine Übermittlung an das Finanzamt.
7. **Als Aufgabe** übernimmt einen Prüfpunkt. Eine identische offene Aufgabe im selben Jahr wird wieder geöffnet. Automatische Berichte gelten für das gewählte Steuerjahr und übernehmen die zuletzt gespeicherten Annahmen. Im neuen Jahr die Daten erneut prüfen und die Automatik gezielt einschalten. KI ist optional. Bei Freigabe gehen Stichtag, Jahr, Summen und die regelbasierten Prüfhinweise über die persönliche ChatGPT-Verbindung an das Modell. Kontokennungen, Originale, freie Fragen und Fundstellen bleiben intern. Eine abgelaufene Verbindung lässt den lokalen Bericht bestehen.

## Kanzleikommunikation

Der Entwurf ist bearbeitbar. Vor dem Versand Empfänger, Betreff und gesamten Text kontrollieren. Für den direkten Versand benötigt das Verwaltungskonto einen eingerichteten SMTP-Dienst und eine bestätigte persönliche Antwortadresse. Es werden keine Belege angehängt. Eine SMTP-Annahme bestätigt keine Zustellung. Externen Versand und Antworten kannst du manuell im gewählten Vorgang dokumentieren. Eine Teilantwort beendet die Erinnerung, der Vorgang bleibt offen.

Ohne Postfachanbindung erzeugt ein eingetragener Rückmeldetermin bei ausbleibender Antwort einen Erinnerungsentwurf. Für **einmaliges automatisches Nachfassen** wird optional ein eigenes, ausschließlich dafür eingerichtetes Antwortpostfach unterstützt. Die Servervariable `CASHLOOP_TAX_MAILBOX_FILE` verweist auf eine außerhalb des Repositories schreibgeschützt eingehängte JSON-Datei. Beispiel mit fiktiven Daten.

```json
{
  "Host": "imap.example.invalid",
  "User": "antwort@example.invalid",
  "Password": "PLATZHALTER",
  "Address": "antwort@example.invalid",
  "Firm": "kanzlei@example.invalid"
}
```

Die Adresse muss mit der bestätigten Antwortadresse im Profil übereinstimmen. Kanzleiadresse unabhängig prüfen. Nur einen eigenen, möglichst auf Lesen beschränkten Zugang verwenden. Keine Zugangsdaten des allgemeinen Postfachs verwenden. Das Kennwort liegt in dieser Datei im Klartext und gehört in einen geschützten Secret-Mount. Die Serverkonfiguration allein aktiviert keinen Versand.

Die zusätzliche Freigabe gilt pro Anfrage und Datum. Cashloop öffnet INBOX über IMAP mit TLS auf Port 993 lesend und prüft neue Nachrichten anhand von Absender, Auto-Submitted, In-Reply-To und References. Es übernimmt keine Mailtexte oder Anhänge. Auch eine fremde oder nicht eindeutig zuordenbare neue Nachricht, ein Postfachfehler oder ein verpasster Tag stoppt die Automatik. Antwortinhalte selbst prüfen. Die Zuordnung ist kein Identitätsnachweis. Leite Antworten nicht in andere Ordner um. Nachrichten in einem anderen Postfach, im Spamfilter oder nach der letzten Abfrage können unentdeckt bleiben. Die Prüfung und der SMTP-Versand sind getrennte Vorgänge. Ein kleines Zeitfenster für eine überflüssige Erinnerung bleibt. Bei mehreren parallelen Anfragen kann ein einzelner Eingang mehrere Erinnerungen vorsorglich stoppen. Zuerst mit zwei Testpostfächern prüfen.

## Artikel

Eine interne [Notion-Verbindung mit Lesezugriff](https://developers.notion.com/reference/query-a-data-source) nur für die Artikeldatenbank einrichten. Datenquellen-ID, Status- oder Auswahlspalte, Textspalte für Rechnungsnummer und Token über HTTPS eintragen. Cashloop speichert die Verbindung und Artikel verschlüsselt je Profil. **Jetzt aktualisieren** lädt den aktuellen Stand. Die App schreibt nichts in Notion.

Ein Artikel mit dem Status „Veröffentlicht“ und ohne Nummer in Notion oder Cashloop erscheint als „Rechnung fehlt“. Bei fehlendem oder mehrdeutigem Treffer die Nummer und den Lexware-Export prüfen. Die Zuordnung nutzt exakt übereinstimmende Rechnungsnummern. Teilzahlungen kommen aus dem bestätigten Bankabgleich. Bei Sammelrechnungen gelten die Beträge für die gesamte Rechnung. Unbezahlte Beiträge ohne Honorar und geprüfte Altfälle lassen sich ausblenden. Bei Trennung auch die Berechtigung in Notion widerrufen.

### Wie lange dauert ein Artikel?

Den Artikel aufklappen und die bestätigte Auftragsannahme sowie den ersten Versand des fertigen Manuskripts eintragen. Dazu eignen sich die Auftragsbestätigung und die gesendete Abgabemail. Der Redaktionsschluss ist eine Frist. Die Abstände messen Kalendertage, auch über die Zeitumstellung hinweg. Sie geben keine Arbeitsstunden an.

- Das Datum der Veröffentlichung stammt aus dem Notion-Datumsfeld „Veröffentlichungsdatum“. Es zählt erst mit dem Status „Veröffentlicht“ und frühestens am angegebenen Tag. Fehlt es, bleibt die Dauer unbekannt.
- Ohne Rechnungsnummer in Notion kannst du sie in Cashloop ergänzen. Die Nummer aus Notion hat Vorrang. Bei mehreren passenden Rechnungen bleibt die Zuordnung offen.
- Bei vollständigem Bankabgleich zählt der letzte bestätigte Geldeingang. Fehlende Buchungen, Teilzahlungen und Überzahlungen ergeben keinen Abschluss. Ein Bezahldatum aus Lexware wird separat ausgewiesen. Bei Sammelrechnungen gilt der Abschluss der ganzen Rechnung.

Die Ergänzungen bleiben pro Profil und Notion-Seite in Cashloop gespeichert. Leere Eingaben entfernen die jeweiligen Ergänzungen. Das Löschen der Verbindung entfernt auch die lokal erfassten Daten. Es gibt keinen automatischen Zugriff auf Redaktionsmails oder eine Weitergabe an andere Apps.

### Central Intelligence freigeben

Unter **Artikel abrechnen → Central Intelligence** einen eigenen Leseschlüssel erstellen. Den einmalig angezeigten Wert über die autorisierte Infisical-Integration für Central bereitstellen. Cashloop speichert nur den Prüfwert. Ersetzen, Sperren, Trennen von Notion oder ein Wechsel der Datenquelle machen den alten Schlüssel ungültig.

Der private Abruf `GET /api/central/articles` mit Bearer-Authentifizierung liefert die Notion-Seiten-ID, Verlag aus dem Auswahlfeld „Verlag“, Auftrags- und Abgabetag, Rechnungs- und Fälligkeitsdatum, Abgleichstatus und gegebenenfalls den Tag der vollständigen Zahlung. Ideen, Entwürfe und ausgeblendete Artikel sind ausgeschlossen. Titel, Beträge, Rechnungsnummern und Bankdaten bleiben außerhalb dieser Antwort.

Während der Freigabe ruft Cashloop die Notion-Daten alle sechs Stunden ab. Den letzten Lauf unter **Eingang → Automatisierungen** prüfen. Bei Fehlern bleibt der letzte vollständige Stand erhalten. Änderungen an Rechnungen und bestätigten Bankzuordnungen wirken beim nächsten Abruf durch Central. Die Freigabe startet keinen Bank- oder Rechnungsimport.

Für den Rückbau zuerst den Leseschlüssel sperren und anschließend in Central die Quelle trennen. Die lokalen Auftragstermine und Rechnungsnummern bleiben beim Sperren erhalten.
