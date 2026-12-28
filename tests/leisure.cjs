const assert = require("node:assert/strict"),
  fs = require("fs"),
  vm = require("vm");
const context = vm.createContext({});
for (const file of ["flows", "network-model", "leisure"])
  vm.runInContext(
    fs.readFileSync(__dirname + "/../cashloop/static/" + file + ".js", "utf8"),
    context,
  );
const { leisurePath, leisureEntries, networkSnapshot } = context;
const spend = { day: "2026-02-01", type: "spend", amount: -2000, id: "s" };
const extra = { day: "2026-02-02", type: "extra", amount: 1500, id: "e" };
const rows = [
  extra,
  spend,
  { ...spend, id: "s2", amount: -550, day: "2026-02-02" },
  { ...spend, id: "credit", day: "2026-02-03", type: "income", amount: 500 },
  { ...spend, id: "reg", day: "2026-02-04", type: "regular", amount: 5000 },
  { ...spend, id: "out", day: "2026-02-04", type: "outgoing", amount: -1000 },
];
const sim = leisurePath(rows, 2000);
assert.equal(sim.first.day, "2026-02-02");
assert.equal(sim.required, 2550);
assert.equal(sim.days[1].withAll, 950);
assert.equal(sim.low.without, -550);
assert.equal(sim.days.at(-1).without, 3950);
assert.equal(leisurePath(rows, 2550).first, undefined);
assert.equal(leisurePath(rows, 2550).required, 2550);
assert.equal(leisurePath(rows, 0, new Set(["e"])).required, 2000);
assert.equal(leisurePath([extra]).required, 0);
assert.equal(leisurePath([], 500).required, 0);
assert.equal(
  leisurePath(
    [spend, { ...extra, day: spend.day, amount: 2000 }],
    0,
    new Set(["e"]),
  ).first,
  undefined,
);
const out = {
  id: "from",
  day: "2026-01-30",
  acct: "A",
  counterAcct: "B",
  transfer: true,
  kind: "Dauerauftrag",
  amount: -10000,
};
const incoming = {
  id: "to",
  day: "2026-02-05",
  acct: "B",
  counterAcct: "A",
  transfer: true,
  amount: 10000,
};
function checked(raw) {
  const s = networkSnapshot(raw, "2026-02-28");
  return leisureEntries(s.entries, "B", s.pairs);
}
assert.equal(checked([out, incoming])[0].type, "regular");
assert.equal(checked([out, incoming])[0].evidence, "inferred");
assert.equal(checked([out, incoming])[0].day, "2026-02-05");
assert.equal(checked([out]).length, 0);
const missing = { ...incoming, counterAcct: "", day: "2026-02-01" };
assert.equal(checked([out, missing])[0].counterAcct, "A");
const split = checked([
  { ...out, original: true },
  ...[-7500, -2500].map((amount, i) => ({
    ...out,
    id: String(i),
    parent: out.id,
    amount,
  })),
  incoming,
]);
assert.equal(split.length, 1);
assert.equal(split[0].type, "regular");
console.log(
  "Leisure opening amount, posting dates, same-day netting, partial references, split and delayed orders passed",
);
