const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const basket = vm.runInNewContext(
  fs.readFileSync(
    path.join(__dirname, "../cashloop/static/receipts.js"),
    "utf8",
  ) + "\nbasketAnalysis",
  { shift: () => "2025-11" },
);
const bon = (day, quantity, unit, price, party = "A", reviewed = true) => ({
  reviewed,
  day,
  party,
  items: [{ name: "Sensitive", quantity, unit, price }],
});
const receipts = [
  bon("2025-11-12", 1, "kg", 500),
  bon("2025-12-01", 800, "g", 500),
  bon("2025-12-02", 1, "kg", 400, "B"),
  bon("2025-12-03", 1, "kg", 50000, "B", false),
  bon("2025-12-20", 1, "kg", 60000, "B"),
];
const result = basket(receipts, { Sensitive: "Test" }, "2025-12", "2025-12-10");
assert.equal(result.comparable, 1);
assert.equal(result.change, 0);
const row = result.rows[0];
assert.equal(row.current.cost, 900);
assert.equal(row.name, "Test");
assert.equal(row.less.to, 0.8);
assert.equal(row.shops[0].shop, "B");
assert.equal(row.volume + row.price, 400);
assert.equal(
  basket(receipts, {}, "2025", "2025-12-10").rows[0].current.cost,
  1400,
);
assert.equal(
  basket(
    [...receipts, bon("2025-12-02", 1, "kg", -20)],
    {},
    "2025-12",
    "2025-12-10",
  ).change,
  null,
);
console.log("Warenkorb, Preisvergleich, Codewörter und Mengen geprüft.");
