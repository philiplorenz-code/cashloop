const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const context = vm.createContext({
  history: {}, performance: {timeOrigin: 0}, window: { addEventListener() {} }, document: { addEventListener() {}, querySelector: () => ({ addEventListener() {} }) },
});
for (const name of [
  "ui", "navigation",
  "model",
  "contacts",
  "flows",
  "network-model",
  "allocation",
  "salary",
])
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../cashloop/static", name + ".js"),
      "utf8",
    ),
    context,
  );
const month = "2026-01";
const row = {
  day: "2026-01-03",
  budgetMonth: month,
  role: "Privat",
  party: "Markt",
  amount: -555,
  category: "Lebensmittel",
  acct: "F",
  account: "Freizeit",
  id: "1",
};
const salary = {
  ...row,
  day: "2025-12-27",
  category: "Lohn / Gehalt",
  amount: 110000,
};
const actual = context.allocationMonth(
  [
    row,
    salary,
    { ...row, role: "Lieferant" },
    { ...salary, budgetMonth: "2025-12" },
  ],
  month,
);
assert.equal(actual.salary, 110000);
assert.equal(actual.amounts[1], 555);
assert.equal(actual.expenses.length, 1);
assert.match(
  context.allocationBalance({ ...actual, salary: 5 }),
  /Fehlbetrag 5,50/,
);
const extra = { ...row, amount: 2000, transfer: 1, counterAcct: "B" };
const earlier = { ...extra, day: "2025-12-12" };
assert.equal(
  context.allocationAccounts([extra, earlier], month)[0].repeated,
  true,
);
assert.equal(context.allocationAccounts([extra, extra], month).length, 0);
assert.equal(
  context.allocationAccounts(
    [extra, { ...earlier, kind: "Dauerauftrag" }],
    month,
  )[0].repeated,
  false,
);
const unclear = { ...row, category: "Sonstige Ausgaben", party: "Markt GmbH" };
const aliases = { "Markt GmbH": "Markt" };
const history = [
  row,
  row,
  unclear,
  { ...row, role: "Lieferant", category: "Auto" },
];
assert.equal(
  context.cleanupGroups(history, month, aliases)[0].suggestion,
  "Lebensmittel",
);
assert.equal(context.cleanupGroups(history, month, {})[0].suggestion, null);
assert.equal(
  context.cleanupGroups(
    [...history, { ...row, category: "Auto" }],
    month,
    aliases,
  )[0].suggestion,
  null,
);
assert.equal(context.cleanupGroups(history, "2025", aliases).length, 0);
context.rows = [...history, salary];
vm.runInContext(
  'state={bookings:rows,today:"2026-01-15"};data=rows;u={contactNames:{"Markt GmbH":"Markt"}};query={time:"2026-01"};times=["2026-01","2026"]',
  context,
);
assert.match(context.allocation(), /flow-chart/);
assert.match(context.cleanup(), /data-suggest="Lebensmittel"/);
vm.runInContext("state.bookings=data=[]", context);
assert.doesNotMatch(context.allocation(), /NaN|undefined|flow-chart/);
const overlaps = context.allocationOverlap(
  [
    row,
    row,
    row,
    ...Array(3).fill({ ...row, acct: "B", account: "Küche" }),
    { ...row, acct: "C", transfer: 1 },
  ],
  month,
);
const funding = context.fundingComparison(
  [
    { type: "regular", day: "2025-11-02", amount: 10000 },
    { type: "spend", day: "2025-11-04", amount: -15000 },
    { type: "extra", day: "2025-11-08", amount: 3000 },
    { type: "outgoing", day: "2025-11-11", amount: -2000 },
    { type: "income", day: "2025-11-11", amount: 1000 },
    { type: "regular", day: "2025-12-01", amount: 12000 },
    { type: "spend", day: "2025-12-12", amount: -18000 },
    { type: "regular", day: "2026-01-03", amount: 50000 },
    { type: "spend", day: "2026-01-03", amount: -555 },
  ],
  "2026-01",
);
assert.equal(funding.regular, 11000);
assert.equal(funding.typical, 17000);
assert.equal(funding.months, 2);
assert.equal(funding.short, 2);
assert.equal(overlaps.length, 1);
assert.equal(overlaps[0].rows.length, 2);

const payMonths = context.salaryHistory([salary,{...salary,amount:5000},row]);
assert.equal(payMonths[0].period,"2025-12");
assert.equal(payMonths[0].total,115000);
const day = "2026-01-03";
const businessRows = Array.from({length:12}, (_,i)=>({
  role:"Kunde",scope:"Gewerbe",amount:100000,day:new Date(Date.UTC(2025,i,3)).toISOString().slice(0,10)
}));
const assumptions = {day,free:400000,buffer:50000,extra:5000,rate:3000};
const draw = (rows,changes={})=>context.drawScenario(rows,day,{...assumptions,...changes});
assert.equal(draw(businessRows).amount,65000);
assert.equal(draw(businessRows.slice(1)).amount,undefined);
assert.equal(draw(businessRows,{day:"2026-01-02"}).amount,undefined);
assert.equal(draw(businessRows,{free:49999}).amount,0);
assert.equal(draw(businessRows,{free:170002}).amount,40000);
assert.equal(draw(businessRows.slice(0,9)).amount,0);
assert.equal(draw([...businessRows,{...businessRows[11],amount:-200000}]).amount,8333);
assert.equal(draw([...businessRows,{...businessRows[11],day,amount:900000}]).amount,65000);

// Per-account income and the two stages of the monthly remainder.
const entry = (date, amount, extra = {}) => ({ acct: "C", day: date, amount, ...extra });
const accountRows = context.flowEntries([
  entry("2025-10-10", 80000),
  entry("2025-11-10", 100000),
  entry("2025-12-10", 120000),
  entry("2025-12-10", 90000, { acct: "B" }),
  entry("2025-12-11", 30000, { transfer: true }),
  entry("2025-12-12", -60000, { transfer: true, kind: "Dauerauftrag" }),
  entry("2025-12-13", -20000, { kind: "Dauerauftrag" }),
  entry("2025-12-14", -10000, { transfer: true }),
  entry("2025-12-15", -5000, { inferredOrder: true }),
  entry("2025-12-15", -40000),
  entry("2026-01-01", 1000000),
  entry("2026-01-04", 500000),
], day);
const report = (length, inferred = true) =>
  context.accountMonths(accountRows, "C", day, length, inferred);
const december = report(2).at(-2);
assert.equal(december.income, 120000);
assert.equal(december.left, 35000);
assert.equal(december.spent, 40000);
assert.equal(december.net, 15000);
assert.equal(report(2, false).at(-2).left, 40000);
assert.equal(report(2, false).at(-2).net, 15000);
assert.equal(report(2).at(-1).income, 1000000);
const short = context.incomeEstimate(report(2));
assert.equal(short.mean, 110000);
assert.equal(short.slope, 20000);
assert.equal(short.forecast[0].income, 140000);
assert.equal(short.forecast[5].time, "2026-06");
assert.equal(report(60)[0].time, "2021-01");
assert.equal(context.incomeEstimate(report(60)).mean, 100000);
const gap = context.accountMonths([
  entry("2025-10-01", 30000), entry("2025-12-01", -1),
], "C", day, 3, true);
assert.equal(context.incomeEstimate(gap).slope, -15000);
assert.equal(context.incomeEstimate(gap).forecast[0].income, 0);
assert.equal(context.incomeEstimate(gap.slice(1)), null);
