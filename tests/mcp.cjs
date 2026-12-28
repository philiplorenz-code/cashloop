const assert = require("node:assert/strict");
const { randomBytes, createHash } = require("node:crypto");
const { createServer } = require("node:http");
const { once } = require("node:events");

module.exports = async function checkMCPConsent(browser, password) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(5000);
  const origin = "http://127.0.0.1:18787";
  const receiver = createServer((_, response) => response.end("OAuth callback fixture"));
  receiver.listen(0, "127.0.0.1");
  await once(receiver, "listening");
  const callback = "http://127.0.0.1:" + receiver.address().port + "/callback";
  try {
    const errors = [];
    page.on("requestfailed", request => errors.push(request.failure().errorText));
    page.on("console", event => {
      if (event.type() === "error") errors.push(event.text());
    });
    const registered = await page.request.post(origin + "/mcp/oauth/register", {
      data: { redirect_uris: [callback], token_endpoint_auth_method: "none" },
    });
    assert.equal(registered.status(), 201);
    const { client_id } = await registered.json();
    const verifier = randomBytes(32).toString("base64url");
    const query = new URLSearchParams({
      client_id, redirect_uri: callback, response_type: "code",
      scope: "cashloop.read", resource: origin + "/mcp", state: "browser-fixture",
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    });
    await page.goto(origin + "/mcp/oauth/authorize?" + query);
    await page.fill("#name", "test");
    await page.fill("#password", password);
    await page.locator("#login button[type=submit]").click();
    await page.getByText("Du bist in Cashloop als").waitFor();
    assert.equal(await page.locator("main p strong").textContent(), "test");
    await page.getByRole("button", { name: "Zugriff zulassen" }).click();
    try {
      await page.waitForURL(url => url.origin + url.pathname === callback);
    } catch (error) {
      throw new Error(errors.join("\n") || error.message, { cause: error });
    }
    const redirect = new URL(page.url());
    assert.equal(redirect.searchParams.get("state"), "browser-fixture");
    assert.equal(redirect.searchParams.get("iss"), origin);
    assert.ok(redirect.searchParams.get("code"));
  } finally {
    await page.close();
    receiver.close();
  }
};
