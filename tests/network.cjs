// Static app and isolated API. Only synthetic data may produce screenshots.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright-core");
const root = path.join(__dirname, "../cashloop/static");
function fixture() {
  const state = {
    today: "2026-12-26",
    uid: 1,
    name: "Test",
    connections: {},
    imports: [],
    rules: [],
    receipts: [],
    prefs: {},
    bookings: [],
  };
  const names = [
    "Gehaltskonto",
    "Haushalt",
    "Freizeitkonto",
    "Wohnen",
    "Mobilität",
    "Urlaub",
    "Sparen",
    "Rücklagen",
  ];
  const add = (acct, amount, day, other = "", category = "Sonstige") =>
    state.bookings.push({
      id: String(state.bookings.length),
      account: names[acct] || "Unterkonto " + acct,
      acct: "k" + acct,
      bank: ["Nordbank", "Stadtbank", "Südbank"][acct % 3],
      balance: 123456,
      day,
      category,
      kind: other ? "Ueberweisung" : "Sonstige",
      amount,
      role: "Privat",
      transfer: !!other,
      counterAcct: other,
      party: category === "Gehalt" ? "Muster AG" : "Beispiel",
      budgetMonth: category === "Gehalt" ? "2026-12" : day.slice(0, 7),
    });
  for (let i = 8; i < 70; i++) add(i, -100, "2026-09-10");
  state.prefs.nextMonthSalary = ["Muster AG"];
  state.prefs.accountMeta = {
    k1: { tags: ["Fixkosten"], favorite: true },
    k2: { tags: ["Freizeit"], favorite: true },
    k3: { tags: ["Fixkosten"], favorite: false },
  };
  add(0, 300000, "2026-10-29", "", "Gehalt");
  Object.assign(state.bookings.at(-1), {
    budgetMonth: "2026-11",
    salarySource: "Muster AG",
  });
  add(0, -8000, "2026-10-30", "k1");
  add(1, 8000, "2026-10-30", "k0");
  add(0, -90000, "2026-11-25", "k1");
  add(1, 90000, "2026-11-25", "k0");
  add(1, 500000, "2026-11-26", "", "Gehalt");
  Object.assign(state.bookings.at(-1), {
    budgetMonth: "2026-11",
    party: "Andere",
    salarySource: "Andere",
  });
  add(0, 360000, "2026-11-27", "", "Gehalt");
  state.bookings.at(-1).salarySource = "Muster AG";
  for (let i = 1; i < 8; i++) {
    const date = i < 3 ? "2026-11-28" : "2026-12-0" + i;
    add(0, -10000 * i, date, "k" + i);
    add(i, 10000 * i, date, "k0");
  }
  add(1, -2050, "2026-12-04", "k0");
  add(0, 2050, "2026-12-04", "k1");
  add(0, -4500, "2026-12-09", "k2");
  add(2, 4500, "2026-12-09", "k0");
  add(2, -1100, "2026-12-05", "k6");
  add(2, -1200, "2026-12-06", "k3");
  add(3, 1200, "2026-12-10", "k2");
  add(2, -4444, "2026-12-10", "missing");
  return state;
}
async function check(browserType) {
  const local = process.env.NET_FIXTURE;
  const deployed = process.env.NET_ORIGIN;
  if (local && deployed)
    throw Error("Only synthetic profiles may test a deployment");
  const origin = deployed
    ? new URL(deployed).origin
    : "http://cashloop.invalid";
  const state = local ? JSON.parse(fs.readFileSync(local)) : fixture();
  const browser = await browserType.launch(
    browserType === webkit
      ? { executablePath: process.env.WEBKIT_PATH }
      : { channel: "chrome" },
  );
  try {
    const p = await browser.newPage({
      serviceWorkers: "block",
      isMobile: true,
      hasTouch: true,
      viewport: { width: 390, height: 844 },
    });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(4500);
    await p.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== origin || route.request().method() !== "GET")
        return route.abort();
      if (u.pathname === "/api/me")
        return route.fulfill({ json: { name: state.name } });
      if (u.pathname === "/api/state") return route.fulfill({ json: state });
      if (u.pathname === "/api/health-report")
        return route.fulfill({ json: { UID: state.uid, Alerts: [], Quality: {}, Last: {} } });
      if (u.pathname === "/api/insights")
        return route.fulfill({ json: { uid: state.uid, items: [] } });
      if (u.pathname.startsWith("/api/")) return route.abort();
      if (deployed) {
        // Only the public app shell and static assets come from the deployment.
        return u.pathname === "/" || u.pathname.startsWith("/static/")
          ? route.continue()
          : route.abort();
      }
      return route.fulfill({
        path: path.join(root, path.basename(u.pathname) || "index.html"),
      });
    });
    await p.goto(origin + "/", { timeout: 30000 });
    const go = async (k) => {
      await require("./navigate.cjs")(p, k);
      await p.waitForSelector("main:not(.busy)");
      assert.deepEqual(errors, []);
      assert.equal(await p.locator(".error").count(), 0);
    };
    const size = async () => {
      assert(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        "page overflow " + p.viewportSize().width,
      );
    };
    await p.click(".net-home button");
    await p.waitForSelector(".ng-transfer path");
    assert.equal(
      await p
        .locator("#net-account option:not([data-bank], [data-tag])")
        .count(),
      71,
    );
    assert.equal(await p.evaluate(() => netModel().start), "2026-11-27");
    assert.deepEqual(
      await p.evaluate(() => {
        const n = netModel("2026-11", "cycle");
        return [n.start, n.end];
      }),
      ["2026-10-29", "2026-11-26"],
    );
    if (local)
      console.log(
        await p.evaluate(() =>
          ["2026-10", "2026-11", "2026-12"].map((m) => {
            const n = netModel(m, "cycle");
            return [n.start, n.end];
          }),
        ),
      );
    for (const width of [320, 390, 768, 1024, 1440]) {
      await p.setViewportSize({ width, height: 860 });
      await size();
      if (!local && process.env.NET_SCREEN && browserType === chromium)
        await p.screenshot({
          path: process.env.NET_SCREEN + "/net" + width + ".png",
        });
    }
    await p.setViewportSize({ width: 375, height: 812 });
    await p.locator(".ng-transfer .ng-amount").first().click();
    await p.waitForSelector(".net-event");
    await p.locator(".net-event .ledger-line").first().click();
    await p.waitForFunction(() => page === "booking");
    await go("cancel");
    await p.waitForSelector(".net-event");
    await go("net-view:graph");
    await p.waitForSelector(".ng-transfer");
    if (!local) {
      assert.deepEqual(
        await p.evaluate(() => {
          const early = netModel("2026-10", "cycle");
          const calendar = netModel("2026-10", "calendar");
          return [
            early.end,
            early.shortened,
            early.salaries.length,
            calendar.salaries.length,
          ];
        }),
        ["2026-10-28", true, 0, 1],
      );
      await go("net-focus:k2");
      await go("net-view:missing");
      assert.equal(await p.locator(".net-check").count(), 3);
      assert.equal(await p.locator(".net-check .net-event").count(), 3);
      await p.locator(".net-check summary").nth(1).click();
      assert.match(
        await p.locator(".net-check").nth(1).innerText(),
        /Nur Ausgang belegt/,
      );
      await p.locator(".net-check summary").nth(2).click();
      await size();
      await go("net-focus:salary");
      await go("net-view:balance");
      await p.waitForSelector(".net-change");
      await p.locator(".net-follow summary").first().click();
      assert.equal(
        await p.locator(".net-follow .net-event:visible").count(),
        1,
      );
      assert.deepEqual(
        await p.evaluate(() => {
          const c = netComparison(
            netModel(),
            netModel("2026-11", "cycle"),
            "k0",
          );
          const row = c.rows.find((r) => r.to === "k1");
          return [c.days, c.priorEnd, row.amount, row.before, row.diff];
        }),
        [14, "2026-11-11", 10000, 8000, 2000],
      );
      for (const width of [320, 390, 768, 1440]) {
        await p.setViewportSize({ width, height: 840 });
        await size();
      }
      await p.setViewportSize({ width: 375, height: 812 });
      await p.locator(".net-change summary").first().click();
      await p.locator(".net-change .ledger-line:visible").first().click();
      await p.waitForFunction(() => page === "booking");
      await go("cancel");
      await p.waitForSelector(".net-change[open]");
      await go("net-view:time");
      await p.fill("#net-find", "haushalt 20,50");
      assert.equal(await p.locator("#net-matches .net-event").count(), 1);
      await p.locator("#net-matches .ledger-line").first().click();
      await p.waitForFunction(() => page === "booking");
      await go("cancel");
      await p.waitForSelector("#net-find");
      assert.equal(await p.inputValue("#net-find"), "haushalt 20,50");
      await p.selectOption("#net-kind", "out");
      assert.equal(await p.locator("#net-matches .net-event").count(), 0);
      await p.fill("#net-find", "");
      assert.equal(await p.locator("#net-matches .net-event").count(), 8);
      await go("net-view:graph");
      await p.locator(".ng-transfer details summary").first().click();
      await go("net-edge:k0|k1");
      assert.match(await p.locator(".net-round").innerText(), /79,50/);
      await p.locator(".net-round summary").click();
      await size();
      await go("net-view:graph");
      await p.waitForSelector(".ng-transfer details[open]");
      await p.selectOption("#net-account", "Stadtbank");
      await p.waitForFunction(() => net.bank === "Stadtbank");
      assert.equal(await p.locator(".ng-salary").count(), 0);
      assert.equal(await p.locator(".ng-transfer .ng-amount").count(), 4);
      await go("accounts");
      if (!(await p.locator("#account-scope[open]").count()))
        await p.click("#account-scope > summary");
      await p.selectOption('[data-key="bank"]', "Stadtbank");
      await go("network-bank:Stadtbank");
      assert.equal(await p.inputValue("#net-account"), "Stadtbank");
      assert.equal(await p.locator(".ng-transfer .ng-amount").count(), 3);
      await go("accounts");
      await p.selectOption('[data-key="accountTag"]', "Fixkosten");
      assert.equal(await p.locator(".bank-entry").count(), 1);
      await go("network-tag");
      assert.equal(await p.inputValue("#net-account"), "tag:Fixkosten");
      assert.equal(await p.evaluate(() => net.bank), "Stadtbank");
      assert.equal(await p.locator(".ng-transfer .ng-amount").count(), 1);
      await p.selectOption("#net-account", "tag:Freizeit");
      assert.equal(await p.evaluate(() => net.tag), "Freizeit");
      assert.equal(await p.evaluate(() => net.bank), "");
      assert.equal(await p.locator(".ng-transfer .ng-amount").count(), 3);
      await go("net-clock:cycle");
    }
    await go("net-focus:");
    await p.waitForSelector(".ng-salary");
    for (const k of ["time", "balance", "missing", "graph"]) {
      await go("net-view:" + k);
      await size();
    }
    await go("net-clock:calendar");
    assert.equal(await p.evaluate(() => netModel().start), "2026-12-01");
    await p.click("#net-lookup summary");
    await p.fill("#net-search", "xyzzy");
    assert.equal(await p.locator("#net-results button:visible").count(), 0);
    await go("accounts");
    if (!(await p.locator("#account-scope[open]").count()))
      await p.click("#account-scope > summary");
    if (!local) await p.selectOption('[data-key="accountTag"]', "Alle");
    await p.selectOption('[data-key="bank"]', "Alle");
    await p.check("#accountRecent");
    const bank = await p.evaluate(
      () => state.bookings.find((x) => x.day.startsWith(query.time)).bank,
    );
    await p.fill("#accountSearch", bank);
    await p.locator("#accountDirectory button").first().click();
    await p.waitForSelector("#net-account");
    await p.goBack();
    await p.waitForSelector("#accountSearch");
    assert.equal(await p.inputValue("#accountSearch"), bank);
    assert(await p.isChecked("#accountRecent"));
    if (!local) {
      await go("leisure");
      await p.waitForSelector("#lp-day");
      await p.click("#lp .period-review summary");
      for (const width of [320, 390, 768, 1440]) {
        await p.setViewportSize({ width, height: 840 });
        await size();
      }
      await p.setViewportSize({ width: 390, height: 844 });
      await p.fill("#lp-start", "1.05");
      await p.check("#lp .lp-choice input");
      assert.match(await p.locator(".lp-message").innerText(), /negativ/);
      await p.click("#lp-cover");
      assert.match(await p.locator(".lp-message").innerText(), /reicht/);
      const opening = await p.inputValue("#lp-start");
      assert.equal(Number(opening), 23);
      await p.locator("#lp-day").press("Home");
      await p.locator("#lp-detail .flow-booking").first().click();
      await p.waitForFunction(() => page === "booking");
      await go("cancel");
      await p.waitForSelector("#lp");
      assert.equal(await p.inputValue("#lp-start"), opening);
      assert(await p.isChecked("#lp .lp-choice input"));
      assert.equal(await p.inputValue("#lp-day"), "0");
      await p
        .locator(".period-review")
        .filter({ hasText: "Monatsvergleich" })
        .locator("summary")
        .click();
      await go("leisure-month:2026-11");
      assert.equal(await p.evaluate(() => query.time), "2026-11");
      await go("network-acct:k2");
      assert.equal(await p.inputValue("#net-account"), "k2");
      assert.equal(await p.evaluate(() => net.clock), "calendar");
    }

    assert.deepEqual(errors, []);
    console.log(
      browserType.name(),
      "70 accounts, salary, drill-down, history, calendar and search passed",
    );
  } finally {
    await browser.close();
  }
}
(async () => {
  for (const t of [chromium, webkit]) await check(t);
})();
