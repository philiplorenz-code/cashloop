# Cashloop in ChatGPT

Die Wunschliste findest du in Cashloop unter **Planung → Wunschliste**. Dort kannst du auch Ideen ohne bekannten Preis sammeln. Die Prognose berücksichtigt offene Wünsche mit Preis in ihrer Reihenfolge. Gekaufte Wünsche bleiben im Verlauf und belasten die Prognose nicht weiter.

## Einmal verbinden

1. Melde dich auf der von ChatGPT erreichbaren HTTPS-Instanz von Cashloop an.
2. Öffne in Cashloop **Einstellungen → Cashloop in ChatGPT** und kopiere die MCP-Adresse. Eine Beispieladresse ist `https://cashloop.example.org/mcp`.
3. Öffne [ChatGPT Plugins](https://chatgpt.com/plugins) im Browser. Wähle **+** und **Benutzerdefinierten MCP-Server hinzufügen**. Die Option hängt von deinem Konto und den Einstellungen deines Workspace ab.
4. Gib **Cashloop** als Namen und die kopierte Adresse als Server-URL ein. Wähle **OAuth**. Cashloop veröffentlicht die Anmeldedaten des Servers zur automatischen Erkennung. Die Felder für eine statische Client-ID und ein Client-Secret bleiben leer.
5. Installiere das Plugin und wähle **@Cashloop** im Chat aus. Beim ersten Zugriff öffnet ChatGPT die Cashloop-Anmeldung und die Freigabe. Prüfe deinen Benutzernamen und erlaube den Zugriff.
6. Frage zum Testen „Zeig mir meine Cashloop-Wunschliste“ oder „Was habe ich im letzten erfassten Monat ausgegeben?“.

[OpenAI-Anleitung zum Verbinden eines benutzerdefinierten MCP-Servers](https://developers.openai.com/api/docs/guides/custom-mcp-server)

## Was im Chat geht

| Bereich | Beispiele |
| --- | --- |
| Wunschliste | Liste anzeigen, Wunsch mit Preis und Link speichern, bearbeiten, vorziehen, gekauft markieren oder löschen |
| Konten und Zahlungen | Salden, Banken, Kontogruppen, Kontakte, Buchungen und importierte Umbuchungen lesen. Buchungen kategorisieren, Favoriten und Kontogruppen bearbeiten |
| Zahlungskalender | Gebuchte und vorgemerkte Termine nach Bankdatum, Konto oder Bank abfragen |
| Analysen | Einnahmen, Ausgaben, Spartipps, Essen, Bonartikel und das Freizeitkonto auswerten |
| Planung | Spielraum speichern, Kaufkraft und ETF-Sparraten simulieren, Gewerberücklagen ansehen und einstellen |
| Belege und Importe | ChatGPT-Dateianhänge als Finanzguru-XLSX oder Bonfoto importieren, Bons lesen, geprüfte Bons zuordnen und Codewörter verwalten |
| Dokumente und Rechnungen | Freigegebene Paperless-Dokumente suchen, Lexware-Ausgangsrechnungen lesen und strukturierte Rechnungen importieren |
| Depot und Integrationen | Depotdaten und vorhandene Kurse lesen. Vorhandene bunq- und Paperless-Verbindungen synchronisieren |

**Beispiel für einen Schreibzugriff**

„@Cashloop Setze einen neuen Bürostuhl für 350 € mit dem Produktlink aus meiner Nachricht auf die Wunschliste.“ Wenn ChatGPT die Änderung zur Bestätigung anzeigt, prüfe Name, Preis und Handlung.

## Werkzeugkatalog

Der lokale, isolierte Homelab-Dienst ist eine eigene Installation. Verwende für ChatGPT nur die Adresse einer tatsächlich freigegebenen Instanz. Für den ersten Test eignet sich „Zeige mir meine Konten, ohne etwas zu ändern.“ Nach einem Update die Werkzeugliste in ChatGPT aktualisieren. Für den Verlauf lautet die Frage zum Beispiel „Wie hat sich mein eigenes Vermögen in den letzten zwölf Monaten entwickelt? Zeige Fremdanteile separat.“

| Werkzeug | Funktion | Rechte |
| --- | --- | --- |
| `automatisierungen` | Automatisierungen prüfen | Lesen |
| `buchung_bearbeiten` | Buchung zuordnen | Ändern |
| `buchungen_suchen` | Buchungen suchen | Lesen |
| `codewort_setzen` | Persönliches Codewort speichern | Ändern |
| `datei_importieren` | Finanzguru-Datei oder Bon importieren | Ändern |
| `dauerauftraege` | Importierte Daueraufträge lesen | Lesen |
| `depot_kurse` | Depotkurse lesen | Lesen |
| `depot` | Depot lesen | Lesen |
| `einkaufsartikel` | Bonartikel auswerten | Lesen |
| `essen_auswerten` | Essen und Einkäufe auswerten | Lesen |
| `finanzuebersicht` | Einnahmen und Ausgaben auswerten | Lesen |
| `freizeitkonto_einstellen` | Freizeitkonto festlegen | Ändern |
| `freizeitkonto` | Freizeitkonto auswerten | Lesen |
| `kassenzettel_zuordnen` | Kassenzettel zuordnen | Ändern |
| `kassenzettel` | Kassenzettel lesen | Lesen |
| `kaufkraft_prognose` | Kaufkraft simulieren | Lesen |
| `kontakte` | Zahlungskontakte lesen | Lesen |
| `konten` | Konten und Salden lesen | Lesen |
| `kontenfluesse` | Umbuchungen lesen | Lesen |
| `konto_organisieren` | Kontogruppen und Favoriten ändern | Ändern |
| `nebengeschaeft` | Gewerbe und Rücklage auswerten | Lesen |
| `paperless_dokumente` | Paperless-Dokumente suchen | Lesen |
| `planung_einstellen` | Spielraum für Käufe speichern | Ändern |
| `profil` | Verknüpftes Cashloop-Konto | Lesen |
| `rechnungen_importieren` | Ausgangsrechnungen importieren | Ändern |
| `rechnungen` | Ausgangsrechnungen lesen | Lesen |
| `ruecklage_einstellen` | Steuerrücklage einstellen | Ändern |
| `sparhinweise` | Sparhinweise lesen | Lesen |
| `sparplan_simulieren` | ETF- und Aktiensparplan simulieren | Lesen |
| `synchronisierung_starten` | Synchronisierung starten | Ändern |
| `vermoegensverlauf` | Eigenes Vermögen im Verlauf | Lesen |
| `vorsorge_lesen` | Freigegebenen Vertrag prüfen | Lesen |
| `vorsorge_vorschlagen` | Vertragsprüfung zur Bestätigung vorlegen | Ändern |
| `wunsch_bearbeiten` | Wunsch bearbeiten | Ändern |
| `wunsch_hinzufuegen` | Wunsch hinzufügen | Ändern |
| `wunsch_kaufstatus` | Wunschstatus ändern | Ändern |
| `wunsch_loeschen` | Wunsch löschen | Ändern |
| `wunsch_priorisieren` | Wunsch vorziehen | Ändern |
| `wunschliste` | Wunschliste lesen | Lesen |
| `zahlungskalender` | Zahlungstermine lesen | Lesen |

## Freigaben verwalten

Cashloop ordnet jedes OAuth-Token genau dem Konto zu, das den Zugriff bestätigt hat. Ein Lesezugriff kann keine Änderungen ausführen. Kontoeinrichtung, Verbindungsgeheimnisse und Versandkonfiguration sind über die Cashloop-Webapp erreichbar. Die erkannten Umbuchungspaare im grafischen Kontennetz und die interaktiven Depotdiagramme findest du ebenfalls in der Webapp.

Lade eine bereits geöffnete Cashloop-Seite neu, um Änderungen aus ChatGPT zu sehen.

Unter **Einstellungen → Cashloop in ChatGPT → Alle ChatGPT-Zugriffe widerrufen** sperrst du die ChatGPT-Verbindungen deines Kontos. Eine erneute Freigabe beginnt wieder bei der Anmeldung.

Der Server verwendet Streamable HTTP und OAuth mit PKCE. ChatGPT braucht eine erreichbare HTTPS-Adresse oder einen [Secure MCP Tunnel](https://developers.openai.com/plugins/deploy/connect-chatgpt). Die Heimnetzadresse des Mac mini ist nur im Heimnetz erreichbar.

## Optionale Lesefreigabe fürs Tagescockpit

Die Instanz kann genau eine zusätzliche HTTPS-Rücksprungadresse über `CASHLOOP_COCKPIT_CALLBACK` zulassen, etwa `https://home.example.org/cockpit/cashloop/callback`. Ohne diese Einstellung bleibt die Integration aus. Verwende nur eine vertrauenswürdige eigene Instanz.

Starte die Verbindung im Tagescockpit, prüfe auf der Cashloop-Freigabeseite das Konto und den angezeigten Zielhost und bestätige den Lesezugriff. Unter **Einstellungen → Tagescockpit → Tagescockpit trennen** kannst du ihn unabhängig von ChatGPT widerrufen.

Der eigene OAuth-Scope `cashloop.briefing.read` stellt nur das Werkzeug `tagescockpit` bereit. Es liefert Tagesdatum, Vergleichsmonat, Veränderung des erfassten eigenen Vermögens in Cent und die Anzahl heutiger Ausgänge ohne Umbuchungen. Bei fehlenden oder fortgeschriebenen Kontosalden und wechselnder Kontenzahl bleibt die Veränderung leer. Bereits zugestellte Briefings bleiben beim Empfänger.

Die alternative Freigabe `cashloop.insights.read` erfordert eine neue Zustimmung. Sie ergänzt sechs Monatswerte mit Datenqualität und Kontenzahl, die Summe möglicher Artikelhonorare im laufenden Monat und die Preisdifferenz bei drei vollständigen Vormonaten mit je einer Abbuchung vom gleichen Konto in gleicher Kategorie beim gleichen Empfänger und identischen ersten beiden Beträgen. Die Erkennung verwendet Buchungstexte nur innerhalb von Cashloop. Sie beweist weder ein Abo noch eine Honorarzahlung. Alte Tokens behalten ihren Umfang.
