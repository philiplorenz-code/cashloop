const assert = require("node:assert/strict");
const { webkit, chromium } = require("playwright-core");
(async () => {
  for (const engine of [webkit, chromium]) {
    const browser = await engine.launch(
      engine === webkit
        ? { executablePath: process.env.WEBKIT_PATH }
        : { channel: "chrome" },
    );
    try {
      const p = await browser.newPage({
        isMobile: true,
        hasTouch: true,
        viewport: { width: 390, height: 844 },
      });
      const failures = [];
      p.on("pageerror", (err) => failures.push(err.message));
      p.on("console", (msg) => {
        if (/content security policy/i.test(msg.text()))
          failures.push(msg.text());
      });
      await p.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.pathname === "/api/me")
          return route.fulfill({ json: { setup: false } });
        if (url.pathname !== "/") return route.abort();
        return route.continue();
      });
      const result = await p.goto("http://127.0.0.1:18787/");
      assert.match(
        result.headers()["content-security-policy"],
        /script-src 'sha256-/,
      );
      await p.waitForSelector("#login", { timeout: 5000 });
      assert.equal(
        await p.locator("script[src],link[rel=stylesheet]").count(),
        0,
      );
      assert.deepEqual(failures, []);
      await p.route("**/api/me", (route) => route.abort());
      await p.reload();
      await p.getByText("Start fehlgeschlagen").waitFor({ timeout: 5000 });
      console.log(
        engine.name(),
        "offline assets and failed session request passed",
      );
    } finally {
      await browser.close();
    }
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
