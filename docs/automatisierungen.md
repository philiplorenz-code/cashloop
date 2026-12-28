# Automatisierungen und Lexware Office

Unter **Eingang → Automatisierungen** findest du manuelle Läufe und die
letzten Ergebnisse. Der Schalter in der bunq-Kontenauswahl aktiviert den
stündlichen Abruf. Die Paperless-Prüfung lässt sich alle sechs Stunden
ausführen. Teile in Paperless ausschließlich die relevanten Unterlagen über
den Tag **cashloop**. Die Dokumentansicht ruft die Belege bei Bedarf ab.

## Lexware-Rechnungen abgleichen

Exportiere in **Lexware Office → Einstellungen → Export → Weitere Exporte** eine
CSV mit Ausgangsrechnungen in EUR. Öffne in Cashloop unter **Eingang →
Automatisierungen** den Rechnungsabgleich. Prüfe Spalten, Vorschau und
Rechnungsart vor dem Übernehmen. Gleiche Rechnungsnummern aktualisieren vorhandene
Daten. Bestätigte Bankzahlungen bleiben verknüpft.

Für den [begleiteten Download von Lexware-Archiven, CSV und ADDISON-Bescheiden](steuern.md) genügt eine manuelle Auswahl im temporären Browserfenster. Das folgende Skript ist eine separate Option für reproduzierbare CSV-Exporte.

## Browserablauf für den regulären Export

Der lokale Playwright-Ablauf ist gegen eine Testoberfläche geprüft. Welche
sichtbaren Beschriftungen dein Lexware-Tarif bereitstellt, muss anhand deines
Kontos geprüft werden. Der Ablauf erwartet eindeutige Bedienelemente und stoppt,
wenn eine Ansicht abweicht. Anmeldung und Zwei-Faktor-Bestätigung erfolgen im
sichtbaren Chrome-Fenster. Für planmäßige unbeaufsichtigte Browserläufe muss die
Zulässigkeit für deinen Lexware-Tarif noch geklärt werden.

Installiere auf dem Mac mit Chrome und Node das Paket playwright-core in einen
lokalen Ordner. Lege eine private JSON-Konfiguration an. Die Beschriftungen
unten sind Beispiele für die erwartete Struktur. Stelle sie auf die im eigenen
Konto tatsächlich angezeigten Namen ein. settings, export und more sind optional.
Öffne die Exportansicht im Browser vor dem Bestätigen im Terminal, wenn du diese
drei Schritte weglässt.

~~~json
{
  "settings": "Einstellungen",
  "export": "Export",
  "more": "Weitere Exporte",
  "panel": "Listen",
  "fromLabel": "Von",
  "toLabel": "Bis",
  "from": "2026-12-01",
  "to": "2026-12-31",
  "download": "Ausgangsrechnungen"
}
~~~

~~~sh
npm install --prefix "$HOME/.local/cashloop-browser" playwright-core
NODE_PATH="$HOME/.local/cashloop-browser/node_modules" node scripts/lexware-export.cjs "$HOME/cashloop-private/lexware.json" "$HOME/cashloop-private/exports"
~~~

Der Ablauf prüft Dateityp, Größe und erkennbare Rechnungsspalten. Importiere die
gespeicherte Datei im Rechnungsabgleich. Cashloop protokolliert die bestätigte
Übernahme in der Laufhistorie.
