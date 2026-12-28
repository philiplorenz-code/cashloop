const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = ["flows", "planning"]
  .map((name) =>
    fs.readFileSync(
      path.join(__dirname, "../cashloop/static", name + ".js"),
      "utf8",
    ),
  )
  .join("\n");
const { leisureMonth, businessCoverage, businessLag, purchasePath, forecast } =
  vm.runInNewContext(
    source +
      "\n({leisureMonth,businessCoverage,businessLag,purchasePath,forecast})",
    {
      app: { addEventListener() {} },
      money: (n) => Math.round(n * 100) / 100,
      sum: (values) => values.reduce((a, b) => a + b, 0),
      state: { today: "2026-03-16" },
      month: (d) => d.slice(0, 7),
      empty: { time: "2026-03" },
      times: ["2026-03", "2026-02", "2026-01"],
      data: [{ budgetMonth: "2026-02" }],
      u: { liquid: 900, held: 200, buffer: 300, rate: 25, wishes: [] },
      cautious: false,
      totals: (q) => ({ net: q.scope === "Gewerbe" ? 400 : 250 }),
    },
  );
const rows = [
  { type: "spend", day: "2026-03-19", amount: -400 },
  { type: "spend", day: "2026-03-14", amount: -750 },
  { type: "extra", day: "2026-03-17", amount: 600 },
  { type: "spend", day: "2026-04-04", amount: -550 },
];
const m = leisureMonth(rows, "2026-03", 1000);
assert.equal(m.exhausted, "2026-03-19");
assert.equal(m.spent, 1150);
assert.equal(m.extra, 600);
assert.equal(m.beyond[0].amount, -150);
assert.equal(leisureMonth(rows, "2026-03", null).beyond.length, 0);
assert.equal(leisureMonth(rows, "2026-03", 1150).beyond.length, 0);
assert.equal(leisureMonth(rows, "2026-01", 0).observed, false);
const payments = [
  { id: "A", amount: -100 },
  { id: "B", amount: -500 },
  { id: "C", amount: 300, day: "2026-03-25" },
];
const links = { 11: "A", 15: "C" };
assert.equal(
  businessCoverage(payments, links, [{ reviewed: false, booking: "B" }]).open[0]
    .id,
  "B",
);
assert.equal(
  businessCoverage(payments, links, [{ reviewed: true, booking: "B" }]).open
    .length,
  0,
);
assert.equal(
  businessLag(
    payments,
    [{ id: 15, type: "Rechnung", day: "2026-03-21" }],
    links,
  )[0].days,
  4,
);
assert.equal(
  businessLag(
    payments,
    [{ id: 15, type: "Rechnung", day: "2026-03-30" }],
    links,
  ).length,
  0,
);
assert.equal(forecast().initial, 400);
assert.equal(forecast().monthly, 150);
const wishes = [
  { price: 200, fee: 10 },
  { price: 120, fee: 0 },
];
const f = purchasePath(10, 100, wishes);
assert.deepEqual([...f.purchases], [2, 4]);
assert.equal(f.series[12], 780);
assert.equal(purchasePath(10, 100, wishes.slice(1)).purchases[0], 2);
assert.equal(purchasePath(-100, 100, wishes).purchases[0], 4);
console.log(
  "Freizeitbudget, Belegprüfung, Zahlungsdauer und Kaufkraftsimulation bestanden.",
);
