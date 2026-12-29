// Run only against an empty, disposable container.
const { chromium } = require("playwright-core");
const a = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const folder = process.argv[2];
(async () => {
  const b = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? "chrome", headless: true });
  const p = await b.newPage({ viewport: { width: 390, height: 900 } });
  const errors = [];
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  p.on("console", (e) => {
    if (e.type() === "error") console.error(e.text());
  });
  p.setDefaultTimeout(4000);
  const go = async (k) => {
    await require("./navigate.cjs")(p, k);
    await idle();
  };
  const fill = (k, v) => p.fill("#" + k, v);
  const idle = async () => {
    await p.waitForSelector("main:not(.busy)");
    a.equal(await p.locator(".error").count(), 0);
    a.deepEqual(errors, []);
    a(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  };
  const submit = async () => {
    await p.locator("form button[type=submit]").first().click();
    await idle();
  };
  const txt = () => p.locator("main").textContent();
  try {
    await p.goto("http://127.0.0.1:18787/");
    await p.waitForSelector("#name");
    a.match(await txt(), /einrichten/);
    const password = randomUUID();
    await fill("name", "test");
    await fill("password", password);
    await p.locator("form button").first().click();
    await p.waitForSelector("nav");
    await require("./shortcut.cjs")(p, folder, go);
    await require("./mcp.cjs")(b, password);
    await go("inbox");
    for (const name of ["sample.xlsx", "sample.xlsx", "receipt.png"]) {
      await p.setInputFiles("#file", folder + "/" + name);
      await submit();
    }
    a.equal(await p.locator(".lineedit").count(), 2);
    const amount = await p.inputValue("#total");
    const day = await p.inputValue("#day");
    a.equal(await p.inputValue("#match"), "@auto");
    a(await p.evaluate(() => state.receipts.some((r) => r.booking && r.matchMode === "auto")));
    await fill("total", "999999.99");
    a.equal(await p.inputValue("#match"), "@auto");
    a.equal(await p.locator("#match option").count(), 2);
    await fill("total", amount);
    await fill("day", "2001-01-01");
    a.equal(await p.locator("#match option").count(), 2);
    await fill("day", day);
    await submit();
    a(await p.evaluate(() => state.receipts.some((r) => r.booking && r.reviewed)));
    await go("shopping");
    a.equal(await p.locator(".receipt-queue").count(), 0);
    await p.selectOption("[data-key=article]", "Kaffee");
    await fill("alias", "Blau");
    await submit();
    await go("home");
    a.match(await txt(), /4.892/);
    a.match(await txt(), /2.757/);
    await p.locator(".insight-row summary").first().click();
    const card = p.locator(".insight-row[open]").first();
    await card.locator('[data-go^="insight-later:"]').click();
    await idle();
    await p.reload();
    await p.locator('[data-go^="insights:"]').click();
    await p
      .locator(".insight-panel > details:not(.insight-row) > summary")
      .click();
    await p
      .locator(".insight-row summary")
      .filter({ hasText: "Zurückgestellt" })
      .click();
    await p.locator('[data-go^="insight-restore:"]:visible').click();
    await idle();
    await p.locator(".insight-row summary").first().click();
    await card.locator('[data-go^="insight-chat:"]').click();
    await p.waitForSelector(".reply");
    await fill("question", "Was fällt auf?");
    await p.press("#question", "Enter");
    await p.locator(".reply p").nth(1).waitFor();
    await go("new-chat");
    await go("leave-chat");
    await p.waitForSelector(".insight-panel");
    await go("home");
    await go("organize");
    await go("add");
    await p.locator("#more summary").click();
    await p.selectOption("[data-key=party]", "Markthalle");
    await p.fill("[data-key=name]", "Testwidget");
    await go("save");
    await p.reload();
    await p.waitForSelector("nav");
    a.match(await txt(), /Testwidget/);
    await go("analysis");
    await go("mode:Buchungen");
    await p.locator('[data-go^="booking:"]').last().click();
    await p.selectOption("[data-key=roleEdit]", "Kunde");
    await submit();
    await p.waitForSelector(
      'button[data-go="mode:Buchungen"][aria-pressed=true]',
    );
    await go("business");
    a.match(await txt(), /2.800/);
    await fill("rate", "25");
    await submit();
    await go("plan");
    await fill("liquid", "3000");
    await submit();
    await go("wishes");
    await go("wishnew");
    await fill("wishname", "Laptop");
    await submit();
    a.match(await txt(), /Laptop/);
    await go("wish-bought:0");
    await p.locator(".wish-list details > summary").click();
    await go("wish-reopen:0");
    await go("plan");
    await go("chat");
    await p.screenshot({ path: folder + "/chat-empty.png" });
    a.equal(await p.locator("nav,footer,.card,.result,.bar").count(), 0);
    a.equal(await p.locator("form").count(), 1);
    a.equal(await p.locator("#ask button[type=submit]").isDisabled(), true);
    await fill("question", "Blau");
    await submit();
    a.match(await txt(), /21\s€/);
    await p.fill("#question", "Wie viel habe ich ausgegeben?");
    await p.press("#question", "Enter");
    await p.locator(".reply").nth(1).waitFor();
    a.match(await p.locator(".reply").last().innerText(), /21\s€/);
    await p.screenshot({ path: folder + "/chat-reply.png" });
    await p.locator(".turn-options summary").first().click();
    await go("sources:0");
    await p.waitForSelector("nav");
    await p.goBack();
    await p.waitForSelector("#question");
    a.equal(await p.locator(".reply").count(), 2);
    await go("new-chat");
    a.equal(await p.locator(".reply").count(), 0);
    await p.setViewportSize({ width: 1100, height: 800 });
    await p.screenshot({ path: folder + "/chat-wide.png" });
    await p.keyboard.press("Escape");
    await p.waitForSelector("nav");
    a.equal(await p.textContent("h1"), "Prognose");
    await p.setViewportSize({ width: 390, height: 900 });
    await go("accounts");
    const accountTools = p.locator(".area-more > summary");
    await accountTools.click();
    await p.waitForSelector(".area-more[open]");
    await p.screenshot({ path: folder + "/account-tools.png" });
    await accountTools.click();
    await p.waitForSelector(".area-more[open]", { state: "hidden" });
    for (const k of [
      "review",
      "year",
      "next",
      "next",
      "next",
      "mail",
      "docs",
      "profile",
      "phone",
      "inbox",
      "home",
    ])
      await go(k);
    await p.setViewportSize({ width: 1080, height: 850 });
    await idle();
    await p.screenshot({ path: folder + "/app.png", fullPage: true });
    await go("profile");
    await p.locator("[data-go=logout]").click();
    await p.waitForSelector("#name");
    await fill("name", "test");
    await fill("password", password);
    await p.locator("form button").first().click();
    await p.waitForSelector("nav");
    a.match(await txt(), /Testwidget/);
    // Mock the opt-in ChatGPT connection. No real account or outgoing AI call.
    await p.route("**/api/state", async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.connections.ai = true;
      await route.fulfill({ response, json });
    });
    const outbound = [];
    await p.route("**/api/ask", async (route) => {
      outbound.push(route.request().postDataJSON());
      await route.fulfill({ json: { text: "Testantwort " + outbound.length } });
    });
    await p.reload();
    await p.waitForSelector("nav");
    await go("analysis");
    await go("mode:Buchungen");
    await p.waitForSelector('[data-go^="booking:"]');
    await go("chat");
    await fill("question", "Blau");
    await submit();
    a.equal(outbound.length, 0);
    await p.selectOption("#chat-mode", "ai");
    await fill("question", "Was fällt auf?");
    await p.press("#question", "Enter");
    await p.getByText("Testantwort 1").waitFor();
    await fill("question", "Wie meinst du das?");
    await submit();
    await p.getByText("Testantwort 2").waitFor();
    a.equal(outbound.length, 2);
    a.match(outbound[1].context, /Testantwort 1/);
    a.doesNotMatch(JSON.stringify(outbound), /Blau|Kaffee|Markthalle/);
    await go("leave-chat");
    await p.waitForSelector('[data-go^="booking:"]');
    await idle();
    console.log("Cashloop browser flow passed.");
  } catch (err) {
    console.error((await txt()).slice(0, 700));
    throw err;
  } finally {
    await b.close();
  }
})();
