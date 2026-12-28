# Web-Push auf dem iPhone

1. Öffne die HTTPS-Adresse deiner Cashloop-Installation in Safari.
2. Wähle im Teilen-Menü **Zum Home-Bildschirm**. Wenn Safari **Als Web-App öffnen** anzeigt, aktiviere diese Option.
3. Öffne Cashloop über sein Symbol und melde dich an. Gehe zu **… → Einstellungen → Push einrichten**.
4. Wähle **Push aktivieren** und bestätige die Berechtigung. Sende danach eine **Testnachricht**. Die Meldung kann im Mitteilungszentrum erscheinen, wenn ein Fokus sie stummschaltet.

Web-Push funktioniert in iOS ab 16.4 für Web-Apps auf dem Home-Bildschirm. Desktop-Browser mit Web-Push können die Funktion ebenfalls nutzen. [Apple-Anleitung für Safari](https://support.apple.com/de-de/guide/iphone/iphea86e5236/ios) · [WebKit-Dokumentation](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)

Importmeldungen lassen sich auf jedem Gerät separat ausschalten. Ein neuer Finanzguru-Import mit neuen Buchungen oder ein neu angenommener Kassenzettel kann eine Meldung auslösen. Sie führt zum Eingang. Auf dem Sperrbildschirm stehen weder Buchungstexte noch Beträge. **Auf diesem Gerät deaktivieren** entfernt die Anmeldung beim Cashloop-Server. Auch eine ausdrückliche Abmeldung in Cashloop entfernt die Push-Anmeldung dieses Browsers.

Der Server speichert die Geräteanmeldungen und die VAPID-Schlüssel verschlüsselt auf dem bestehenden Datenvolume. Er benötigt ausgehendes HTTPS zum Push-Dienst des Browsers. Für iPhones verwendet Cashloop Apples Web-Push-Dienst. Der Service Worker behandelt Push und Mitteilungsklicks. Die Web-App lädt ihre Inhalte weiterhin direkt vom Server.
