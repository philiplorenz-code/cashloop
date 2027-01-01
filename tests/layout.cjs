// Browser layout regression suite. Only synthetic data and mocked API calls.
const assert = require("node:assert/strict");
const { chromium, webkit } = require("playwright-core");
const { join, basename } = require("node:path");
const folder = process.argv[2];
const shop =
  "Norddeutsche Lebensmittelhandelsgesellschaft am Marktplatz GmbH & Co. KG";
const product = "Mehrkornvollkornbrötchen in der Familienpackung";
const state = {
  uid: 1,
  name: "Testkonto",
  admin: true,
  users: ["Testkonto"],
  today: "2026-12-23",
  connections: {
    paper: true,
    paperHost: "https://paperless.invalid",
    ai: true,
    smtp: true,
    local: true,
    deliveries: [],
    verified: "tester@example.invalid",
  },
  imports: [{ stamp: "2026-12-23 09:30:45", added: 14030, count: 14033 }],
  rules: [
    {
      source: shop,
      party: "Markt",
      category: "Haushalt und Lebensmittel",
      role: "Lieferant",
      id: 1,
    },
  ],
  bookings: Array.from({ length: 14 }, (_, i) => ({
    id: String(i),
    day:
      i < 11
        ? "2026-" + String(i + 1).padStart(2, "0") + "-10"
        : "2026-12-1" + (i - 10),
    account: "Gemeinsames Geschäftskonto und Rücklagen",
    acct: "konto",
    bank: "Testbank Hamburg",
    kind: "Dauerauftrag",
    party: i === 12 ? "Dienstleistungen und Beratung" : shop,
    category: i === 12 ? "Aufträge" : "Lebensmittel und Haushaltswaren",
    amount: i === 12 ? 123456789 : -54321,
    role: i === 12 ? "Kunde" : "Lieferant",
    balance: 1234567890,
  })),
  receipts: [
    {
      id: "one",
      booking: "13",
      party: shop,
      day: "2026-12-13",
      reviewed: true,
      total: 54321,
      items: [{ name: product, price: 54321, quantity: 12.5, unit: "Stück" }],
    },
  ],
  prefs: {
    leisure: { acct: "konto", budget: 12000 },
    liquid: 1234567.89,
    rate: 25,
    mail: { clock: "08:00", amounts: true },
    codes: { [product]: "Mein Frühstück" },
    assets: [{ name: shop, day: "2026-12-01", value: 1234567.89 }],
    wishes: [
      { name: "Reise mit der ganzen Familie", price: 2500, fee: 10, due: 3 },
    ],
  },
};
const sizes = [
  [320, 568],
  [375, 667],
  [390, 844],
  [430, 932],
  [620, 844],
  [621, 844],
  [667, 375],
  [768, 1024],
  [820, 1180],
  [821, 900],
  [844, 390],
  [1024, 768],
  [1100, 800],
  [1280, 850],
  [1440, 900],
];
const views = [
  "health",
  "login",
  "home",
  "shortcuts",
  "push",
  "calendar",
  "calendarMonth",
  "spending",
  "network",
  "networkTime",
  "networkBalance",
  "networkMissing",
  "standing",
  "salary",
  "contacts",
  "leisure",
  "empty-shop",
  "analysis",
  "lab",
  "digital",
  "wallet",
  "mobility",
  "experiments",
  "invoices",
  "invest",
  "depot:overview",
  "depot:assets",
  "depot:mix",
  "depot:income",
  "depot:plan",
  "allocation",
  "cleanup",
  "bunq",
  "insights",
  "bookings",
  "booking",
  "accounts",
  "filter",
  "add",
  "shopping",
  "receipt",
  "inbox",
  "business",
  "plan",
  "policyEditor",
  "wishes",
  "wish",
  "docs",
  "profile",
  "phone",
  "phoneKey",
  "review",
  "reviewAmount",
  "mail",
  "accountTools",
  "chat",
  "ai",
  "thread",
];
// Exercise real history before the large render-only matrix.
async function mobileJourney(p) {
  await p.setViewportSize({ width: 390, height: 667 });
  const go = async (key) => {
    await require("./navigate.cjs")(p, key);
  };
  await p.locator('.calendar-preview [data-go="calendar"]').click();
  await p.waitForSelector(".calendar-agenda");
  await p.waitForSelector(".calendar-forecast .liquidity-chart");
  await go("calendar-mode:month");
  await go("calendar-day:2026-12-24");
  assert.match(await p.locator(".calendar-forecast figcaption strong").textContent(), /24\.12\.2026/);
  await go("calendar-day:2026-12-13");
  await p.waitForFunction(() => document.activeElement.matches(".calendar-cell[aria-pressed=true]"));
  await p.locator(".calendar-details .calendar-entry").first().click();
  await p.waitForSelector("#booking");
  await go("cancel");
  await p.locator('.calendar-cell[data-go="calendar-day:2026-12-13"][aria-pressed="true"]').waitFor();
  await p.selectOption("#calendar-scope", "acct:konto");
  await p.locator('.category-line[data-go^="calendar-spend:"]').first().click();
  assert.deepEqual(await p.evaluate(() => [query.time, query.account, query.type]),
    ["2026-12", "konto", "Ausgabe"]);
  await p.goBack();
  await p.waitForSelector(".calendar-layout");
  assert.equal(await p.inputValue("#calendar-scope"), "acct:konto");
  await go("home");
  await p.locator("[data-search-open]:visible").click();
  const search = p.getByRole("dialog", { name: "Suche" });
  await search.locator("input").fill("über 500,00 €");
  await search.locator("[data-result]").first().waitFor();
  await p.waitForFunction(
    () =>
      document.querySelector(".search-results h3")?.textContent === "Buchungen",
  );
  assert((await search.locator("[data-result]").count()) > 0);
  await search.locator("input").press("ArrowDown");
  await p.keyboard.press("Enter");
  await p.waitForSelector("#booking");
  await go("cancel");
  await p.keyboard.press("Control+k");
  await search.waitFor();
  await search.locator("input").fill("haushaltswaren");
  await search.locator("input").press("Enter");
  await p.waitForSelector(".analysis-top");
  assert.equal(
    await p.evaluate(() => query.category),
    "Lebensmittel und Haushaltswaren",
  );
  assert.equal(new URL(p.url()).search, "");
  await go("reset");
  await go("home");
  assert.deepEqual(await p.locator(".main-nav button").allTextContents(), [
    "Kalender", "Konten", "Ausgaben", "Eingang", "Wünsche",
  ]);
  const headerMenu = p.locator(".header-menu > summary");
  await headerMenu.press("Enter");
  await p.locator('.header-menu [data-go="profile"]').waitFor();
  await headerMenu.press("Escape");
  await p.locator('.header-menu [data-go="profile"]').waitFor({ state: "hidden" });
  await go("spending");
  await p.waitForSelector(".spend-card");
  await go("filter");
  assert.equal(await p.locator('[data-key="type"]').count(), 0);
  await p.selectOption('[data-key="bank"]', "Testbank Hamburg");
  await p.waitForSelector("main:not(.busy)");
  await go("apply");
  assert.equal(await p.locator("h1").textContent(), "Ausgaben");
  await go("reset");
  await go("accounts");
  const accountTools = p.locator(".area-more > summary");
  await accountTools.press("Enter");
  await p.locator('.area-more [data-go="standing"]').waitFor();
  await accountTools.press("Enter");
  await p.locator('.area-more [data-go="standing"]').waitFor({ state: "hidden" });
  await p.locator("[data-search-open]:visible").click();
  await search.locator("input").fill("Sankey");
  await search.getByRole("button", { name: /Kontenflüsse/ }).click();
  await p.waitForSelector("#net-account");
  await go("home");
  await go("insights:2026-12");
  const card = p.locator(".insight-row").filter({ hasText: shop }).first();
  await card.locator("summary").click();
  await card.locator('[data-go^="insight-open:"]').click();
  assert.equal(
    await p.evaluate(() => query.category),
    "Lebensmittel und Haushaltswaren",
  );
  await go("reset");
  await go("analysis");
  await go("mode:Buchungen");
  await p.waitForSelector(".main-nav [data-go=accounts][aria-current=page]");
  await p.waitForSelector(".area-nav [data-go=bookings][aria-current=page]");
  await p.waitForSelector('[data-go="mode:Buchungen"][aria-pressed=true]');
  const row = p.locator(".ledger-line").last();
  await row.scrollIntoViewIfNeeded();
  const y = await p.evaluate(() => scrollY);
  assert(y > 0);
  await row.locator("strong").click();
  await p.waitForSelector("#booking");
  await go("cancel");
  await row.waitFor();
  await p.waitForFunction((y) => Math.abs(scrollY - y) < 2, y, {
    timeout: 2000,
  });
  await p.goBack();
  await p.waitForSelector('[data-go="mode:Grafik"][aria-pressed=true]');
  await go("filter");
  await p.click("#more summary");
  await p.selectOption('[data-key="role"]', "Lieferant");
  assert.equal(await p.textContent('[data-go="apply"]'), "Anwenden (2)");
  await go("apply");
  await go("configure");
  assert.equal(await p.inputValue('[data-key="role"]'), "Lieferant");
  await go("cancel");
  await p.waitForSelector(".analysis-top");
  await go("chat-filter");
  await p.locator("[data-search-open]:visible").click();
  await search.waitFor();
  await p.keyboard.press("Escape");
  await search.waitFor({ state: "hidden" });
  await p.waitForSelector("#question");

  assert.equal(await p.evaluate(() => chatQuery.role), "Lieferant");
  await go("leave-chat");
  await p.waitForSelector(".analysis-top");
  await go("salary");
  const lookback = p.locator('[data-flow-filter="months"]');
  assert.equal(await lookback.inputValue(), "12");
  await lookback.fill("60");
  await lookback.press("Tab");
  await p.getByText(/11 von 60 Monaten/).waitFor();
  await go("standing");
  assert.equal(await lookback.inputValue(), "60");
  await lookback.fill("2");
  await lookback.press("Tab");
  await p.getByText(/2 von 2 Monaten/).waitFor();
  await p.locator(".period-review summary").first().click();
  await p.locator(".period-review[open]").getByText("Nach Ausgaben", { exact: true }).waitFor();
  await p.locator(".flow-details summary").first().click();
  await p.locator(".flow-booking:visible").first().click();
  await p.waitForSelector("#booking");
  await go("cancel");
  await p.waitForSelector(".flow-details[open] .flow-booking");
  await go("inbox");
  await p.evaluate(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(["Beispiel"], "test-export.xlsx"));
    document
      .querySelector("[data-upload-drop]")
      .dispatchEvent(
        new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: transfer,
        }),
      );
  });
  assert.equal(await p.textContent("#upload-filename"), "test-export.xlsx");
  assert.equal(
    await p.evaluate(() => document.getElementById("file").files[0].name),
    "test-export.xlsx",
  );
  await p.click('[data-go="receipt:one"]');
  await p.fill("#day", "2026-12-14");
  assert.equal(await p.inputValue("#match"), "13");
  await p.fill("#total", "123");
  assert.equal(await p.inputValue("#match"), "@auto");
  await go("inbox");
  await go("shopping");
  assert.equal(await p.locator(".receipt-queue").count(), 0);
  await go("home");
  await go("lab");
  await go("invoices");
  await p.setInputFiles("#invoiceFile input", {
    name: "example.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "Rechnungsnummer;Kunde;Datum;Brutto;Fällig am;Offen\nRE-1;Dienstleistungen und Beratung;01.12.2026;1.234.568,00;11.12.2026;0,11",
    ),
  });
  for (const id of ["invoiceFile", "invoiceMap", "invoiceConfirm"])
    await p.click("#" + id + " button:not([type=button])");
  await p.click(".lab-card summary");
  await p.check("input[name=payment]");
  await p.click("form[data-invoice] button:not([type=button])");
  await p.waitForSelector(".lab-card summary:has-text('0,11')");
  assert.deepEqual(await p.evaluate(() => u.invoices[0].links), ["12"]);
  await p.waitForSelector('form[data-invoice-paper="0"]');
  await p.selectOption('form[data-invoice-paper="0"] select', "42");
  await p.click('form[data-invoice-paper="0"] button[type=submit]');
  await p.waitForSelector('.invoice-paper a[href*="/documents/42/details"]');
  assert.equal(await p.evaluate(() => u.invoiceDocumentLinks["RE-1"].id), 42);
  await go("home");
  await p.evaluate(() => {
    query = { ...empty, time: "2026-12" };
    render();
  });
  await go("insights:2026-12");
  await p
    .locator(".insight-row")
    .filter({ hasText: "Vergleich mit früheren Monaten" })
    .locator("summary")
    .click();
  await p.locator('[data-go^="insight-experiment:"]:visible').click();
  await p.waitForSelector("#trialForm");
  assert.equal(await p.inputValue("#trial-weeks"), "4");
  assert.match(await p.inputValue("#trial-action"), /Buchungen prüfen/);
  await p.click("#trialForm button:not([type=button])");
  await p.waitForSelector("[data-go='trial-remove:0']");
  await go("home");
  await p.waitForSelector(".finance-focus");
  await go("allocation");
  await p.selectOption("#funding-account", "konto");
  await p.fill("#funding-amount", "450");
  await p.click("#funding-test button[type=submit]");
  await p.waitForFunction(() => u.fundingTest?.amount === 45000);
  await go("home");
  await go("invest");
  const file = (process.env.LOCAL_STATIC && process.env.TRADE_FIXTURE) || {
    name: "example.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "transaction_id,date,type,symbol,name,asset_class,shares,price,amount,fee,tax,currency\n1,2026-01-01,BUY,XYZ,Test,STOCK,2,10,-20,-1,,EUR",
    ),
  };
  const upload = async () => {
    await p.getByText("Transaktionen importieren", { exact: true }).click();
    await p.setInputFiles("[data-invest-form=tradeFile] input", file);
    await p.click("[data-invest-form=tradeFile] button");
    await p.waitForSelector("[data-invest-form=tradeConfirm]");
  };
  await upload();
  await p.click("[data-invest-form=tradeConfirm] button[type=submit]");
  await p.waitForSelector("[data-go=trade-clear]");
  const total = await p.evaluate(() => u.portfolio.trades.length);
  assert(total > 0);
  await p.setViewportSize({ width: 320, height: 680 });
  await p
    .locator("details:has(>form[data-invest-form=tradeQuote]) > summary")
    .first()
    .click();
  const quote = p
    .locator("details[open] [data-invest-form=tradeQuote]")
    .first();
  await quote.locator("[name=price]").fill("12.34");
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await quote.locator("button").click();
  await p.waitForFunction(() => u.portfolio.quotes?.length === 1);
  await upload();
  assert.equal(
    await p
      .locator("[data-invest-form=tradeConfirm] button[type=submit]")
      .count(),
    0,
  );
  await go("trade-cancel");
  await go("market-tab:overview");
  await p.waitForSelector(".market-chart .mc-plot");
  await p.click('[data-mc-months="1"]');
  const plot = p.locator(".mc-plot").first();
  for (const [key, side] of [["Home", "left"], ["End", "right"]]) {
    await plot.press(key);
    const gap = await plot.evaluate((el, edge) => {
      const pointer = el.querySelector(".mc-pointer");
      const line = pointer.getBoundingClientRect().left +
        parseFloat(getComputedStyle(pointer, "::before").left);
      return Math.abs(line - el.querySelector("svg").getBoundingClientRect()[edge]);
    }, side);
    assert(gap < 1, "Depot cursor stays aligned with the plotted range");
  }
  await plot.press("ArrowLeft");
  await go("market-metric:returns");
  await p.waitForSelector(".market-chart");
  const checkWidth = async () =>
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  await checkWidth();
  await go("market-tab:assets");
  await p.locator('[data-go^="market-item:"]').first().click();
  await p.waitForSelector(".market-chart");
  await checkWidth();
  for (const tab of ["mix", "income", "plan", "overview"]) {
    await go("market-tab:" + tab);
    await checkWidth();
  }
  await go("market-tab:entries");
  await go("home");
}
async function phoneLayout(p) {
  await p.addStyleTag({ path: join(__dirname, "../ios/Cashloop/Phone.css") });
  for (const [width, height] of [[393, 759], [734, 372], [852, 393]]) {
    await p.setViewportSize({ width, height });
    await p.evaluate(() => {
      page = "inbox";
      render();
      document.querySelector("#upload-filename").textContent = "Export".repeat(20) + ".xlsx";
    });
    const nav = p.locator(".main-nav");
    const box = await nav.boundingBox();
    assert.equal(box.y + box.height, height);
    assert.equal(await nav.locator("button").count(), 5);
    assert(await p.locator(".main-nav button, .upload-picker, #upload .primary")
      .evaluateAll(els => els.every(el => el.offsetHeight >= 44)));
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.evaluate(() => document.documentElement.classList.add("ios-keyboard"));
    assert(await nav.isHidden());
    await p.evaluate(() => document.documentElement.classList.remove("ios-keyboard"));
    assert(await nav.isVisible());
  }
}
async function check(browserType) {
  const fixture = { ...structuredClone(state), rev: 0 };
  const name = browserType.name();
  const browser = await browserType.launch(
    browserType === webkit
      ? { executablePath: process.env.WEBKIT_PATH }
      : { channel: process.env.CHROME_CHANNEL ?? "chrome" },
  );
  const issues = new Set();
  let count = 0;
  try {
    const p = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      reducedMotion: "reduce",
    });
    p.on("pageerror", (error) => issues.add(error.message));
    await p.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://127.0.0.1:18787") return route.abort();
      if (url.pathname === "/api/market") {
        const quotes = {
          XYZ: {
            prices: {
              "2026-01-01": 10,
              "2026-12-21": 11,
              "2026-12-22": 12,
              "2026-12-23": 14,
            },
            source: "Test",
            currency: "EUR",
            sector: "Tech",
            country: "DE",
          },
        };
        if (process.env.LOCAL_STATIC && process.env.MARKET_FIXTURE) {
          const fs = require("node:fs"),
            root = process.env.MARKET_FIXTURE;
          for (const name of fs
            .readdirSync(root)
            .filter((x) => x.endsWith(".json")))
            quotes[name.slice(0, -5)] = JSON.parse(
              fs.readFileSync(join(root, name)),
            );
        }
        return route.fulfill({
          json: { uid: 1, quotes, pending: 0, updated: 1 },
        });
      }
      if (url.pathname === "/api/health-report")
        return route.fulfill({ json: { UID: state.uid, Alerts: [], Quality: {}, Last: {} } });
      if (url.pathname === "/api/insights")
        return route.fulfill({
          json: {
            uid: 1,
            items: [
              {
                id: "sample",
                title: shop,
                body: "Vergleich mit früheren Monaten",
                action: "Buchungen prüfen",
                kind: "Sparpotenzial",
                category: "Lebensmittel und Haushaltswaren",
                saving: 8100,
              },
            ],
          },
        });
      if (url.pathname === "/api/workflows")
        return route.fulfill({ json: { runs: [] } });
      if (url.pathname === "/api/documents")
        return route.fulfill({
          json: [
            {
              id: 42,
              title: "Testrechnung in Paperless",
              invoice: "RE-1",
              type: "Ausgangsrechnung",
              day: "2026-12-01",
              party: "Dienstleistungen und Beratung",
              tags: ["cashloop"],
              url: "https://paperless.invalid/documents/42/details",
            },
          ],
        });
      if (url.pathname === "/api/workflows/invoices") {
        const { items } = route.request().postDataJSON();
        fixture.prefs.invoices = items.map((item) => ({ ...item, links: [] }));
        return route.fulfill({
          json: { changed: items.length, rev: ++fixture.rev },
        });
      }
      if (url.pathname === "/api/prefs") {
        fixture.prefs = route.request().postDataJSON().prefs;
        return route.fulfill({ json: { rev: ++fixture.rev } });
      }
      if (url.pathname === "/api/state")
        return route.fulfill({ json: fixture });
      if (url.pathname === "/api/me")
        return route.fulfill({ json: { name: fixture.name, admin: true } });
      if (url.pathname === "/api/receipt/one")
        return route.fulfill({
          path: join(__dirname, "../cashloop/testdata/receipt.png"),
        });
      if (url.pathname.startsWith("/api/")) return route.abort();
      if (
        process.env.LOCAL_STATIC &&
        (url.pathname === "/" || url.pathname.startsWith("/static/"))
      )
        return route.fulfill({
          path: join(
            __dirname,
            "../cashloop/static",
            url.pathname === "/" ? "index.html" : basename(url.pathname),
          ),
        });
      return route.continue();
    });
    // Rendering hundreds of isolated fixtures in one tab exceeds Safari's history
    // mutation throttle. The separate interaction suite exercises real navigation.
    await p.goto("http://127.0.0.1:18787/");
    await p.waitForSelector("nav", { timeout: 5000 });
    await p.evaluate(() => document.fonts.ready);
    p.setDefaultTimeout(4000);
    await mobileJourney(p);
    await p.evaluate(() => {
      history.pushState = () => {};
    });
    for (const [width, height] of sizes) {
      await p.setViewportSize({ width, height });
      for (const view of views) {
        const errors = await p.evaluate(
          async ({ view, shop }) => {
            page = "home";
            query = { ...empty };
            mode = "Grafik";
            slide = 0;
            annual = false;
            profileKey = "";
            const receiptsBefore = state.receipts;
            if (view === "empty-shop") {
              state.receipts = [];
              page = "shopping";
            } else if (view === "login") {
              page = "login";
              signup = first = lockedSetup = true;
            } else if (view === "filter" || view === "add") {
              configure(query, view === "filter" ? -2 : -1);
              advanced = true;
            } else if (["network", "networkTime", "networkBalance", "networkMissing"].includes(view)) {
              page = "network";
              net = {
                ...netDefaults(),
                view: { networkTime: "time", networkBalance: "balance", networkMissing: "missing" }[view] || "graph",
              };
            } else if (view.startsWith("depot:") || view === "invest") {
              page = "invest";
              marketTab = view === "invest" ? "entries" : view.split(":")[1];
              marketSelected = "";
            } else if (view === "bookings") {
              show(query);
            } else if (view === "receipt") {
              page = view;
              selected = "one";
            } else if (view === "booking") {
              page = view;
              selected = "13";
            } else if (view === "wish") {
              page = view;
              wish = 0;
            } else if (view === "calendar" || view === "calendarMonth") {
              page = "calendar";
              calendarState = { day: state.today, scope: "", mode: view === "calendarMonth" ? "month" : "" };
            } else if (view === "reviewAmount") {
              page = "review";
              slide = 2;
            } else if (view === "phoneKey") {
              page = "phone";
              profileKey = "fixture".repeat(7);
            } else if (view === "docs") {
              page = view;
              documentsList = [
                {
                  id: 1,
                  title: shop,
                  url: "https://example.invalid",
                  party: shop,
                  day: "2026-12-13",
                  type: "Rechnung",
                  tags: ["cashloop"],
                },
              ];
            } else if (["chat", "ai", "thread"].includes(view)) {
              clearChat();
              openChat();
              chatAI = view !== "chat";
              if (view === "thread") {
                chatQuery.party = shop;
                chatDraft = "Was ist der Unterschied? ".repeat(20);
                conversation = [
                  { text: "Welche Zahlungen?", reply: shop, q: chatQuery },
                ];
              }
            } else if (view === "policyEditor") {
              page="policies";
              policyDraft={name:shop,id:"sample",rev:1,kind:"pension",values:{},docs:[{name:"Versicherungsunterlagen zur Rentenversicherung.pdf",pages:["Garantierte Rente 100,00 EUR."]}],notes:"",analysis:{review:"Aktualität prüfen",findings:[{field:"pension",value:"100.00",doc:1,page:1,quote:"Garantierte Rente 100,00 EUR.",note:"Stand prüfen."}]}};
            } else if (view === "accountTools") {
              page = "accounts";
            } else {
              page = view;
            }
            render();
            state.receipts = receiptsBefore;
            if (view === "accountTools")
              document.querySelector(".area-more").open = true;
            if (view === "profile" || view === "phoneKey")
              document
                .querySelectorAll("details")
                .forEach((d) => (d.open = true));
            if (view === "chat") document.querySelector("#chat-mode").focus();
            if (view === "receipt")
              await document.querySelector("#slip img").decode();
            const issues = [];
            const visible = (e) =>
              e.checkVisibility() &&
              !e.closest("details:not([open]) > :not(summary)");
            const id = (e) => e.id || e.dataset.go || e.className || e.tagName;
            if (document.documentElement.scrollWidth > innerWidth + 1)
              issues.push("document overflow");
            const controls = [
              ...document.querySelectorAll(
                "button,input,textarea,select,summary",
              ),
            ].filter(
              (e) =>
                visible(e) &&
                e.getClientRects().length &&
                e.getBoundingClientRect().width,
            );
            const range = document.createRange();
            for (const control of controls) {
              if (!control.matches("button,summary")) continue;
              const text = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
              for (let node = text.nextNode(); node; node = text.nextNode()) {
                if (
                  !visible(node.parentElement) ||
                  getComputedStyle(node.parentElement).clipPath !== "none"
                ) continue;
                range.selectNodeContents(node);
                if (range.getClientRects().length < 2) continue;
                for (const word of node.data.matchAll(/[\p{L}\p{M}]+/gu)) {
                  if (word[0].length > 24) continue;
                  range.setStart(node, word.index);
                  range.setEnd(node, word.index + word[0].length);
                  const lines = new Set(Array.from(range.getClientRects(), ({ top }) => Math.round(top)));
                  if (lines.size > 1)
                    issues.push(id(control) + " splits " + word[0]);
                }
              }
            }
            for (const el of document.querySelectorAll("main *")) {
              if (
                !visible(el) ||
                el.closest("svg,option") ||
                !el.getClientRects().length
              )
                continue;
              const rect = el.getBoundingClientRect();
              if (!rect.width) continue;
              if (rect.left < -1 || rect.right > innerWidth + 1)
                issues.push(id(el) + " outside");
              if (
                el.scrollWidth > el.clientWidth + 2 &&
                el.clientWidth > 0 &&
                !el.matches("input,textarea,select,.chat-scope") &&
                getComputedStyle(el).overflowX === "visible"
              )
                issues.push(id(el) + " overflow");
              if (
                el.matches("button,select,input,textarea") &&
                !el.closest("nav")
              ) {
                const parent = el.closest("section,form,.tools,.chat-top");
                if (parent) {
                  const box = parent.getBoundingClientRect();
                  if (rect.left < box.left - 1 || rect.right > box.right + 1)
                    issues.push(id(el) + " outside " + id(parent));
                }
              }
              if (el.matches(".chat-choice") && rect.height < 40)
                issues.push("chat choice too small");
              if (
                el.matches(".chat-choice span") &&
                el.scrollWidth > el.clientWidth + 1
              )
                issues.push("clipped choice");
              if (
                el.matches("input:not([type=checkbox]),select") &&
                rect.height < 40
              )
                issues.push(id(el) + " too short");
              if (
                el.matches(".chat-controls select,.tools select") &&
                !el.closest(".chat-choice")
              ) {
                const style = getComputedStyle(el),
                  ctx = document.createElement("canvas").getContext("2d");
                ctx.font =
                  style.fontWeight +
                  " " +
                  style.fontSize +
                  " " +
                  style.fontFamily;
                const used =
                  ctx.measureText(el.selectedOptions[0].textContent).width +
                  parseFloat(style.paddingLeft) +
                  parseFloat(style.paddingRight) +
                  (style.appearance === "none" ? 0 : 18);
                if (used > rect.width + 1)
                  issues.push(id(el) + " cramped select");
              }
            }
            for (const el of document.querySelectorAll(
              ".summary strong, .ledger-line > strong",
            )) {
              if (!visible(el)) continue;
              for (const node of el.childNodes) {
                if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
                range.selectNodeContents(node);
                if (range.getClientRects().length > 1)
                  issues.push("amount wraps");
              }
            }
            if (innerWidth <= 820) {
              for (const el of document.querySelectorAll(
                "#booking label.row, .ledger-line, .ranking button, .query-actions button",
              )) {
                if (visible(el) && el.getBoundingClientRect().height < 44)
                  issues.push(id(el) + " tap area too short");
              }
            }
            const form = document.querySelector(".query-form");
            const scroller =
              form && getComputedStyle(form).overflowY === "auto" ? form : null;
            if (scroller) {
              const box = form.getBoundingClientRect();
              const actions = document
                .querySelector(".query-actions")
                .getBoundingClientRect();
              if (
                box.bottom > actions.top + 1 ||
                actions.bottom > innerHeight + 1
              )
                issues.push("filter actions outside viewport");
              for (const control of controls.filter((el) =>
                form.contains(el),
              )) {
                form.scrollTop +=
                  control.getBoundingClientRect().top - box.top - 10;
                const rect = control.getBoundingClientRect();
                if (
                  rect.top < box.top - 1 ||
                  rect.bottom > box.bottom + 1 ||
                  !control.contains(
                    document.elementFromPoint(
                      rect.left + rect.width / 2,
                      rect.top + rect.height / 2,
                    ),
                  )
                )
                  issues.push(id(control) + " unreachable in filter");
              }
              form.scrollTop = 0;
            }
            for (const el of controls) {
              const r = el.getBoundingClientRect();
              if (
                page === "chat" &&
                (r.bottom > innerHeight + 1 || r.top < -1) &&
                !el.closest(".thread")
              )
                issues.push(id(el) + " offscreen");
              for (const other of controls) {
                if (
                  el === other ||
                  (scroller &&
                    scroller.contains(el) !== scroller.contains(other)) ||
                  el.closest(".thread") !== other.closest(".thread") ||
                  el.closest("nav,[popover]") !== other.closest("nav,[popover]")
                )
                  continue;
                const s = other.getBoundingClientRect();
                if (
                  Math.min(r.right, s.right) > Math.max(r.left, s.left) + 1 &&
                  Math.min(r.bottom, s.bottom) > Math.max(r.top, s.top) + 1
                )
                  issues.push(id(el) + " overlaps " + id(other));
              }
            }
            return [...new Set(issues)];
          },
          { view, shop },
        );
        count++;
        for (const e of errors) issues.add(width + " " + view + " " + e);
        if (
          folder &&
          [320, 390, 844, 1440].includes(width) &&
          process.env.SHOTS?.split(",").includes(view)
        ) {
          await p.screenshot({
            path: join(folder, name + "-" + view + "-" + width + ".png"),
            fullPage: true,
          });
        }
      }
    }
    await phoneLayout(p);
  } finally {
    await browser.close();
  }
  console.log(name, count, "views checked,", issues.size, "issues");
  if (issues.size) {
    console.log([...issues].slice(0, 55).join("\n"));
    process.exitCode = 1;
  }
}
(async () => {
  for (const engine of [chromium, webkit]) await check(engine);
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
