# Cashloop in Grafana

Das private Betriebsdashboard hat die UID `home-svc-cashloop`. Keine Salden, Belegtexte, Benutzer oder Kontonamen in Grafana. Die App schreibt JSON nach stdout. Die Homelab-Pipeline normalisiert die Ereignisse vor der Ablage in Loki. Nur freigegebene Kategorien gehören in Labels. Details zu einem konkreten Import bleiben in der App.

Im Homelab setzt das Deployment `CASHLOOP_METRICS_LISTEN=:9091`. Prometheus nutzt den PodMonitor `monitoring/app-cashloop`. Der bestehende Service bleibt auf 8787. Eine eigene NetworkPolicy lässt ausschließlich den Prometheus-Pod zum Metrikport durch. Im eigenständigen Helm-Chart ist `metrics.enabled` standardmäßig aus. Vor Aktivierung den Port durch eine Ingress-Policy absichern. Weder Service noch Ingress sollen die Metriken veröffentlichen.

- Bei **AppMetricsMissing** den Pod, dessen Label `app.kubernetes.io/name=cashloop`, den benannten Port `metrics`, die NetworkPolicy und die Prometheus-Zielerkennung prüfen. Ein direkter Zugriff auf dem Webport muss 404 ergeben.
- Bei gehäuften 5xx im Dashboard den betroffenen Zeitraum auswählen, Fehler nach Route auswerten und die Ereignisse in Loki prüfen. 401 beim ersten MCP-Verbindungsversuch ist erwartbar.
- Fehlerhafte Jobs unter Eingang → Automatisierungen prüfen. Wartend ist kein Erfolg. Die Zeit des letzten erfolgreichen gespeicherten Workflows bleibt über Neustarts erhalten. 0 bedeutet noch kein Erfolg, −1 eine gescheiterte Datenbankabfrage. Ohne ausgeführte Jobs oder Importe können zugehörige Reihen fehlen.
- Für einen lokalen Test im Go-Modul `go test ./... && go vet ./...` ausführen. Für einen privaten Abruf mit der isolierten Kubeconfig `kubectl --context local-cluster -n cashloop port-forward --address 127.0.0.1 deployment/cashloop 19091:9091` verwenden. Der Endpunkt ist dann unter `http://127.0.0.1:19091/metrics` erreichbar.
- Zum Abschalten im GitOps-Repository PodMonitor, Alarmregeln, Metrik-Freigabe, Port und Umgebungsvariable gemeinsam entfernen. Für die Logsammlung Cashloop in der Alloy-Discovery und dem zugehörigen Namespace-RBAC entfernen. Der private Webzugriff bleibt unabhängig davon.


## Datenqualität und Automatisierung

Die zweite Ansicht hat die UID `home-cashloop-quality`. Die Bereitstellung der Dashboards und Alarmregeln gehört zur jeweiligen privaten Infrastruktur. Der Dienst liefert alle 15 Minuten die folgenden Messwerte. Als einziges fachliches Label ist eine fest definierte Prüfart erlaubt. Auch aggregierte Warnungen können bei einer einzelnen Person Rückschlüsse zulassen. Den Endpunkt und beide Dashboards privat halten.

- `cashloop_quality_items` zählt offene Fälle über die Profile hinweg. Eine nicht konfigurierte Quelle hat keine Reihe. `cashloop_quality_warning` ist 1, wenn mindestens ein Profil die eigene Schwelle überschreitet.
- `cashloop_quality_oldest_timestamp_seconds` liefert den ältesten letzten Erfolg verbundener Quellen. 0 bedeutet unbekannt. Für ältere Notion-Importe liegt nur das Datum vor. `cashloop_quality_checked_timestamp_seconds` markiert den letzten vollständig erfolgreichen Durchlauf. `cashloop_quality_errors` meldet Probleme bei der Auswertung oder Push-Zustellung.
- Bei **CashloopQualityUnavailable** zuerst den letzten Prüflauf und die Verbindung zum Push-Dienst prüfen. Bei **CashloopWorkflowFailed** oder **CashloopImportsFailed** den letzten erfolgreichen Lauf mit dem Eingang abgleichen. Auch technische 5xx und fehlende Metriken haben eigene Alarme.
- Bei **CashloopQualityWarning** im Finanzcheck die Quelle und Schwelle prüfen. Voreinstellungen sind 24 Stunden für bunq, 48 Stunden für Notion und 30 Tage für Lexware. Bei mehr als zehn Buchungen ohne Kategorie, Kundenzahlungen ohne Zuordnung ab sieben Tagen und fehlenden Gewerbebelegen ab 14 Tagen die Zuordnungen kontrollieren. Für offene Artikel gelten 30 Tage seit der ersten beobachteten Veröffentlichung ab Einführung dieser Prüfung. Steueraufgaben und Kanzleiantworten zählen ab dem Tag nach dem Termin, Quartalsberichte bei aktivierter Automatik ab Quartalsbeginn bis zum ersten Bericht.
- Finanzbeträge, Kontonamen und persönliche Finanzhinweise sind ausschließlich über die angemeldete App verfügbar. Die Abschlusszahlung und Steuerdeckung bleiben ohne ausreichende Unterlagen offen. Der Gehaltshinweis setzt zwei aufeinanderfolgende Monatszahlungen desselben Zahlers voraus. Fehlende Importe können Warnungen auslösen. Der Entnahmevergleich verwendet den Durchschnitt aus drei vollen Monaten nach der gewerblichen Rücklagenannahme.

## Importergebnisse und KI

Der private Endpunkt liefert zusätzlich zu den HTTP-Zählern folgende Werte.

| Metrik | Interpretation |
| --- | --- |
| `cashloop_excel_total` | `committed` für gespeicherte Exporte, `duplicate` für bekannte Dateien, `rejected` für ungültige Exporte und `failed` für technische Fehler |
| `cashloop_booking_rows_total` | `new` und `existing` zählen Zeilen aus erfolgreich verarbeiteten neuen Dateien. `duplicate` zählt die ursprüngliche Zeilenzahl erneut eingereichter Dateien. |
| `cashloop_ai_requests_total` | Versuche mit hinterlegter Verbindung, getrennt nach `success`, `failed` und `limited` |
| `cashloop_ai_tokens_total` | Vom Anbieter gemeldete Eingabe- und Ausgabetoken. Bei abgebrochenen Streams kann die Verbrauchsmeldung fehlen. |

Ein fehlerhafter Export wird vollständig zurückgerollt. Deshalb zählt Cashloop abgewiesene Dateien und schreibt ihnen keine geschätzte Zeilenzahl zu. Bei Abweichungen zuerst das Ergebnis im Eingang und danach die Dateizähler prüfen. Ein erneuter Import kann fehlende Details ergänzen.

Für Chat, Vertragsanalyse und Steuerfragen gilt gemeinsam pro Profil ein Limit von fünf Versuchen je Kalenderminute und 50 je UTC-Tag. Die Reservierung in SQLite übersteht Neustarts. Auch abgebrochene Anfragen verbrauchen einen Versuch. Die Ausgabe ist auf 4.096 Token je Anfrage begrenzt. Diese Grenzen steuern die Nutzung und garantieren keinen Euro-Höchstbetrag. Fehlende Verbrauchsdaten bleiben unbekannt. Die Metriken enthalten weder Kontonamen noch Fragen oder Antworten.
