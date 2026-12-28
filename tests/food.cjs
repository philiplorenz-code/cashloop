const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const ctx = {
  app: { addEventListener() {} },
  sum: (a) => a.reduce((n, x) => n + x, 0),
  money: (n) => Math.round(n * 100) / 100,
};
vm.runInNewContext(fs.readFileSync("cashloop/static/food.js", "utf8"), ctx);
const days = ["2026-01-01", "2026-01-08", "2026-01-15", "2026-01-22"];
const receipts = days.map((day) => ({
  day,
  reviewed: true,
  items: [{ name: "Produkt", unit: "Stück", price: 100, quantity: 1 }],
}));
const suggestions = ctx.reorderIdeas(
  receipts,
  { Produkt: "Alias" },
  "2026-01-23",
);
assert.equal(suggestions[0].name, "Alias");
assert.equal(suggestions[0].next, "2026-01-29");
assert.equal(
  ctx.reorderIdeas([...receipts.slice(0, 3), receipts[1]], {}, "2026-01-23")
    .length,
  0,
);
assert.equal(ctx.reorderIdeas(receipts, {}, "2026-03-01").length, 0);
const rows = Array.from({ length: 6 }, (_, w) =>
  Array.from({ length: w % 2 ? 4 : 6 }, (_, d) => ({
    day: new Date(Date.UTC(2026, 11, 20 - w * 7 - d))
      .toISOString()
      .slice(0, 10),
    category: "Lebensmittel",
    amount: -1000,
  })),
).flat();
const result = ctx.weeklyFood(rows, "2026-12-22");
assert.equal(result.end, "2026-12-20");
assert.equal(result.few.avg, 4000);
assert.equal(result.many.avg, 6000);
assert.equal(result.visits, 24);
const twice = ctx.foodSummary([rows[0], rows[0]], "2026")[2];
assert.equal(twice.count, 2);
assert.equal(twice.days, 1);
console.log("Food comparisons and reorder cadence passed");
