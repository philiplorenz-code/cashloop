const fs = require("node:fs"),
  vm = require("node:vm"),
  assert = require("node:assert/strict");
const ctx = vm.createContext({});
for (const file of ["model", "invoices", "trade"])
  vm.runInContext(
    fs.readFileSync(__dirname + "/../cashloop/static/" + file + ".js", "utf8"),
    ctx,
  );
const header =
  "transaction_id,date,type,symbol,name,asset_class,shares,price,amount,fee,tax,currency,counterparty_iban";
const sample =
  header +
  `
1,2025-01-02,BUY,A,"Company, Ltd",STOCK,1.2,100,-120,-1,,EUR,PRIVATE
2,2025-02-02,DIVIDEND,A,Company,STOCK,1.2,,4,,-1,EUR,
3,2025-03-02,SPLIT,A,Company,STOCK,1.2,,,,,,
4,2025-04-02,FREE_RECEIPT,B,Fund,FUND,6,,,,,,
5,2025-05-02,MERGER,B,Fund,FUND,-6,,,,,,
6,2025-05-02,MERGER,C,Fund,FUND,3,,,,,,
7,2025-06-02,SELL,C,Fund,FUND,-1,11,11,-1,-1,EUR,
8,2025-07-02,IPO_SUBSCRIPTION,D,New,STOCK,,,-30,-1,,EUR,
9,2025-07-03,BUY,D,New,STOCK,0.3,90,,,,EUR,
10,2025-07-03,IPO_SUBSCRIPTION,D,New,STOCK,,,3,,,EUR,
11,2025-08-03,CUSTOMER_INBOUND,,PERSON,,,,20,,,EUR,PRIVATE`;
const { rows } = ctx.tradeParse(sample);
assert.doesNotMatch(JSON.stringify(rows), /PRIVATE|PERSON/);
const s = ctx.tradeSummary(rows, [{ symbol: "A", price: 60 }]);
assert.equal(s.positions.length, 3);
assert.equal(s.positions[0].units, 2.4);
assert.equal(s.positions[0].cost, 121);
assert.equal(s.positions[1].units, 2);
assert.equal(s.positions[1].cost, null);
assert.equal(s.positions[2].cost, null);
assert.equal(s.value, 144);
assert.equal(ctx.tradeParse(sample, rows).duplicates, 11);
assert.throws(() => ctx.tradeParse(sample.replace("120", "119"), rows));
assert.throws(() => ctx.tradeParse(sample.replace("EUR", "USD")));
assert.throws(() => ctx.tradeParse(sample.replace("SELL", "CANCELLED")));
assert.throws(() => ctx.tradeParse(sample.replace("2025-01-02", "2025-02-30")));
console.log("Trade Republic parser and inventory passed");
