// Run against a disposable server. The browser subscription and provider response are mocked.
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { createECDH, randomBytes, randomUUID } = require("node:crypto");

const origin = "http://127.0.0.1:18788";
const receiver = createECDH("prime256v1");
const subscription = {
  endpoint: "https://web.push.apple.com/cashloop-browser-fixture",
  keys: {
    p256dh: receiver.generateKeys().toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
  },
};

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const context = await browser.newContext({
      permissions: ["notifications"],
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const problems = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await page.addInitScript((fixture) => {
      let active;
      PushManager.prototype.subscribe = async function (opts) {
        if (!opts.userVisibleOnly || opts.applicationServerKey.byteLength !== 65)
          throw Error("Invalid push registration options");
        active = {
          endpoint: fixture.endpoint,
          toJSON: () => fixture,
          unsubscribe: async () => { active = null; return true; },
        };
        return active;
      };
      PushManager.prototype.getSubscription = async function () {
        return active || null;
      };
    }, subscription);

    await page.goto(origin + "/schnellzugriff");
    await page.getByLabel("Benutzername").fill("push-test");
    await page.getByLabel("Passwort", { exact: true }).fill(randomUUID());
    await page.getByRole("button", { name: "Konto erstellen" }).click();
    await page.getByRole("heading", { name: "Schnellzugriff", exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/schnellzugriff");
    await page.getByRole("link", { name: /^Freizeitkonto/ }).click();
    await page.getByRole("heading", { name: "Freizeitkonto", exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, "/freizeitkonto");
    await page.reload();
    await page.getByRole("heading", { name: "Freizeitkonto", exact: true }).waitFor();

    const devtools = await context.newCDPSession(page);
    let registrationId;
    devtools.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      registrationId = registrations.find((item) => item.scopeURL === origin + "/" && !item.isDeleted)?.registrationId;
    });
    await devtools.send("ServiceWorker.enable");
    await page.goto(origin + "/benachrichtigungen");
    await page.getByRole("button", { name: "Push aktivieren" }).click();
    await page.getByRole("status").filter({ hasText: "Push ist aktiv" }).waitFor();
    assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.ready).scope), origin + "/");
    await page.getByLabel("Bei neuen Finanzguru-Buchungen und Kassenbons benachrichtigen").uncheck();
    await page.getByRole("status").filter({ hasText: "Importmeldungen sind ausgeschaltet" }).waitFor();

    await page.route("**/api/push/test", (route) => route.fulfill({ json: { accepted: true } }));
    await page.getByRole("button", { name: "Testnachricht senden" }).click();
    await page.getByRole("status").filter({ hasText: "hat die Testnachricht angenommen" }).waitFor();
    assert.ok(registrationId, "Chrome registered the actual Cashloop worker");
    await devtools.send("ServiceWorker.deliverPushMessage", {
      origin, registrationId, data: '{"kind":"inbox"}',
    });
    await page.waitForFunction(async () => {
      const worker = await navigator.serviceWorker.ready;
      return (await worker.getNotifications({ tag: "cashloop-inbox" }))
        .some((notification) => notification.data.inbox && /Eingang/.test(notification.body));
    });
    await page.getByRole("button", { name: "Auf diesem Gerät deaktivieren" }).click();
    await page.getByRole("status").filter({ hasText: "Push ist auf diesem Gerät aus" }).waitFor();
    assert.equal(await page.evaluate(async () => (await navigator.serviceWorker.ready).pushManager.getSubscription()), null);
    assert.deepEqual(problems, []);
    console.log("Bookmark navigation, device preferences and the actual service worker passed");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
