# Betrieb und Datenübernahme

## Lokale Installation

Die App läuft in einer eigenen Colima-VM. Der Dienst bindet Port 8787 an die Loopback-Adresse des Mac. Das Compose-Volume `cashloop_cashloop-data` enthält die Datenbank einschließlich Belegbildern und den Schlüssel für Integrationsdaten. Das Original-XLSX wird beim normalen Upload nur im Speicher verarbeitet. Eine bewusst lokal abgelegte Kopie unter `data/private/` liegt außerhalb des Docker-Volumes und gehört nicht zu einem Volume-Backup.

Bei einem neuen, leeren Volume kann vor der ersten Kontoerstellung optional ein einzelner Export direkt eingelesen werden. Die Datei unter `data/private/` ablegen. Der folgende Aufruf erzeugt genau einmal einen persönlichen Einrichtungscode und blockiert die freie Registrierung. Kein existierendes Konto kann damit überschrieben werden. Nach einem Importfehler bleibt der Code gültig und die Datei lässt sich später im Eingang korrigiert hochladen.

```sh
(
  umask 077
  set -C
  docker --context colima-cashloop compose exec -T cashloop cashloop seed < data/private/export.xlsx > data/private/Einrichtungscode.txt
)
```

Bei der Erstanmeldung eigenen Benutzernamen und Passwort festlegen und den Code einfügen. Der Code verfällt nach erfolgreicher Einrichtung. Anmeldedaten im Passwortmanager speichern. Aktuell gibt es keine automatische Passwortwiederherstellung.

## Ressourcen und Updates

Der Container baut die Anwendung mit Go und CGO für SQLite. Im Laufzeit-Image liegen die ausführbare Datei mit eingebetteter Weboberfläche sowie die Werkzeuge für Bonfotos. Der Dienst liest die Tabelle zeilenweise und schreibt alle Buchungen eines Imports in einer Transaktion. Er sendet die Buchungsliste in Blöcken an den Browser. Der Browser hält die vollständige Historie für lokale Filter im Speicher.

`GOMEMLIMIT=128MiB` ist ein weiches Ziel für die Go-Laufzeit. SQLite, die Bildverarbeitung und Tesseract belegen zusätzlichen Speicher. Die Passwortprüfung verwendet vorübergehend 64 MiB pro Vorgang. Anmeldungen und Importe werden jeweils nacheinander verarbeitet. Der Container begrenzt die Go-Ausführung auf zwei logische Prozessoren und die Bildwerkzeuge auf einen Thread. Die Colima-VM hat einen eigenen Ressourcenbedarf.

Vor dem Wechsel von der Python-Version das Volume sichern. Das Datenbankschema, die Passwort-Hashes und das Format der verschlüsselten Verbindungen bleiben erhalten. Bei einem vorhandenen Volume genügt der normale Build mit anschließendem Compose-Start. Kein erneuter Erstimport erforderlich.

## Sichern und übertragen

Die Datenbank enthält im Klartext lesbare Finanzdaten. Verbindungstokens sind separat verschlüsselt, der Schlüssel liegt auf demselben Volume. Das vollständige Volume daher wie private Finanzdaten behandeln. Keine unverschlüsselten Kopien in Git, öffentliche Speicher oder Container-Images legen. Auf dem Ziel ein verschlüsseltes Speichermedium mit geeigneten Zugriffsrechten verwenden.

Für eine konsistente Offline-Kopie den Dienst stoppen und das gesamte Verzeichnis einschließlich Schlüssel und eventueller SQLite-Nebendateien sichern. Das Beispiel schreibt eine private Kopie in das von Git ausgeschlossene Verzeichnis. Sie ersetzt kein Backup auf einem unabhängigen Datenträger.

```sh
(
  set -eu
  umask 077
  mkdir -p data
  backup=$(mktemp -d data/backup.XXXXXXXX)
  docker --context colima-cashloop compose stop cashloop
  trap 'docker --context colima-cashloop compose start cashloop' EXIT
  docker --context colima-cashloop compose cp cashloop:/data/. "$backup/"
)
```

Vor der Wiederherstellung das Ziel stoppen, eine sichere Kopie des bisherigen Volumes anlegen und die komplette Sicherung in ein leeres Volume übernehmen. Den Zugriff für UID und GID 10001 sicherstellen. Nur eine Instanz mit aktivem Mailversand betreiben. Ein Löschen des Docker-Volumes oder der Colima-VM entfernt die darin liegenden Daten.

## Kubernetes vorbereiten

Das [Helm-Chart](../deploy/cashloop/) erzeugt ein Deployment mit einer Replik, einen internen Service und einen 10-GiB-PVC. SQLite benötigt ein Dateisystem mit zuverlässigen Dateisperren. Lokale oder blockbasierte persistente Volumes verwenden. Die Strategie Recreate vermeidet parallele Schreiber während eines Updates. Der PVC wird beim Entfernen des Releases aufbewahrt.

1. Das Image für die Architektur des Zielclusters bauen und in einer eigenen privaten Registry mit festem Versions-Tag bereitstellen. Auf dem Mac entsteht standardmäßig ein ARM-Image.
2. Speicherklasse, Namespace und ggf. Registry-Zugriff festlegen. Rendering vor der Installation prüfen. Die Standardadresse ist für Port-Forwarding vorgesehen.
3. Bei einer Migration die Quelle stoppen, den Ziel-Pod auf null skalieren, die vollständige Sicherung in den gemounteten PVC kopieren und den Ziel-Pod erst danach starten. Anmeldung und Datenbestand lokal über Port-Forwarding prüfen. Erst dann eine private HTTPS-Route freigeben und die externe Origin exakt setzen. Für einen reinen Wechsel des Hosts ChatGPT erneut überprüfen. Die lokale OAuth-Rückleitung funktioniert über eine entfernte Webadresse nicht automatisch.

```sh
helm lint deploy/cashloop
helm template cashloop deploy/cashloop --set image=registry.example.invalid/cashloop:VERSION --set origin=https://cashloop.example.invalid
```

Das Chart enthält weder Ingress noch Zertifikate oder Registry-Zugangsdaten. Die App wurde lokal mit Docker getestet. Eine Installation im Zielcluster und ein Restore-Test dort stehen aus.

## Abnahme vor dem Versionswechsel

`GET /live` antwortet mit HTTP 204, solange der Webprozess Anfragen annimmt. `GET /health` prüft zusätzlich den Zugriff auf die Benutzertabelle und liefert bei Erfolg HTTP 200. Erst ein Image mit beiden Endpunkten bereitstellen, dann die Liveness-Probe auf `/live` umstellen. Beim Rückbau Image und passende Probe gemeinsam zurücksetzen. Vor einem Schemawechsel eine konsistente Kopie behalten.

Mit `(cd cashloop && go test -count=1 -run '^TestRestore$')` eine isolierte Wiederherstellung mit Testdaten ausführen. Die Probe erstellt eine SQLite-Kopie, übernimmt die Schlüsseldatei und prüft Integrität, Entschlüsselung, Anmeldung, Buchungen und erneuten Import. Sie kontaktiert keine externe Integration.

Eine echte Sicherung separat in einem leeren, verschlüsselten Arbeitsbereich ohne ausgehende Netzwerkverbindung prüfen. Vor dem Start Schlüssel und Datenbank zusammen wiederherstellen. Mit einem berechtigten Testkonto anmelden, eine bekannte Buchung und den zugehörigen Beleg prüfen. Nur Zeitpunkt, Stand der Sicherung und Ergebnis protokollieren. Die Testkopie anschließend entfernen. Eine erfolgreiche synthetische Probe sagt nichts über das Alter oder die Lesbarkeit der letzten externen Sicherung aus.
