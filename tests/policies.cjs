// Use only against a fresh disposable local container with a tmpfs database.
const { chromium, webkit } = require("playwright-core");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs"),
  path = require("node:path");
(async () => {
  const password = randomUUID();
  let pdf, scan;
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(
      engine === webkit
        ? { executablePath: process.env.WEBKIT_PATH }
        : { channel: "chrome" },
    );
    try {
      const p = await browser.newPage({
        viewport: { width: 375, height: 812 },
        isMobile: true,
      });
      p.setDefaultTimeout(7500);
      p.on("pageerror", (e) => console.error(e.message));
      p.on("dialog", (d) => d.accept());
      if (!pdf) {
        const doc = await browser.newPage();
        await doc.setContent(
          '<p style="font:30px sans-serif">BU-Rente monatlich 2.150,00 EUR ab Anerkennung.</p>',
        );
        pdf = await doc.pdf();
        scan = await doc.locator("p").screenshot();
        await doc.close();
      }
      const idle = async () => {
        await p.waitForSelector("main:not(.busy)");
        const err = await p
          .locator(".error")
          .textContent({ timeout: 100 })
          .catch(() => "");
        assert.equal(err, "");
        for (const width of [320, 390, 768, 1280]) {
          await p.setViewportSize({ width, height: 820 });
          assert.equal(
            await p.evaluate(
              () => document.documentElement.scrollWidth > innerWidth,
            ),
            false,
            "overflow at " + width,
          );
        }
        await p.setViewportSize({ width: 375, height: 812 });
      };
      const click = async (s) => {
        await p.locator(s).first().click();
        await idle();
      };
      await p.goto("http://127.0.0.1:18787/vorsorge");
      await p.fill("#name", "policytest");
      await p.fill("#password", password);
      await p.locator("form button").first().click();
      await p.waitForSelector("#policy-panel");
      await idle();
      await click('[data-go="policy-new"]');
      await p.fill("#policyName", "Testvertrag " + engine.name());
      await p.setInputFiles('[name="files"]', [
        { name: "Police.pdf", mimeType: "application/pdf", buffer: pdf },
        { name: "Scan.png", mimeType: "image/png", buffer: scan },
      ]);
      await click("#policy-editor button[type=submit]");
      assert.match(
        await p.locator("#policy-editor pre").first().textContent(),
        /2.150,00/,
      );
      assert.match(
        await p.locator("#policy-editor pre").last().textContent(),
        /2.150/,
      );
      await click('[data-go="policy-share"]');
      assert.match(
        await p.locator("textarea[readonly]").inputValue(),
        /vorsorge_lesen/,
      );
      await click('[data-go="policy-revoke"]');
      await p.fill('[name="bu"]', "2150");
      await p.fill('[name="start"]', "2020-01-01");
      await p.fill('[name="end"]', "2049-12-31");
      await p.check('[name="confirmed"]');
      await click('[value="finish"]');
      await p.fill("#policy-need", "3000");
      await p.fill("#policy-delay", "3");
      const out = () => p.locator("#policy-outcome").textContent();
      assert.match(await out(), /850/);
      assert.match(await out(), /9.000/);
      await p.fill("#policy-when", "2050-01-01");
      assert.match(await out(), /fehlt/);
      assert.equal(await p.evaluate(() => fundValue(1000, 100, 10, 0)), 13000);
      await click(".policy-row");
      await click('[data-go="policy-delete"]');
      if (engine === chromium && process.env.LEXWARE_TEST_DIR) {
        const dir = process.env.LEXWARE_TEST_DIR;
        const files = fs
          .readdirSync(dir)
          .filter((f) => f.endsWith(".zip"))
          .map((f) => path.resolve(dir, f));
        await p.goto("http://127.0.0.1:18787/rechnungen");
        for (let i = 0; i < 2; i++) {
          await p.setInputFiles("#invoiceFile input", files);
          await click("#invoiceFile button");
          const summary = await p.locator("#invoiceConfirm").textContent();
          assert(
            summary.includes("117 Treffer") &&
              summary.includes("4 ohne Bezahldatum"),
          );
          await click("#invoiceConfirm button");
          assert.equal(await p.locator(".invoice-row").count(), 117);
          await p.waitForSelector("#lex-year");
          assert.equal(await p.locator("#lex-year option").count(), 4);
          assert.equal(await p.locator(".lex-metrics strong").count(), 3);
          assert.equal(await p.locator("[data-lex-month]").count(), 12);
          await p.selectOption("#lex-year", { index: 1 });
          await p.click('[data-lex-month="02"]');
          assert.equal(await p.inputValue("#lex-month"), "02");
          await p.selectOption("#lex-year", { index: 0 });
          assert.equal(await p.inputValue("#lex-month"), "");
          await p.check("#invoice-unchecked");
          assert.equal(await p.locator(".invoice-row:visible").count(), 4);
          await p.uncheck("#invoice-unchecked");
          assert.equal(await p.evaluate(() => state.bookings.length), 0);
          assert.equal(
            await p.evaluate(() => u.invoices.filter((b) => b.paidOn).length),
            113,
          );
        }
        console.log("LEXWARE roundtrip passed");
      }
      console.log(engine.name(), "policy workflow passed");
    } finally {
      await browser.close();
    }
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
