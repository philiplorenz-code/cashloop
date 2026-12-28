const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { exportInvoices } = require("../scripts/lexware-export.cjs");

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ acceptDownloads: true });
    const origin = "https://lexware.invalid";
    const config = {
      settings: "Einstellungen",
      export: "Export",
      more: "Weitere Exporte",
      panel: "Listen",
      fromLabel: "Von",
      toLabel: "Bis",
      from: "2026-03-01",
      to: "2026-03-31",
      download: "Ausgangsrechnungen",
    };
    let payload =
      "Rechnungsnummer;Kunde;Rechnungsdatum;Brutto\nRE-01;Beispiel;2026-03-01;119,00\n";
    await page.route(origin + "/", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<button onclick="menu.hidden=false">Einstellungen</button><a id="menu" hidden href="#export" onclick="tab.hidden=false">Export</a><button role="tab" id="tab" hidden onclick="panel.hidden=false">Weitere Exporte</button><section aria-label="Listen" id="panel" hidden><label>Von <input type="date"></label><label>Bis <input type="date"></label><button onclick="document.getElementById(\'csv\').click()">Ausgangsrechnungen</button><a hidden id="csv" href="/export.csv">CSV</a></section>',
      }),
    );
    await page.route(origin + "/export.csv", (route) =>
      route.fulfill({
        headers: {
          "Content-Type": "text/csv",
          "Content-Disposition": 'attachment; filename="export.csv"',
        },
        body: payload,
      }),
    );
    await page.goto(origin);
    assert.equal(
      (await exportInvoices(page, config, origin)).toString(),
      payload,
    );
    assert.equal(await page.getByLabel("Von").inputValue(), config.from);
    assert.equal(await page.getByLabel("Bis").inputValue(), config.to);
    payload = "Unerwartete Datei";
    await assert.rejects(
      exportInvoices(page, config, origin),
      /Rechnungsliste/,
    );
    await assert.rejects(
      exportInvoices(page, config),
      /angemeldeten Lexware-Konto/,
    );
    console.log(
      "Lexware export flow, dates, validation and origin checks passed",
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
