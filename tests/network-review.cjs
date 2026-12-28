const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const context = {
  sum: (values) => values.reduce((a, b) => a + b, 0),
  app: { addEventListener() {} },
  u: {},
  state: { bookings: [], today: "2026-03-30" },
  shift: (m, d) =>
    new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + d, 1))
      .toISOString()
      .slice(0, 7),
};
vm.runInNewContext(
  ["flows", "network-model", "network-review", "network"]
    .map((name) =>
      fs.readFileSync(
        __dirname + "/../cashloop/static/" + name + ".js",
        "utf8",
      ),
    )
    .join("\n"),
  context,
);
const route = (from, to, amount, day) => ({ from, to, amount, day });
const prev = {
  start: "2026-01-30",
  end: "2026-02-25",
  cycle: true,
  hasActivity: true,
  edges: [
    route("A", "B", 200, "2026-02-02"),
    route("A", "B", 600, "2026-02-12"),
    route("B", "A", 500, "2026-02-13"),
  ],
};
const current = {
  start: "2026-02-26",
  end: "2026-03-11",
  cycle: true,
  hasActivity: true,
  edges: [
    route("A", "B", 700, "2026-03-01"),
    route("B", "A", 500, "2026-03-02"),
    route("C", "B", 500, "2026-03-03"),
  ],
};
const compare = context.netComparison(current, prev, "A");
assert.equal(compare.days, 14);
assert.equal(compare.priorEnd, "2026-02-12");
assert.equal(compare.rows.length, 2);
assert.equal(compare.rows[0].diff, 500);
assert.equal(compare.rows[1].diff, -100);
assert.equal(
  context.netComparison(current, { ...prev, cycle: false }, "A"),
  null,
);
assert.equal(
  context.netComparison(current, { ...prev, end: current.start }, "A"),
  null,
);
assert.equal(
  context.netComparison(current, { ...prev, hasActivity: false }, "A"),
  null,
);
const follow = context.netFollowups(
  [
    ...current.edges,
    route("C", "B", 100, "2026-03-01"),
    route("A", "B", 300, "2026-03-03"),
  ].reverse(),
);
assert.equal(follow.length, 1);
assert.equal(follow[0].days, 1);
assert.equal(follow[0].initial, 800);
assert.equal(follow[0].amount, 800);
assert.equal(follow[0].later.length, 2);
const pay = {
  id: "salary",
  day: "2026-02-26",
  budgetMonth: "2026-03",
  category: "Gehalt",
  acct: "A",
  amount: 6000,
  bank: "X",
};
context.state.bookings.push(pay);
const early = context.netModel("2026-02", "cycle");
assert.equal(early.end, "2026-02-25");
assert.equal(early.salaries.length, 0);
assert.equal(early.shortened, true);
assert.equal(context.netModel("2026-02", "calendar").salaries.length, 1);
assert.equal(context.netModel("2026-03", "cycle").salaries.length, 1);
pay.bank = "Y";
context.state = { ...context.state };
assert.equal(context.netModel("2026-03", "cycle").nodes.get("A").bank, "Y");
assert.equal(
  context.netEvidence({ confidence: "reference", booking: { amount: 50 } }),
  "Nur Eingang belegt",
);
console.log(
  "Comparison windows, follow-ups, missing payday, cache and one-sided evidence passed.",
);
