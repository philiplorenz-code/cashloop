// Emulate the signed template's request against an isolated test server. This
// checks the data contract without installing a shortcut in a personal library.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const template = require("../shortcuts/workflow.json");
module.exports = async function shortcut(p, folder, go) {
  const host = "127.0.0.1:18787";
  const base = "http://" + host;
  assert.equal(new URL(p.url()).origin, base);
  await go("inbox");
  await go("phone");
  const [download] = await Promise.all([
    p.waitForEvent("download"),
    p.click(".shortcut-download"),
  ]);
  assert.equal(download.suggestedFilename(), "An Cashloop senden.shortcut");
  const file = readFileSync(await download.path());
  assert.equal(file.subarray(0, 4).toString(), "AEA1");
  assert(
    file.equals(
      readFileSync(
        join(__dirname, "../cashloop/static/An Cashloop senden.shortcut"),
      ),
    ),
  );
  await go("access:create");
  const key = await p.textContent("#share-key");
  assert(key && !file.includes(key));
  const [server, secret, req, show] = template.WFWorkflowActions.map(
    (a) => a.WFWorkflowActionParameters,
  );
  assert.deepEqual(
    template.WFWorkflowImportQuestions.map((q) => q.ActionIndex),
    [0, 1],
  );
  assert.equal(server.WFTextActionText, "");
  assert.equal(secret.WFTextActionText, "");
  assert(template.WFWorkflowTypes.includes("ActionExtension"));
  assert.equal(req.WFHTTPBodyType, "File");
  assert.equal(req.WFRequestVariable.Value.Type, "ExtensionInput");
  const values = { [server.UUID]: host, [secret.UUID]: key };
  const text = ({ Value }) =>
    Value.string.replace(
      /\uFFFC/g,
      (_, idx) =>
        values[Value.attachmentsByRange["{" + idx + ", 1}"].OutputUUID],
    );
  const url = new URL(text(req.WFURL));
  assert.equal(url.origin, "https://" + host);
  assert.equal(url.pathname, "/api/share");
  const headers = Object.fromEntries(
    req.WFHTTPHeaders.Value.WFDictionaryFieldValueItems.map((item) => [
      text(item.WFKey),
      text(item.WFValue),
    ]),
  );
  const upload = async (name) =>
    fetch(base + url.pathname + url.search, {
      method: req.WFHTTPMethod,
      headers,
      body: readFileSync(join(folder, name)),
    });
  for (const name of ["sample.xlsx", "receipt.png"]) {
    const res = await upload(name);
    assert.equal(res.status, 200);
    values[req.UUID] = await res.text();
    assert.match(text(show.Text), /Datei angenommen/);
  }
  const state = await (await p.request.get(base + "/api/state")).json();
  assert.equal(state.bookings.length, 5);
  assert.equal(state.receipts.length, 1);
  await go("access:disable");
  assert.equal((await upload("sample.xlsx")).status, 401);
  await go("home");
};
