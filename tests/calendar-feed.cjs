// Use a fresh tmpfs-backed test instance only.
const { chromium, webkit } = require("playwright-core");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const base = "http://127.0.0.1:18789";
(async () => {
  const pw = randomUUID();
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(
      engine === webkit
        ? { executablePath: process.env.WEBKIT_PATH }
        : { channel: "chrome" },
    );
    try {
      const p = await browser.newPage({
        isMobile: true,
        viewport: { width: 390, height: 844 },
      });
      p.setDefaultTimeout(9000);
      p.on("dialog", (d) => d.accept());
      const errors = [];
      p.on("pageerror", (e) => {
        errors.push(e.message);
        console.error(e.message);
      });
      await p.goto(base);
      await p.fill("#name", "feed-test");
      await p.fill("#password", pw);
      await p.locator("form button").first().click();
      await p.waitForSelector("nav");
      await p.goto(base + "/kalender#steuern");
      await p.waitForSelector("#cal-year");
      const y = await p.evaluate(() =>
        String(Number(state.today.slice(0, 4)) + 1),
      );
      await p.selectOption("#cal-year", y);
      await p.check("#cal-enabled");
      const q = (n) =>
        p.locator('[data-quarter="' + y + "-Q" + n + '"] input[type="number"]');
      await q(1).fill("0");
      await q(2).fill("900.01");
      const layout = async () => {
        for (const width of [320, 375, 390, 430, 768, 1280]) {
          await p.setViewportSize({ width, height: 820 });
          assert.equal(
            await p.evaluate(
              () => document.documentElement.scrollWidth > innerWidth,
            ),
            false,
            "overflow at " + width,
          );
        }
      };
      await layout();
      await p.click("#cal-tax-form button[type=submit]");
      await p.waitForSelector(".cal-saved");
      await p.click(".cal-actions .link");
      await p.waitForSelector(".calendar-details");
      assert.match(
        await p.locator(".calendar-details").textContent(),
        /ESt Q2/,
      );
      await p.goto(base);
      await p.goto(base + "/kalender#abo");
      await p.waitForSelector("#cal-feed-form");
      await p.uncheck("#cal-amounts");
      await p.click("#cal-feed-form button[type=submit]");
      await p.waitForSelector("#cal-url");
      const url = await p.inputValue("#cal-url");
      const get = async (url) => fetch(url);
      const response = await get(url);
      assert.equal(response.status, 200);
      const text = await response.text();
      assert(!text.includes(y + "-Q1"));
      assert(text.includes(y + "-Q2"));
      assert(!text.includes("900\\,01"));
      await layout();
      await p.check("#cal-amounts");
      await p.click("#cal-feed-form button[type=submit]");
      await p.waitForFunction(() => state.calendar.amounts);
      assert((await (await get(url)).text()).includes("900\\,01"));
      await p.click('[data-cal="revoke"]');
      await p.waitForFunction(() => !state.calendar.active);
      assert.equal((await get(url)).status, 404);
      await p.uncheck("#cal-amounts");
      await p.click('[data-cal="tax"]');
      await p.selectOption("#cal-year", y);
      assert.equal(Number(await q(1).inputValue()), 0);
      assert.equal(Number(await q(2).inputValue()), 900.01);
      assert.deepEqual(errors, []);
      console.log(engine.name(), "calendar test passed");
    } finally {
      await browser.close();
    }
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
