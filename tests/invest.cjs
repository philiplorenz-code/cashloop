const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict"),
  path = require("node:path");
const source = ["ui", "navigation", "model", "trade", "invest"]
  .map((name) =>
    fs.readFileSync(
      path.join(__dirname, "../cashloop/static", name + ".js"),
      "utf8",
    ),
  )
  .join("\n");
const {
  investProjection: simulate,
  investCSV: csv,
  investHeader: header,
  investTotals,
  view,
} = vm.runInNewContext(
  source +
    `
state={today:"2026-07-07"};
({investProjection,investCSV,investHeader,investTotals,view:(positions,dividends=[])=>{u={portfolio:{positions,dividends}};return invest()}})`,
  {
    history: {}, performance: {timeOrigin: 0}, window: { addEventListener() {} }, document: { addEventListener() {},
      querySelector() {
        return { addEventListener() {} };
      },
    },
  },
);
const defaults = {
  start: 0,
  extra: 0,
  rate: 150,
  returnPct: 0,
  fee: 0,
  inflation: 0,
  draw: 4,
  years: 1,
  increase: 0,
  tax: 0,
  needs: 6,
  income: 0,
  withdraw: 0,
};
const project = (overrides) => simulate({ ...defaults, ...overrides });
const close = (a, b) =>
  assert.ok(Math.abs(a - b) < 0.00001, `${a} differs from ${b}`);
assert.equal(project().balance, 1800);
assert.equal(project().hit, 12);
assert.equal(project({ years: 2, increase: 10 }).paid, 3780);
assert.equal(project({ income: 6 }).hit, 0);
assert.equal(project({ inflation: 2 }).hit, null);
const growth = project({
  start: 800,
  extra: 200,
  rate: 0,
  returnPct: 10,
  fee: 1,
  tax: 25,
  inflation: 2,
});
close(growth.balance, 1089);
close(growth.real, (1089 - 89 * 0.25) / 1.02);
close(project({ returnPct: -100 }).balance, 150);
const depletion = project({ start: 200, rate: 0, withdraw: 50 });
assert.equal(depletion.balance, 0);
assert.equal(depletion.withdrawn, 200);
assert.equal(depletion.unpaid, 400);
const row = "<Test>;ETF;;2,5;80;100;150;0,2;Welt;Gemischt;Titel A, Titel B";
const rows = csv(header + "\n" + row, []);
assert.equal(investTotals(rows).value, 250);
assert.equal(investTotals(rows).fees, 0.5);
assert.throws(() => csv(header + "\n" + row, rows), /existiert/);
assert.throws(() => csv(header + "\n" + row + "\n" + row, []), /Zeile 3/);
assert.throws(
  () => csv(header + "\n" + row.replace("2,5", "1.000,23"), []),
  /Zeile 2/,
);
assert.throws(
  () => csv(header + "\n" + row.replace("2,5", "-2"), []),
  /Zeile 2/,
);
assert.match(view([]), /Sparplan simulieren/);
assert.match(view(rows), /&lt;Test&gt;/);
assert.doesNotMatch(view(rows), /<Test>/);
console.log("Invest tests passed");
