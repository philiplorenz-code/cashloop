# bunq verbinden

Cashloop ruft Konten, Salden und Zahlungen ab. Der Adapter kann keine Zahlungen auslösen. Die Freigabe bei bunq kann trotzdem umfassendere Rechte enthalten. Prüfe die in der Bank-App angezeigten Berechtigungen vor der Bestätigung. Der Adapter nutzt die produktiven bunq-Endpunkte. Die automatisierten Tests verwenden ausschließlich simulierte Antworten.

## Einrichtung

1. Öffne in Cashloop **Einstellungen → bunq** über deine feste HTTPS-Adresse. Für lokale Tests akzeptiert Cashloop auch die Loopback-Adresse auf dem Server. Ob bunq deine Rücksprungadresse zulässt, hängt von der Registrierung ab.
2. Kopiere die angezeigte Rücksprungadresse mit dem Pfad `/auth/bunq`. [Registriere einen OAuth-Client bei bunq](https://doc.bunq.com/basics/authentication/oauth/register-oauth-client) und hinterlege dort exakt diese Adresse einschließlich Port. Dazu brauchst du Zugang zur bunq-Entwicklerumgebung. Eine OpenAPI-Datei allein enthält diese Zugangsdaten nicht.
3. Trage Client-ID und Client Secret direkt in Cashloop ein und wähle **Zugang speichern → Bei bunq freigeben**. Gib niemals deine Bank-PIN ein. Bestätige die Freigabe bei bunq und kehre innerhalb von zehn Minuten im selben Browser zurück.
4. Wähle die gewünschten Konten aus, tippe auf **Auswahl speichern** und dann auf **Jetzt abrufen**. Vergleiche zunächst die neuesten Buchungen mit der Bank-App und deinem Finanzguru-Export. Aktiviere bei Bedarf **Stündlich abrufen** und speichere erneut. Dafür muss der Cashloop-Server laufen.
5. **Verbindung löschen** entfernt die lokal gespeicherten Zugangsdaten, Kontenliste und den Zeitplan. Entziehe die Berechtigung zusätzlich direkt bei bunq. Bereits importierte Buchungen und ihre Zuordnungen bleiben in Cashloop.

## Grenzen und Datenabgleich

- Cashloop liest zur Auswahl die verfügbaren aktiven EUR-Konten mit IBAN und deren Salden. Nur für ausgewählte Konten ruft es Zahlungen ab. Die Übersicht zeigt jeweils die letzten vier Stellen der IBAN.
- Der erste Abruf je Konto berücksichtigt die letzten 90 Tage, weitere Abrufe beginnen drei Tage vor dem letzten erfolgreichen Lauf. Die Uhrzeit der Zahlung wird in die Berliner Zeitzone umgerechnet. Bei einem Fehler bleiben der vorherige Datenstand und die Abrufzeit erhalten. Pro Liste gilt eine Obergrenze von 50 Seiten zu 200 Einträgen.
- Jede bunq-Zahlung erhält eine stabile Kennung. Der Finanzguru-Abgleich benötigt dasselbe Referenzkonto, denselben Tag und Betrag sowie eine übereinstimmende Gegen-IBAN oder bei fehlender Gegen-IBAN denselben Namen. Pro Finanzguru-Zeile wird höchstens eine bunq-Zahlung ersetzt. Abweichende Kontoreferenzen, Namen oder Buchungstage können zu Doppelungen führen. Bei mehreren identischen Zahlungen ist die einzelne Zuordnung nicht eindeutig.
- Finanzguru liefert bei Treffern Kategorien und weitere Buchungsdetails. Neue Bankbuchungen beginnen ohne passende Regel als **Unsortiert**. Umbuchungen werden anhand eigener aktiver bunq-IBANs erkannt. Der Abruf ergänzt neue Zahlungen. Nachträgliche Änderungen an bereits übernommenen Bankzahlungen werden nicht automatisch nachgeführt.
- OAuth-Zugänge und Installationsschlüssel liegen verschlüsselt je Cashloop-Benutzer in der Datenbank. Schütze Datenverzeichnis, Schlüssel und Backups. Vermeide Protokolle mit vollständigen Callback-URLs am Reverse Proxy.

Technische Referenzen bei bunq sind der [OAuth-Ablauf](https://doc.bunq.com/basics/authentication/oauth), der [Token-Austausch](https://doc.bunq.com/basics/authentication/oauth/handle-the-authorization-code), die [Benutzersitzung](https://doc.bunq.com/basics/authentication/oauth/use-the-access-token-to-get-a-user-session), die [Anfrageheader](https://doc.bunq.com/basics/headers) und die [Seitennavigation](https://doc.bunq.com/basics/pagination).
