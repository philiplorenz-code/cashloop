const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const context = vm.createContext({});
const model = vm.runInContext(
  ["flows", "network-model"]
    .map((n) =>
      fs.readFileSync(
        path.join(__dirname, "../cashloop/static/" + n + ".js"),
        "utf8",
      ),
    )
    .join("\n") + "\naccountNetwork",
  context,
);
const make = (id, acct, amount, counterAcct = "", day = "2026-03-01") => ({
  id,
  acct,
  amount,
  counterAcct,
  day,
  kind: "Ueberweisung",
  transfer: true,
  account: "Girokonto",
  bank: "Bank",
});
const out = make("out", "A", -14000, "B");
const credit = make("credit", "B", 14000, "A", "2026-03-02");
const salary = {
  ...make("salary", "A", 120000, "", "2026-02-27"),
  transfer: false,
  category: "Lohn / Gehalt",
  budgetMonth: "2026-03",
};
const expense = { ...make("spend", "B", -9000), transfer: false };
const income = { ...make("refund", "B", 2000), transfer: false };
const run = (rows, period = "2026-03", from, to) =>
  model(rows, "2026-03-31", period, from, to);
const sample = [
  credit,
  expense,
  { ...out, kind: "Dauerauftrag" },
  salary,
  income,
];
const n = run(sample);
assert.equal(n.nodes.size, 2);
assert.equal(n.edges.length, 1);
assert.equal(n.edges[0].standing, true);
assert.equal(n.edges[0].confidence, "paired");
assert.equal(n.edges[0].counterpart.id, "credit");
assert.equal(n.edges[0].day, out.day);
assert.equal(n.nodes.get("A").outgoing, 14000);
assert.equal(n.nodes.get("B").incoming, 14000);
assert.equal(n.nodes.get("A").salary, 120000);
assert.equal(n.nodes.get("B").income, 2000);
assert.equal(n.nodes.get("B").expense, 9000);
assert.equal(n.salaries[0].day, "2026-02-27");
assert.equal(run(sample, "2026-02").salaries.length, 0);
assert.equal(
  run(sample, "2026-03", "2026-03-01", "2026-03-31").salaries.length,
  0,
);
assert.equal(
  run(sample, "2026-03", "2026-02-27", "2026-03-01").salaries.length,
  1,
);
assert.equal(
  run(sample, "2026-03", "2026-02-27", "2026-03-01").edges.length,
  1,
);

// A posting that crosses months appears once, attributed to the outgoing day.
const crossing = [{ ...out, day: "2026-02-28" }, credit];
assert.equal(run(crossing).edges.length, 0);
assert.equal(run(crossing, "2026-02").edges[0].to, "B");
assert.equal(run(crossing, "2026").edges.length, 1);

// Bank holidays can delay a reciprocal posting for up to a week.
for (const day of ["2026-03-05", "2026-03-08"]) {
  const delayed = { ...credit, day };
  const paired = run([delayed, out]);
  assert.equal(paired.edges.length, 1);
  assert.equal(paired.edges[0].confidence, "inferred");
  assert.equal(paired.edges[0].counterpart.id, "credit");
  assert.equal(paired.nodes.get("B").incoming, 14000);
  const oneSide = run([out, { ...delayed, counterAcct: "" }]);
  assert.equal(oneSide.edges[0].confidence, "reference");
  assert.equal(oneSide.unmatched.length, 1);
}
assert.equal(
  run([out, { ...credit, day: "2026-03-04" }]).edges[0].confidence,
  "paired",
);
assert.equal(run([out, { ...credit, day: "2026-03-09" }]).edges.length, 2);
const nearest = run([
  out,
  { ...credit, id: "late", day: "2026-03-07" },
  credit,
]);
assert.equal(nearest.edges[0].counterpart.id, "credit");

// Repeated same-day moves between the same two accounts are not duplicate imports.
const twice = run([out, credit, { ...out, id: "x" }, { ...credit, id: "y" }]);
assert.equal(twice.edges.length, 2);
assert.equal(twice.nodes.get("A").outgoing, 28000);
assert.equal(new Set(twice.edges.map((x) => x.counterpart.id)).size, 2);

// One-sided transfer with an identifiable destination (including a dormant account).
const reference = run([out, { ...expense, day: "2025-03-01" }]);
assert.equal(reference.edges[0].confidence, "reference");
assert.equal(run([out]).unmatched[0].confidence, "unknown");
assert.equal(run([credit, salary]).edges[0].from, "A");
assert.equal(
  run([out, { ...credit, counterAcct: "" }]).edges[0].confidence,
  "inferred",
);
assert.equal(
  run([out, { ...credit, counterAcct: "external" }]).edges[0].confidence,
  "inferred",
);

// Explicitly conflicting account IDs are never inferred from matching amounts.
const other = make("other", "C", -14000);
const conflict = run([
  out,
  { ...credit, counterAcct: "C" },
  { ...other, transfer: false },
]);
assert.ok(conflict.edges.every((x) => x.confidence === "reference"));
const alone = make("no-reference", "A", -14000);
const unknown = make("unknown", "B", 14000);
assert.equal(run([alone, unknown]).edges[0].confidence, "inferred");
assert.equal(
  run([alone, { ...unknown, counterAcct: "external" }]).edges.length,
  0,
);
assert.equal(run([alone, { ...unknown, day: "2026-03-02" }]).edges.length, 0);
const ambiguous = run([alone, other, unknown]);
assert.equal(ambiguous.edges.length, 0);
assert.equal(ambiguous.unmatched.length, 3);
assert.ok(ambiguous.unmatched.every((x) => x.confidence === "ambiguous"));
const tied = run([out, credit, { ...out, id: "e", day: "2026-03-03" }]);
assert.equal(tied.edges.length, 2);
assert.equal(tied.unmatched[0].confidence, "ambiguous");
assert.equal(run([{ ...out, counterAcct: "A" }]).edges.length, 0);

// Split parents are replaced by their children, future entries excluded.
const split = run([
  { ...out, original: true },
  { ...out, id: "part", parent: out.id, transfer: false, counterAcct: "" },
  credit,
  { ...out, id: "future", day: "2026-04-01" },
]);
assert.equal(split.edges.length, 1);
assert.equal(split.edges[0].id, "part");
assert.equal(split.expenses.length, 0);

// Two categories on one side of a transfer must not double the graph total.
const parent = { ...out, original: true, amount: -10000 };
const whole = { ...credit, amount: 10000 };
const parts = [-6000, -4000].map((amount, index) => ({
  ...out,
  id: "part" + index,
  amount,
  parent: parent.id,
  counterAcct: "",
  transfer: false,
}));
const grouped = run([whole, ...parts, parent]);
assert.equal(grouped.edges.length, 1);
assert.equal(grouped.edges[0].booking.id, parent.id);
assert.equal(grouped.edges[0].booking.splitParts.length, 2);
assert.equal(grouped.edges[0].counterpart.id, whole.id);
assert.equal(grouped.nodes.get("A").outgoing, 10000);
assert.equal(grouped.nodes.get("B").incoming, 10000);
assert.equal(parent.original, true);
assert.equal(parts[0].transfer, false);
const both = run([
  ...parts,
  parent,
  { ...whole, original: true },
  { ...whole, parent: whole.id, id: "c1", amount: 2500 },
  { ...whole, parent: whole.id, id: "c2", amount: 7500 },
]);
assert.equal(both.edges.length, 1);
assert.equal(both.edges[0].counterpart.id, whole.id);
assert.equal(both.edges[0].counterpart.splitParts.length, 2);
const different = run([parent, parts[0], { ...parts[1], counterAcct: "C" }]);
assert.equal(different.unmatched.length, 2);
const mixed = run([
  { ...parent, transfer: false },
  { ...parts[0], transfer: true },
  parts[1],
]);
assert.equal(mixed.expenses[0].amount, 4000);
assert.equal(mixed.unmatched[0].amount, 6000);
assert.equal(
  run([parent, parts[0], { ...parts[1], amount: -3000 }]).unmatched.length,
  2,
);
const repeating = run(
  ["01", "02", "03"]
    .map((m) => ({ ...out, id: m, day: "2026-" + m + "-01" }))
    .concat(credit),
);
assert.equal(repeating.edges[0].inferred, true);
assert.equal(repeating.edges[0].standing, true);

// IDs, not account labels, distinguish many accounts and same-day transfers.
const rows = Array.from({ length: 100 }, (_, i) => [
  make("d" + i, "A", -100, "B" + i),
  make("c" + i, "B" + i, 100, "A"),
]).flat();
const many = run(rows.reverse());
assert.equal(many.nodes.size, 101);
assert.equal(many.edges.length, 100);
assert.equal(many.nodes.get("A").outgoing, 10000);
assert.equal(many.unmatched.length, 0);

// A payday view combines two budget periods and a custom date window.
// Count full-history operations instead of asserting wall-clock timings.
const calls = { flowEntries: 0, networkTransfers: 0 };
for (const key of Object.keys(calls)) {
  const original = context[key];
  context[key] = (...args) => {
    calls[key]++;
    return original(...args);
  };
}
const ledger = [...sample];
const march = run(ledger);
march.accounts.clear();
march.nodes.get("A").outgoing = 0;
march.edges.length = 0;
assert.equal(run(ledger, "2026-04").edges.length, 0);
const cycle = run(ledger, "2026-03", "2026-02-27", "2026-03-31");
assert.equal(cycle.accounts.size, 2);
assert.equal(cycle.nodes.get("A").outgoing, 14000);
assert.equal(cycle.edges[0].confidence, "paired");
assert.deepEqual(calls, { flowEntries: 1, networkTransfers: 1 });
// Different ledger, day cutoff, or appended rows must invalidate matching.
const refreshed = ledger.map((x) => (x === credit ? { ...x, amount: 900 } : x));
assert.equal(run(refreshed).edges.length, 2);
assert.equal(
  model(ledger, "2026-03-01", "2026-03").edges[0].confidence,
  "reference",
);
assert.equal(run(ledger).edges[0].confidence, "paired");
ledger.push({ ...out, id: "extra" });
assert.equal(run(ledger).edges.length, 2);
assert.deepEqual(calls, { flowEntries: 5, networkTransfers: 5 });
console.log(
  "Account transfer graph: 101 accounts, pairs, ambiguity, split, salary and period checks passed.",
);
