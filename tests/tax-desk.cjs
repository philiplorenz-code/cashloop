// Only on an empty, isolated Cashloop at this loopback origin.
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const base = "http://127.0.0.1:18891";
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.accept());
  p.setDefaultTimeout(4500);
  const tab = (k) => p.click('[data-go="tax-tab:' + k + '"]');
  const fill = (k, v) => p.fill('[name="' + k + '"]', v);
  const layout = async () => {
    for (const width of [320, 390, 1280]) {
      await p.setViewportSize({ width, height: 844 });
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        "overflow " + width,
      );
    }
  };
  try {
    await p.goto(base + "/steuern");
    await p.fill("#name", "Steuertest");
    await p.fill("#password", require("node:crypto").randomUUID());
    await p.locator("form button").first().click();
    await p.waitForSelector("nav");
    await p.goto(base + "/steuern");
    await fill("Title", "Zahlung prüfen");
    await fill("Due", "2027-01-10");
    await p.check('[name="day7"]');
    await p.click('form[data-tax="case"] button[type="submit"]');
    await p.waitForSelector('[data-go^="tax-open:"]');
    await layout();
    await tab("office");
    await fill("To", "kanzlei@example.invalid");
    await p.click('[value="sent"]');
    await p.getByText(/Extern verschickt/).waitFor();
    await p.fill('[data-tax="reply"] textarea', "Nachweis fehlt");
    await p.click('[data-tax="reply"] button');
    await p.getByText(/Antwort erfasst/).waitFor();
    await layout();
    await tab("docs");
    await p.setInputFiles('[name="file"]', {
      name: "Test.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Fällig bis zum 15.01.2027 <script>Prüfen</script>"),
    });
    await p.click('[data-tax="read"] button');
    await p.waitForSelector("pre");
    await p.click('[data-go="tax-hint:0"]');
    assert.equal(await p.inputValue('[name="Due"]'), "2027-01-15");
    await tab("check");
    await p.selectOption("#tax-year", "2026");
    await fill("Base", "40000");
    await fill("Profit", "10000");
    await fill("WageTax", "7000");
    await p.click('[data-tax="check"] button[type="submit"]');
    await p.getByText("Tarifliche Jahressteuer").waitFor();
    await layout();
    await p.goto(base + "/artikel");
    await p.waitForSelector("form[data-articles]");
    await layout();
    assert.deepEqual(errors, []);
    console.log(
      "Steuerbereich, lokaler Beleg, Kanzleiverlauf, Artikel und mobile Breiten geprüft.",
    );
  } catch (e) {
    console.error(errors, (await p.locator("body").innerText()).slice(0, 800));
    throw e;
  } finally {
    await browser.close();
  }
})();
