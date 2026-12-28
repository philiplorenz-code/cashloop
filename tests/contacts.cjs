const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const context = { app: { addEventListener() {} }, u: {} };
vm.runInNewContext(
  fs.readFileSync(
    path.join(__dirname, "../cashloop/static/contacts.js"),
    "utf8",
  ),
  context,
);
const { contactIndex, contactMatches, contactDocumentIndex } = context;
const rows = [
  {
    party: "Apple Services",
    amount: -1199,
    day: "2025-01-02",
    purpose: "RF-0456",
  },
  { party: "Apple", amount: -1399, day: "2025-03-01" },
  { party: "APPLE.COM/BILL", amount: 1399, day: "2025-03-03" },
  { party: "Apple Pay", amount: -100, day: "2025-03-05" },
  { party: "Beispiel", amount: 2000, role: "Kunde", day: "2025-03-06" },
];
const groups = contactIndex(rows);
assert.equal(groups.length, 3);
const apple = groups.find((g) => g.name === "Apple");
assert.equal(apple.rows.length, 3);
assert.deepEqual([...apple.roles], ["Lieferant"]);
assert.equal(contactMatches(apple, "apple rf-0456")[0], rows[0]);
assert.equal(contactMatches(apple, "11,99 02.01.2025")[0], rows[0]);
assert.equal(contactMatches(apple, "11,99 01.03.2025").length, 0);
assert.equal(contactIndex(rows, { "Apple Services": "Musik" }).length, 4);
const candidates = contactDocumentIndex(rows);
assert.equal(
  candidates({ party: "Apple", day: "2025-02-28", title: "Rechnung" })[0],
  rows[1],
);
assert.equal(
  candidates({ party: "Apple", day: "2025-01-01", title: "Rechnung" })[0],
  rows[0],
);
console.log(
  "Contact grouping, payment search and Paperless suggestions passed.",
);
