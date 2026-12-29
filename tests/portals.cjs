const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { EventEmitter } = require("node:events");
const { Readable } = require("node:stream");
const {
  portalOrigin,
  checkFile,
  capture,
} = require("../scripts/portal-download.cjs");
const origin = "https://kanzlei.example.invalid";
assert.equal(portalOrigin("addison", origin), origin);
for (const value of [
  "http://kanzlei.example.invalid",
  origin + "/login",
  origin + "?access=a",
  "https://user:pw@example.invalid",
])
  assert.throws(() => portalOrigin("addison", value));
assert.equal(
  checkFile("lexware", "Export.zip", Buffer.from("504b0304", "hex")),
  "zip",
);
assert.equal(
  checkFile("lexware", "Export.csv", Buffer.from("RG-Nr.;Datum;Betrag")),
  "csv",
);
assert.throws(() =>
  checkFile("addison", "Datei.pdf", Buffer.from("<html>login</html>")),
);
assert.throws(() =>
  checkFile("lexware", "Datei.csv", Buffer.from("Benutzer;Passwort")),
);
const source = ["model", "invoices", "articles"]
  .map((k) =>
    fs.readFileSync(
      path.join(__dirname, "../cashloop/static", k + ".js"),
      "utf8",
    ),
  )
  .join("\n");
const status = vm.runInNewContext(source + "\narticleStatus");
const article = { Status: "Veröffentlicht", Number: "RE1" };
const invoice = { number: "RE1", gross: 7500, links: ["a", "a"] };
const credits = new Map([["a", { amount: 4500 }]]);
assert.equal(
  status({ ...article, Number: "" }, [], credits).status,
  "Rechnung fehlt",
);
assert.equal(
  status(article, [invoice, invoice], credits).status,
  "Zuordnung prüfen",
);
assert.equal(status(article, [invoice], credits).p.paid, 4500);
assert.equal(status(article, [invoice], credits).status, "Teilzahlung");
assert.equal(
  status({ ...article, Status: "Abgegeben" }, [invoice], credits).status,
  "Abgegeben",
);
(async () => {
  const dir = fs.mkdtempSync(
    path.join(require("node:os").tmpdir(), "cashloop-fixture-"),
  );
  try {
    const page = new EventEmitter();
    page.url = () => origin;
    const dl = {
      url: () => origin + "/test",
      suggestedFilename: () => "../../test.pdf",
      createReadStream: () => Readable.from([Buffer.from("%PDF-TEST\n%%EOF")]),
    };
    page.waitForEvent = async () => dl;
    assert.equal(await capture(page, origin, "addison", dir), "pdf");
    await assert.rejects(capture(page, origin, "addison", dir), {
      code: "EEXIST",
    });
    dl.url = () => "https://other.invalid";
    await assert.rejects(capture(page, origin, "addison", dir), /abweichend/);
    const files = fs.readdirSync(dir);
    assert.equal(files.length, 1);
    assert.match(files[0], /^addison-[a-f0-9]{64}\.pdf$/);
    assert.equal(fs.statSync(path.join(dir, files[0])).mode & 0o777, 0o600);
    console.log("Portalgrenzen, Doppeldownload und Artikelabgleich geprüft.");
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
})();

const timeline = vm.runInNewContext(source + "\narticleTimeline");
const milestones = { Commissioned: "2025-03-24", Submitted: "2025-03-30" };
const published = { ...article, Published: "2025-04-03" };
const bank = new Map([
  ["first", { day: "2025-04-02", amount: 2500 }],
  ["last", { day: "2025-04-08", amount: 5000 }],
]);
const tracked = (links, item = published) =>
  timeline(item, milestones, { ...invoice, links, paidOn: "2025-04-02" }, bank, "2025-04-10");
const paid = tracked(["last", "first", "last"]);
assert.deepEqual([...paid.gaps], [6, 4, 5]);
assert.equal(paid.total, 15);
assert.equal(tracked(["first"]).total, null);
assert.equal(tracked(["last", "first", "missing"]).total, null);
assert.equal(tracked([], article).gaps[1], null);
assert.equal(tracked([], {...published, Published: "2025-04-12"}).gaps[1], null);
assert.equal(tracked(["first","last"], {...published, Published: "2025-04-09"}).gaps[2], -1);
