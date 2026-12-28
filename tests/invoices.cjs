const vm = require("node:vm"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
const ctx = {};
vm.runInNewContext(
  fs.readFileSync(__dirname + "/../cashloop/static/invoices.js", "utf8"),
  ctx,
);
const map = {
  number: 0,
  party: 1,
  day: 2,
  gross: 3,
  due: 4,
  open: 5,
  currency: 6,
};
const csv =
  '\uFEFFNr;Kunde;Datum;Brutto;Fällig;Offen;Währung\r\n123;"Firma ""A""; B";2.1.2026;1.234,56;2026-02-01;0;EUR';
const rows = ctx.billCSV(csv);
const [bill] = ctx.billParse(rows, map);
assert.equal(bill.party, 'Firma "A"; B');
assert.equal(bill.day, "2026-01-02");
assert.equal(bill.open, 0);
assert.equal(bill.gross, 123456);
assert.equal(ctx.billCents("12.34"), 1234);
assert.throws(() => ctx.billParse([...rows, rows[1]], map));
for (const [field, value] of [
  [2, "31.02.2026"],
  [3, "-10"],
  [5, "9999"],
  [6, "USD"],
]) {
  const other = rows[1].slice();
  other[field] = value;
  assert.throws(() => ctx.billParse([rows[0], other], map));
}
assert.throws(() => ctx.billCSV(csv + '"'));
console.log("Invoice parsing passed");
assert(ctx.invoiceReference({purpose:"Rg. RE-020 / Dez"},"re-020"));
assert(!ctx.invoiceReference({purpose:"Rg. RE-0201"},"RE-020"));
assert(!ctx.invoiceReference({purpose:"Rg. 9012"},"012"));
vm.runInNewContext(fs.readFileSync(__dirname + "/../cashloop/static/lexware.js", "utf8"),ctx);
const totals=ctx.lexTotals([{kind:"revenue",amount:15000},{kind:"other",amount:100},{kind:"asset",amount:1000},{kind:"cost",amount:3000},{kind:"cost",amount:-100},{kind:"review",amount:1500}]);
assert.equal(totals.result,12200);
assert.equal(totals.revenue,15000);
assert.equal(totals.cost,2900);
