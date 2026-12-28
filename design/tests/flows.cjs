const { chromium } = require("playwright-core");
const a = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
(async () => {
  const b = await chromium.launch({ channel: "chrome", headless: true });
  try {
    await Promise.all(
      [340, 390, 728, 1120].map(async (width) => {
        const page = await b.newPage({
          viewport: { width, height: 900 },
          reducedMotion: "reduce",
        });
        const errors = [];
        page.on("pageerror", (e) => {
          errors.push(e.message);
          console.error(e.message);
        });
        page.on("request", (r) => {
          if (!r.url().startsWith("file://")) errors.push(r.url());
        });
        await page.goto(
          pathToFileURL(path.resolve(__dirname, "../cashloop.html")).href,
        );
        page.setDefaultTimeout(2500);
        const txt = () => page.locator("main").textContent();
        const check = async (k) => {
          const w = await page.evaluate(
            () => document.documentElement.scrollWidth,
          );
          a(w <= width, k + " " + w + " > " + width);
          a.deepEqual(errors, []);
        };
        const go = async (k) => {
          await page
            .locator('[data-go="' + k + '"]')
            .first()
            .click();
          await check(k);
        };
        const select = (k, v) => page.selectOption('[data-key="' + k + '"]', v);
        const fill = (k, v) => page.fill("#" + k, v);
        const submit = async () => {
          await page.locator("button[type=submit]").first().click();
          await check("submit");
        };
        const seq = async (...list) => {
          for (const k of list) await go(k);
        };
        await check("home");
        await go("filter");
        await page.locator("#more summary").click();
        await select("category", "Software");
        await select("group", "Monat");
        await go("apply");
        a.match(await txt(), /56\s€/);
        await go("reset");
        await go("filter");
        await select("role", "Lieferant");
        await select("party", "Cloudhaus");
        await go("apply");
        a.match(await txt(), /56\s€/);
        await seq("chat", "ask:1");
        const r = await page.locator(".result").textContent();
        await go("edit");
        a.equal(r, await page.locator(".result").textContent());
        await go("configure");
        await page.fill("[data-key=name]", "Mein Test");
        await seq("save", "editw:0");
        await select("period", "Startseite folgen");
        await go("save");
        await select("time", "Jahr 2025");
        await go("load:0");
        a.equal(r, await page.locator(".result").textContent());
        await seq(
          "home",
          "reset",
          "organize",
          "hide:Hinweis",
          "hide:Hinweis",
          "add",
          "save",
          "up:1",
          "remove:1",
          "analysis",
          "mode:Grafik",
          "mode:Buchungen",
          "review",
          "month",
          "next",
          "prev",
          "year",
          "next",
          "next",
          "next",
          "mail",
        );
        a(!(await page.locator("table").textContent()).includes("€"));
        await go("detail");
        a((await page.locator("table").textContent()).includes("€"));
        await seq("back", "deep", "profile", "home", "chat");
        await page.fill("input", "Alle Lieferanten im Dezember");
        await submit();
        a.match(await txt(), /151\s€/);
        await seq(
          "ask:5",
          "cancel",
          "shopping",
          "product:1",
          "receipt",
          "match",
          "code",
        );
        await fill("word", "Testkaffee");
        await submit();
        await go("findcode");
        a.match(await txt(), /30\s€/);
        await seq("business");
        await fill("rate", "40");
        await submit();
        a.match(await txt(), /459,60\s€/);
        await seq("plan", "cautious", "wishnew");
        await fill("wishname", "Tisch");
        await submit();
        a.match(await txt(), /Tisch/);
        await seq("promote:2", "wish:1", "wishdel", "optimistic");
        await go("docs");
        await select("docType", "Eingangsrechnung");
        await seq("linkdoc", "docsource");
        a.match(await txt(), /Papierwerk/);
        await seq("profile", "connect:ChatGPT", "consent", "sendprefs");
        await page.check("#monthly");
        await submit();
        await seq(
          "mailpreview",
          "sendprefs",
          "profile",
          "invite",
          "logout",
          "login:1",
          "shopping",
          "code",
        );
        a(!(await txt()).includes("Testkaffee"));
        await seq(
          "profile",
          "logout",
          "login:0",
          "phone",
          "share:Share Extension",
          "payload:Finanzguru",
          "sharefile",
          "phone",
          "share:Kurzbefehl",
          "payload:Bonfoto",
          "sharefile",
          "receipt",
        );
        await page.close();
        console.log(width, "passed");
      }),
    );
  } finally {
    await b.close();
  }
})();
