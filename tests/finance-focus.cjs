const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const model = vm.createContext({
  app: { addEventListener() {} },
  sum: (values) => values.reduce((a, b) => a + b, 0),
  month: (day) => day.slice(0, 7),
  shift: (m, n) =>
    new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1))
      .toISOString()
      .slice(0, 7),
  isStanding: (b) => b.kind === "Dauerauftrag",
  matchMedia: () => ({ addEventListener() {} }),
  state: {},
});
for (const f of ["leisure", "liquidity", "calendar", "backtest", "invoices"])
  vm.runInContext(
    fs.readFileSync(
      path.join(__dirname, "../cashloop/static", f + ".js"),
      "utf8",
    ),
    model,
  );
const salary = (day) => ({
  day,
  amount: 900,
  acct: "primary",
  category: "Gehalt",
  salarySource: "Test",
});
const records = [salary("2026-03-30"), salary("2026-04-30")];
assert.equal(
  model.nextPayday(records, "2026-05-04", ["Test"]).day,
  "2026-05-31",
);
assert.equal(model.nextPayday(records, "2026-06-05", ["Test"]).fallback, true);
assert.equal(
  model.nextPayday([...records, salary("2026-05-28")], "2026-05-04", ["Test"])
    .estimate,
  false,
);
const standing = (day, extra = {}) => ({
  day,
  kind: "Dauerauftrag",
  amount: -400,
  acct: "primary",
  party: "Rent",
  ...extra,
});
const historic = [standing("2026-03-22"), standing("2026-04-22")];
const scheduled = model.liquiditySchedule(
  [],
  historic,
  "2026-05-05",
  "2026-05-30",
);
assert.equal(scheduled.length, 1);
assert.equal(scheduled[0].day, "2026-05-22");
assert.equal(scheduled[0].estimated, true);
assert.equal(
  model.liquiditySchedule(
    [standing("2026-05-23")],
    historic,
    "2026-05-05",
    "2026-05-30",
  ).length,
  1,
);
const acct = [
  { acct: "primary", day: "2026-05-02", balance: 300 },
  { acct: "sub", day: "2026-05-02", balance: 50 },
  { acct: "old", day: "2026-01-02", balance: 9000 },
];
const transfer = standing("2026-05-20", {
  amount: -50,
  transfer: true,
  counterAcct: "sub",
  estimated: true,
});
const scenario = model.liquiditySummary(
  acct,
  [transfer, ...scheduled],
  new Set(["primary", "sub", "old"]),
  "2026-05-05",
);
assert.equal(scenario.opening, 350);
assert.equal(scenario.low, -50);
assert.equal(scenario.outgoing, 400);
assert.equal(scenario.first[0], "primary");
assert.equal(scenario.first[1].first, "2026-05-22");
assert.equal(scenario.excluded, 1);
assert.equal(scenario.levels.get("sub").balance, 100);
const posted = { id: "posted", acct: "primary", day: "2026-05-01", amount: 900, budgetMonth: "2026-06" };
const pending = { id: "pending", acct: "primary", day: "2026-05-22", amount: -400 };
const pay = { id: "salary", acct: "primary", day: "2026-05-30", amount: 2000 };
const forecast = {
  today: "2026-05-05",
  horizon: { day: pay.day, booking: pay },
  model: scenario,
};
const sameDayDebit = standing(pay.day, { amount: -250 });
const ineligibleDebit = standing(pay.day, { acct: "old", amount: -999 });
const pathWithSalary = model.liquidityTimeline(forecast, [pay, sameDayDebit, ineligibleDebit]);
assert.equal(pathWithSalary.at(-1)[0], pay.day);
assert.equal(pathWithSalary.at(-1)[1], 1700);
assert.equal(scenario.low, -50);
assert.equal(model.liquidityTimeline({ ...forecast, horizon: { day: pay.day, estimate: true } }, []).at(-1)[1], -50);
const calendar = model.calendarSchedule([posted, pending, pay], "2026-05", {
  today: "2026-05-05",
  horizon: { booking: pay },
  paydayInScope: true,
  model: { ...scenario, relevant: [pending, transfer] },
}, (row) => row.acct === "primary");
assert.equal(calendar.get("2026-05-01").entries[0].status, "Gebucht");
assert.equal(calendar.get("2026-05-01").entries[0].row.budgetMonth, "2026-06");
assert.equal(calendar.get("2026-05-22").entries.length, 1);
assert.equal(calendar.get("2026-05-22").entries[0].status, "Vorgemerkt");
assert.equal(calendar.get("2026-05-22").risks[0][1], -150);
assert.equal(calendar.get("2026-05-20").entries[0].status, "Geschätzt");
assert.equal(calendar.get("2026-05-30").entries[0].payday, true);
assert.equal(model.calendarMonthDays("2028-02").last, 29);
const funding = model.backtestFunding(
  [
    { day: "2026-02-02", amount: -1000, type: "spend" },
    { day: "2026-02-04", amount: 600, type: "extra" },
    {
      day: "2026-02-05",
      amount: 1200,
      type: "regular",
      counterAcct: "primary",
    },
    { day: "2026-02-22", amount: -150, type: "outgoing" },
  ],
  "2026-02",
  0,
  1200,
  1,
  "primary",
);
assert.equal(funding.baseline.negative, 3);
assert.equal(funding.plan.negative, 0);
assert.equal(funding.plan.low, 0);
assert.equal(funding.extra.length, 1);
const credits = new Map([["partial", { amount: 2500 }]]);
const invoice = {
  gross: 10000,
  open: 0,
  due: "2026-01-01",
  links: ["partial", "partial"],
};
const check = model.invoiceProgress(invoice, credits, "2026-01-03");
assert.equal(check.rest, 7500);
assert.equal(check.overdue, false);
assert.equal(
  model.invoiceProgress({ ...invoice, open: 7500 }, credits, "2026-01-03")
    .overdue,
  true,
);
console.log(
  "Payday forecast, internal flows, data gaps, funding backtest and invoice balances passed.",
);

const employer=[salary("2026-10-29"),{...salary("2026-11-27"),id:"prior",amount:12345},
 {...salary("2026-12-02"),salarySource:null,party:"Other",acct:"second"}];
for(const preferred of [[],["Test"]]){
 const horizon=model.nextPayday(employer,"2026-12-27",preferred);
 assert.equal(horizon.day,"2026-12-31");
 assert.equal(horizon.projected.amount,12345);
 assert.equal(horizon.projected.sourceDay,"2026-11-27");
 assert.equal(horizon.projected.acct,"primary");
 assert.equal(horizon.projected.budgetMonth,preferred.length?"2027-01":"2026-12");
 assert.equal(model.nextPayday(employer,"2026-12-31",preferred).day,"2026-12-31");
 const pending={...salary("2026-12-29"),id:"pending",amount:11345};
 assert.equal(model.nextPayday([...employer,pending],"2026-12-27",preferred).booking,pending);
 assert.equal(model.nextPayday([...employer,pending],"2026-12-30",preferred).day,"2027-01-31");
 const projected=model.liquiditySummary([{acct:"primary",day:"2026-12-21",balance:100}],[horizon.projected,standing("2027-01-10")],new Set(["primary"]),"2026-12-27");
 assert.equal(projected.levels.get("primary").balance,12045);
 assert.equal(projected.first,undefined);
 const roll={today:"2026-12-27",horizon,model:projected,rolling:true,end:"2027-01-26"};
 assert.equal(model.liquidityTimeline(roll,[]).at(-1)[1],12045);
 const days=model.calendarSchedule(employer,"2026-12",roll,()=>true);
 assert.equal(days.get(horizon.day).entries.length,1);
 assert.equal(days.get(horizon.day).entries[0].row.amount,12345);
}
assert.equal(model.nextPayday([salary("2028-01-27")],"2028-02-23",["Test"]).day,"2028-02-29");
assert.equal(model.nextPayday([salary("2026-11-27")],"2026-12-27",[]).fallback,true);
