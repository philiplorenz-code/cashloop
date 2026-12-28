// Exercise the actual filter and bank editor against an isolated, mocked API.
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { join, basename } = require("node:path");

const root = join(__dirname, "../cashloop/static");
const state = {
  uid: 1,
  name: "Test",
  rev: 0,
  today: "2026-12-10",
  prefs: {},
  receipts: [],
  connections: {},
  imports: [],
  rules: [],
  bookings: ["Nordbank", "Nordbank", "Südbank", ""].map((bank, i) => ({
    id: String(i),
    acct: "a" + i,
    account: "Giro",
    bank,
    amount: -(i + 1) * 100,
    balance: (i + 1) * 1000,
    day: "2026-12-01",
    party: i === 0 ? "Apple" : "Apple Distribution International",
    category: "Einkauf",
    role: "Privat",
  })),
};

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    p.setDefaultTimeout(4000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "http://cashloop.invalid") return route.abort();
      switch (url.pathname) {
        case "/api/me":
          return route.fulfill({ json: { name: state.name } });
        case "/api/health-report":
          return route.fulfill({ json:{UID:1,Quality:{proof:2}, Last:{}, Alerts:["proof","reserve"],Tax:null} });
        case "/api/insights":
          return route.fulfill({ json: { uid: 1, items: [] } });
        case "/api/state":
          return route.fulfill({ json: state });
        case "/api/prefs": {
          const body = route.request().postDataJSON();
          assert.equal(body.rev, state.rev);
          state.prefs = body.prefs;
          return route.fulfill({ json: { rev: ++state.rev } });
        }
        default:
          return route.fulfill({
            path: join(root, ["/vermoegen","/gehalt","/finanzcheck"].includes(url.pathname) ? "index.html" : basename(url.pathname) || "index.html"),
          });
      }
    });
    const go = async (action) => {
      await require("./navigate.cjs")(p, action);
      await p.waitForSelector("main:not(.busy)");
      assert.deepEqual(errors, []);
    };
    await p.goto("http://cashloop.invalid/");
    await p.locator(".category-line").first().click();
    assert.equal(await p.textContent("h1"), "Buchungen");
    assert.equal(await p.locator('[data-go^="booking:"]').count(), 4);
    await p.goBack();
    await p.waitForSelector(".category-line");
    await go("chat");
    await p.fill("#question", "Wie viel habe ich bei Apple ausgegeben?");
    await p.press("#question", "Enter");
    await p.waitForSelector(".reply");
    assert.match(await p.locator(".reply").innerText(), /10\s*€/);
    await go("leave-chat");
    await p.waitForSelector(".category-line");
    await go("filter");
    await p.selectOption('[data-key="bank"]', "Nordbank");
    const accounts = p.locator('[data-key="account"] option');
    assert.equal(await accounts.count(), 3);
    assert.notEqual(
      await accounts.nth(1).textContent(),
      await accounts.nth(2).textContent(),
    );
    await p.selectOption('[data-key="account"]', "a1");
    await go("apply");
    assert.equal(await p.evaluate(() => totals(query).out), 2);
    await go("filter");
    await p.selectOption('[data-key="bank"]', "Alle");
    assert.equal(await p.inputValue('[data-key="account"]'), "Alle");
    await p.locator("#more summary").click();
    await p.selectOption('[data-key="contact"]', "Apple");
    await go("apply");
    assert.equal(await p.evaluate(() => totals(query).out), 10);
    await go("accounts");
    await p
      .locator("details summary")
      .filter({ hasText: "Bank zuordnen" })
      .click();
    await p.selectOption("#bankAccount", "a3");
    await p.fill("#bankName", "Testbank");
    await p.click("#banks button");
    await p.waitForSelector("main:not(.busy)");
    assert.equal(state.prefs.bankNames.a3, "Testbank");
    await p.reload();
    await go("accounts");
    const bankChart = p.locator(".bank-chart");
    assert.match(await bankChart.getByRole("button", { name: /Testbank/ }).innerText(), /40\s*€/);
    await bankChart.getByRole("button", { name: /Testbank/ }).click();
    assert.equal(await p.inputValue('#account-scope [data-key="bank"]'), "Testbank");
    assert.equal(await p.evaluate(() => balances(query.time, query).value), 40);
    assert.equal(
      await p.evaluate(() => totals({ ...empty, account: "Giro" }).out),
      10,
    );
    const row = p.locator(".bank-entry", {
      has: p.locator('[data-go="network-acct:a3"]'),
    });
    await row.locator(".account-editor summary").click();
    await row.locator('[name="tags"]').fill("Rücklagen, Gewerbe, RÜCKLAGEN");
    await row.locator('[name="favorite"]').check();
    await row.locator('button[type="submit"]').click();
    await p.waitForSelector("main:not(.busy)");
    assert.deepEqual(state.prefs.accountMeta.a3, {
      tags: ["Rücklagen", "Gewerbe"],
      favorite: true,
    });
    await p.reload();
    await go("accounts");
    await p.check("#accountFavorites");
    assert.equal(await p.locator(".bank-row").count(), 1);
    await p.uncheck("#accountFavorites");
    await p.click("#account-scope > summary");
    await p.selectOption('[data-key="accountTag"]', "Rücklagen");
    assert.equal(await p.locator(".bank-row").count(), 1);
    assert.equal(await p.evaluate(() => balances(query.time, query).value), 40);
    assert.equal(await p.evaluate(() => totals(query).out), 4);
    assert.equal(
      await p.evaluate(() => totals({ ...query, bank: "Nordbank" }).out),
      0,
    );
    await p.selectOption('[data-key="accountTag"]', "Alle");
    await p.fill("#accountSearch", "gewerbe testbank");
    assert.equal(await p.locator(".bank-row").count(), 1);
    await p.fill("#accountSearch", "");
    await row.locator(".account-editor summary").click();
    await row.locator('[name="share"]').fill("0");
    await row.locator('[name="purpose"]').fill("Finanzamt");
    await row.locator('button[type="submit"]').click();
    await p.waitForSelector("main:not(.busy)");
    assert.equal(state.prefs.ownership.a3.bps, 0);
    state.snapshots = [{acct:"a2", day:"2026-11-25", bank:"Südbank", account:"Giro", balance: 5000}];
    await p.goto("http://cashloop.invalid/vermoegen");
    await p.waitForSelector(".wealth-detail");
    await p.getByText(/Finanzamt/).first().waitFor();
    assert.deepEqual(await p.evaluate(() => wealthSeries("2026-12", empty, 12).map(v => [v.own, v.gross])), [[50,50],[60,100]]);
    await p.click('[data-go="wealth-range:120"]');
    assert.equal(await p.evaluate(() => totals({...empty, account:"a3"}).out), 4);
    for(const width of [320,390,1280]){
      await p.setViewportSize({width,height:844});
      assert(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
    }
    await p.setViewportSize({width:390,height:844});
    state.bookings[0].category = "Restaurants";
    state.bookings[0].amount = -1500;
    await p.reload();
    await go("analysis");
    await go("shopping");
    await p.locator("summary").filter({ hasText: "selbst gekochte" }).click();
    await p.fill("#meal-price", "7");
    assert.match(await p.textContent("#meal-result"), /8\s*€/);
    await go("food:1");
    assert.equal(await p.locator(".ledger-line").count(), 1);
    state.bookings.push(...Array.from({length:12},(_,i)=>({
      ...state.bookings[1],role:"Kunde",amount:100000,id:"cust"+i,
      day:new Date(Date.UTC(2025,11+i,2)).toISOString().slice(0,10)
    })),{...state.bookings[1],id:"pay",category:"Gehalt",amount:320000},
      {...state.bookings[1],id:"prevpay",day:"2025-12-01",category:"Gehalt",amount:300000});
    await p.goto("http://cashloop.invalid/gehalt");
    await p.waitForSelector("#owner-draw");
    await p.getByText("Zum Vorjahresmonat").waitFor();
    for(const [id,value] of Object.entries({freeCash:2300,cashFloor:500,drawRate:30,extraCost:50}))
      await p.fill("#"+id,String(value));
    await p.check("#owner-draw [type=checkbox]");
    await p.click("#owner-draw [type=submit]");
    await p.getByText("Privatentnahme pro Monat").waitFor();
    assert.equal(state.prefs.ownerDraw.free,230000);
    assert.match(await p.textContent("main"),/600\s*€/);
    await p.reload();
    await p.getByText("Privatentnahme pro Monat").waitFor();
    for(const width of [320,390,1280]){
      await p.setViewportSize({width,height:844});
      assert(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
    }
    await p.goto("http://cashloop.invalid/finanzcheck");
    await p.waitForSelector(".health-note");
    assert.equal(await p.locator(".health-note").count(),2);
    await p.getByText("Warnschwellen und Push").click();
    await p.check("#healthPush");
    await p.fill("#limit-category","12");
    for(const width of [320,390,1280]){
      await p.setViewportSize({width,height:844});
      assert(await p.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
    }
    await p.click("#health-options [type=submit]");
    await p.getByText("Warnungen gespeichert").waitFor();
    assert.equal(state.prefs.health.push,true);
    assert.equal(state.prefs.health.limits.category,12);
    await p.locator(".health-note").first().click();
    await p.getByRole("heading",{name:"Nebengewerbe",exact:true,level:1}).waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "Bank, account groups, favorites, contact filters and persistence passed.",
    );
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
