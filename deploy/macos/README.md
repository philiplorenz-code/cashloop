# HTTPS im Heimnetz auf macOS

Der optionale Go-Proxy nimmt TLS auf der privaten IPv4-Adresse des Mac entgegen. Er akzeptiert nur die angegebene Netzmaske und Schnittstelle, prüft die Quelladresse und leitet an Cashloop auf `127.0.0.1:8787` weiter. Der Container bleibt auf Loopback. Host und Origin werden zusätzlich in der App geprüft. Beim Wechsel in ein anderes Subnetz beendet sich der Proxy. Ein Gerät in einem anderen Netz mit demselben privaten Adressbereich lässt sich anhand der IP allein nicht unterscheiden.

## Einrichtung

Diese Anleitung setzt das Colima-Profil aus der Projekt-README, ein aktuelles Homebrew-OpenSSL sowie eine bereits geschützte oder abgeschlossene Ersteinrichtung voraus. Im Projektverzeichnis ausführen. Schnittstelle und Netz aus `route -n get default` und `ifconfig` ermitteln. Eine feste DHCP-Zuordnung ist für die IP-Ersatzadresse sinnvoll.

```sh
iface=en1
subnet=192.168.1.0/24
runtime="$HOME/Library/Application Support/Cashloop"
deploy/macos/certificate.sh "$iface"
docker --context colima-cashloop run --rm -v "$PWD/deploy/macos:/src:ro" -w /src golang:1.26-bookworm \
  sh -c 'CGO_ENABLED=0 GOOS=darwin GOARCH=arm64 go build -trimpath -ldflags="-s -w" -o /tmp/cashloop-lan lan.go && cat /tmp/cashloop-lan' > "$runtime/cashloop-lan.new" &&
  chmod 700 "$runtime/cashloop-lan.new" && mv "$runtime/cashloop-lan.new" "$runtime/cashloop-lan"
```

Der Build erzeugt eine Anwendung für Apple Silicon. Bei Intel-Macs `GOARCH=amd64` verwenden. Die folgende Zeile gibt die Einstellung für die lokale, von Git ausgeschlossene `.env` aus. Bei vorhandener Einstellung den Wert ersetzen.

```sh
printf 'CASHLOOP_LAN_ORIGINS=https://%s.local:8787,https://%s:8787\n' \
  "$(scutil --get LocalHostName | tr '[:upper:]' '[:lower:]')" "$(ipconfig getifaddr "$iface")"
```

Nach dem Build der App das Compose-Projekt neu starten und den Proxy testweise im Vordergrund ausführen.

```sh
docker --context colima-cashloop compose up -d --no-build --wait
(cd "$runtime" && ./cashloop-lan -interface "$iface" -network "$subnet")
```

## Betrieb und Zertifikate

Für den automatischen Start bei der Benutzeranmeldung auf dem Mac mini sind die beiden Benutzer-LaunchAgents unter `~/Library/LaunchAgents/` eingerichtet. `local.cashloop.colima` startet einmalig `colima start cashloop --activate=false`. `local.cashloop.lan` startet den Proxy aus dem obigen Arbeitsordner mit den angegebenen Argumenten und `KeepAlive`. Fehlermeldungen liegen dort in `lan.log` und `colima.log`. Keine Router-Portfreigabe einrichten.

Nur `data/lan/Cashloop-Home.cer` über einen vertrauenswürdigen Weg auf die eigenen Geräte übertragen. Der private CA-Schlüssel unter `data/lan/` und der Serverschlüssel im Arbeitsordner des Proxys bleiben auf dem Mac. Geräteseitig nur der eigenen CA vertrauen. Apple erklärt die [Vertrauenseinstellungen auf dem Mac](https://support.apple.com/de-de/guide/keychain-access/kyca11871/mac) und [auf dem iPhone](https://support.apple.com/de-de/102390).

Das Serverzertifikat gilt 365 Tage. Vor Ablauf mit derselben Adresse und demselben Namen erneuern. Der folgende Aufruf verwendet die vorhandene lokale CA. Ihre Laufzeit beträgt fünf Jahre. Bei Namens- oder IP-Wechsel sind die Einschränkungen der CA zu beachten. Die Verbindung über den Rechnernamen bleibt bei einem IP-Wechsel innerhalb des angegebenen Netzes möglich. Für eine neue IP im Zertifikat eine neue CA einrichten und das alte Vertrauen auf allen Geräten entfernen.

```sh
deploy/macos/certificate.sh "$iface" && launchctl kickstart -k "gui/$(id -u)/local.cashloop.lan"
```

Zum Abschalten des LAN-Zugriffs den Dienst mit `launchctl bootout "gui/$(id -u)/local.cashloop.lan"` entladen und seine plist aus dem LaunchAgents-Ordner nehmen. Die lokale Webapp bleibt verfügbar. Die Verbindung zu ChatGPT per OAuth am Server über die lokale Adresse einrichten.

## Zugriff über das Heim-VPN

Für eine zusätzliche private IPv4-Adresse unterstützt der Proxy das optionale Argument `-vpn-client`. Trage es mit der vom Mac gesehenen Quelladresse als zwei weitere Elemente in `ProgramArguments` des lokalen LaunchAgents ein und lade den Dienst neu. Ohne diese Option bleibt der Zugriff auf das konfigurierte LAN begrenzt. Die Ausnahme kann bei Adresswechseln angepasst werden. Bei einem VPN mit gemeinsamer Quelladresse erreichen alle darüber verbundenen Geräte die Anmeldeseite. Verwende die HTTPS-Adresse mit der LAN-IP und installiere das öffentliche Zertifikat wie oben beschrieben.
