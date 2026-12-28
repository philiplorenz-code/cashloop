<h1 align="center"><img src="cashloop/static/icon.svg" width="40" alt=""> Cashloop</h1>

<p align="center">
  Mit Cashloop siehst du, wohin dein Geld fließt und welche Abbuchungen noch anstehen.<br>
  <a href="https://me.philiplorenz.com/projekte/cashloop">Cashloop in Bildern</a> ·
  <a href="#lokal-ausprobieren">Installation</a> ·
  <a href="docs/schnellstart.md">Erste Schritte</a> ·
  <a href="docs/handbuch.md">Handbuch</a>
</p>

![Ausgaben im Dezember nach Kategorie und im Vergleich der letzten sechs Monate](docs/ausgaben.png)

<p align="center">
  <img src="docs/finanzcheck-mobil.png" width="31%" alt="Finanzcheck mit Vermögensverlauf und einem Hinweis auf steigende Fixkosten">
  <img src="docs/kalender-mobil.png" width="31%" alt="Zahlungskalender mit anstehenden Abbuchungen und 30-Tage-Prognose">
  <img src="docs/chat-mobil.png" width="31%" alt="Der lokale Chat zeigt, wie viel du für Lebensmittel ausgegeben hast">
</p>

<details>
<summary>Mehr Screenshots mit Beispieldaten ansehen</summary>

![Weg des Gehalts auf Haushaltskonto, Freizeitkonto und Tagesgeld](docs/kontenfluesse.png)

![Zahlungskalender mit Monatsansicht und Prognose](docs/kalender.png)

![Verlauf von eigenem Vermögen und Gesamtwert](docs/vermoegen.png)

![Finanzcheck mit Hinweisen auf steigende Fixkosten und einen neuen Höchststand beim Vermögen](docs/finanzcheck.png)

</details>

## Lokal ausprobieren

```sh
git clone https://github.com/philiplorenz-code/cashloop.git
cd cashloop
docker compose up -d --build --wait
```

[Cashloop öffnen](http://127.0.0.1:8787/) und das erste Konto einrichten, bevor andere Zugriff erhalten. Unter **Eingang** einen Finanzguru-Export hochladen oder unter **Konten** einen Kontostand eintragen.

[macOS](docs/handbuch.md#auf-dem-mac-starten) · [iPhone](shortcuts/README.md) · [ChatGPT](docs/mcp.md) · [Betrieb und Backups](docs/betrieb.md) · [Helm](deploy/cashloop) · [Monitoring](docs/monitoring.md) · [Tests](docs/handbuch.md#tests)
