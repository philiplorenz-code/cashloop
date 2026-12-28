const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const context = vm.createContext({});
vm.runInContext(
  fs.readFileSync(__dirname + "/../cashloop/static/performance.js", "utf8"),
  context,
);
const { portfolioPerformance: calculate } = context;
const day = (n) => "2026-03-" + String(n).padStart(2, "0");
const event = (n, kind, units, amount, symbol = "A", tax = 0, fee = 0) => ({
  date: day(n),
  kind,
  units,
  amount,
  symbol,
  tax,
  fee,
  name: symbol,
  asset: "STOCK",
});
const quote = (...values) => ({
  prices: Object.fromEntries(values.map((price, i) => [day(i + 1), price])),
});
const eq = (a, b) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < 1e-8, a + " vs " + b);
const buy = event(1, "BUY", 10, -100);
const q = { A: quote(10, 11, 11, 11, 10, 10, 10, 10, 10, 10) };
const rows = [
  buy,
  event(2, "CUSTOMER_INBOUND", 0, 2000),
  event(2, "INTEREST_PAYMENT", 0, 4),
  event(3, "BUY", 10, -110),
  event(4, "SELL", -10, 110),
  event(5, "DIVIDEND", 10, 12, "A", -2),
  event(6, "FREE_RECEIPT", 30, 0),
  event(7, "SELL", -20, 200, "A", -2, -1),
  event(8, "EARNINGS", 0, 0, "A", -1),
];
const p = calculate([...rows].reverse(), q, day(6));
assert.equal(p.from, day(1));
assert.equal(p.assets[0].units, 40);
eq(p.value, 400);
eq(p.dividends, 10);
eq(p.returnPct, 10);
eq(p.change, 10);
eq(p.assets[0].weight, 100);
eq(p.assets[0].dayPct, 0);
assert.equal(p.assets[0].yearPct, null);
const charged = calculate(rows, q, day(8));
eq(charged.change, 6);
eq(charged.returnPct, 100 * (1.1 * (397 / 400) * (199 / 200) - 1));
const split = calculate(
  [buy, event(3, "SPLIT", 10, 0)],
  { A: { ...quote(5, 5, 5), splits: { [day(3)]: 2 } } },
  day(3),
);
eq(split.values[0].value, 100);
eq(split.value, 100);
eq(split.returnPct, 0);
const unknown = calculate(
  [buy, event(3, "SPLIT", 10, 0)],
  { A: quote(5, 5, 5) },
  day(3),
);
assert.equal(unknown.values[0].value, null);
assert.equal(unknown.from, day(3));
assert.equal(unknown.returnPct, null);
const merger = calculate(
  [buy, event(2, "MERGER", -10, 0), event(2, "MERGER", 2, 0, "B")],
  { A: quote(10), B: quote(null, 50) },
  day(2),
);
eq(merger.change, 0);
eq(merger.value, 100);
assert.equal(merger.count, 1);
const incomplete = calculate([buy, event(2, "BUY", 5, -500, "B")], q, day(3));
assert.equal(incomplete.covered, 1);
assert.equal(incomplete.count, 2);
assert.equal(incomplete.gap, true);
assert.equal(incomplete.values.at(-1).value, null);
eq(incomplete.coveredValues.at(-1).value, 110);
assert.equal(incomplete.returnPct, null);
assert.equal(incomplete.assets[1].value, null);
const resumed = calculate(
  [buy],
  { A: { prices: { [day(1)]: 10, [day(10)]: 15, [day(11)]: 16 } } },
  day(11),
);
assert.equal(resumed.values[8].value, null);
eq(resumed.change, 10);
assert.equal(resumed.from, day(10));
const stale = calculate([buy], { A: quote(10) }, day(9));
assert.equal(stale.covered, 0);
assert.equal(stale.assets[0].price, null);
assert.equal(stale.value, 0);
assert.equal(
  calculate([buy], { A: { ...quote(10), currency: "USD" } }, day(2)).covered,
  0,
);
assert.equal(calculate([buy], q, day(1)).change, null);
assert.equal(calculate([], {}, day(1)).count, 0);
assert.equal(
  calculate([event(1, "SELL", -1, 10)], q, day(2)).values[0].value,
  null,
);
const ipo = calculate(
  [buy, event(2, "IPO_SUBSCRIPTION", 0, -100, "B"), event(3, "BUY", 5, 0, "B")],
  { A: quote(10, 10, 10), B: quote(null, null, 20) },
  day(3),
);
eq(ipo.change, 0);
const unbooked = calculate(
  [buy],
  { A: { ...quote(5, 5, 5), splits: { [day(3)]: 2 } } },
  day(3),
);
eq(unbooked.values[0].value, 100);
assert.equal(unbooked.values.at(-1).value, null);
const reverse = calculate(
  [buy, event(2, "REVERSE_SPLIT", -9, 0)],
  { A: { ...quote(100, 100), splits: { [day(2)]: 0.1 } } },
  day(2),
);
eq(reverse.change, 0);
eq(reverse.value, 100);
console.log("Portfolio coverage, dividends, flows, splits and returns passed");
{
  const rows = [
    buy,
    event(2, "REVERSE_SPLIT", -10, 0),
    event(2, "REVERSE_SPLIT", 1, 0, "B"),
  ];
  const prices = { B: { ...quote(100, 105), splits: { [day(2)]: 0.1 } } };
  const joined = calculate(rows, prices, day(2));
  eq(joined.values[0].value, 100);
  eq(joined.returnPct, 5);
  prices.B.splits[day(2)] = 0.2;
  assert.equal(calculate(rows, prices, day(2)).values[0].value, null);
}
