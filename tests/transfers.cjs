const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { flowEntries, leisureEntries, flowAmount, flowGroups } =
  vm.runInNewContext(
    fs.readFileSync(
      path.join(__dirname, "../cashloop/static/flows.js"),
      "utf8",
    ) +
      "\n" +
      fs.readFileSync(
        path.join(__dirname, "../cashloop/static/network-model.js"),
        "utf8",
      ) +
      "\n({flowEntries, leisureEntries, flowAmount, flowGroups})",
    { sum: (values) => values.reduce((a, b) => a + b, 0) },
  );
const series = ["2025-11-06", "2025-12-08", "2026-01-06"].map((day, i) => ({
  day,
  id: "series" + i,
  acct: "A",
  counterAcct: "F",
  transfer: 1,
  kind: "Sonstige",
  amount: -25000,
}));
const today = "2026-01-31";
const inferred = (rows) =>
  flowEntries(rows, today).filter((x) => x.inferredOrder);
assert.equal(inferred(series).length, 3);
assert.equal(inferred(series.slice(0, 2)).length, 0);
assert.equal(
  inferred([...series, { ...series[1], id: "duplicate" }]).length,
  0,
);
for (const change of [
  { day: "2026-01-12" },
  { day: "2026-02-06" },
  { counterAcct: "B" },
  { amount: -26000 },
  { kind: "SEPA-Lastschrift" },
]) {
  assert.equal(
    inferred([series[0], series[1], { ...series[2], ...change }]).length,
    0,
  );
}
const credit = {
  ...series[2],
  id: "credit",
  acct: "F",
  counterAcct: "A",
  amount: 25000,
};
const regular = leisureEntries(flowEntries([...series, credit], today), "F")[0];
assert.equal(regular.type, "regular");
assert.equal(regular.inferredOrder, true);

const day = "2026-03-01";
const standing = {
  day,
  id: "s",
  transfer: 1,
  acct: "A",
  counterAcct: "F",
  amount: -30000,
  kind: "Dauerauftrag",
};
const incoming = {
  day: "2026-03-02",
  id: "i",
  transfer: 1,
  acct: "F",
  counterAcct: "A",
  amount: 30000,
  kind: "Ueberweisung",
};
const extra = { ...incoming, id: "e", amount: 5050 };
const purchase = { day, id: "p", acct: "F", original: 1, amount: -5200 };
const parts = [-5000, -200].map((amount, index) => ({
  day,
  acct: "F",
  id: "part" + index,
  parent: "p",
  amount,
}));
const entries = flowEntries(
  [
    standing,
    incoming,
    extra,
    purchase,
    ...parts,
    { ...incoming, day: "2026-04-04", id: "f" },
    { ...incoming, id: "o", amount: -3000 },
    { ...incoming, id: "refund", transfer: 0 },
  ],
  "2026-03-03",
);
const groups = flowGroups(leisureEntries(entries, "F"), (x) => x.type);
const values = Object.fromEntries(
  groups.map((g) => [g.name, flowAmount(g.rows)]),
);
assert.deepEqual(values, {
  regular: 30000,
  extra: 5050,
  spend: 5200,
  outgoing: 3000,
  income: 30000,
});
assert.equal(
  leisureEntries([standing, incoming, { ...standing, id: "conflict" }], "F")[0]
    .type,
  "extra",
);
assert.equal(
  leisureEntries(
    [standing, incoming, { ...incoming, id: "duplicate" }],
    "F",
  ).filter((x) => x.type === "regular").length,
  0,
);
assert.equal(
  leisureEntries([standing, { ...incoming, day: "2026-03-10" }], "F")[0].type,
  "extra",
);
assert.equal(
  leisureEntries([{ ...incoming, kind: "Dauerauftrag" }], "F")[0].type,
  "regular",
);
assert.equal(
  leisureEntries(
    flowEntries([{ ...purchase, transfer: 1 }, ...parts], day),
    "F",
  )[0].type,
  "outgoing",
);
console.log(
  "Freizeitkonto: matching, ambiguity, split, future and amount checks passed.",
);
