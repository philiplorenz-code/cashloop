const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const state = {
  today: "2026-04-04",
  bookings: [
    { day: "2026-04-03" },
    { day: "2026-04-09" },
    { day: "2026-03-26" },
  ],
  receipts: [
    { id: "new", reviewed: false },
    { id: "checked", reviewed: true },
  ],
};
const ledger = [
  { id: "paid", amount: 50 },
  { id: "expense", amount: -50 },
];
const invoice = { gross: 50, due: "2026-04-03", open: null, links: [] };
const context = {
  sum: (values) => values.reduce((a, b) => a + b, 0),
  state,
  data: ledger,
  u: { invoices: [invoice] },
  esc: String,
  label: String,
  netModel: (period, clock) => {
    assert.equal(period, "2026-04");
    assert.equal(clock, "calendar");
    return { unmatched: [{ id: "transfer" }] };
  },
};
const { inboxInvoiceTasks, inboxTasks } = vm.runInNewContext(
  ["invoices", "receipts"]
    .map((name) =>
      fs.readFileSync(
        path.join(__dirname, "../cashloop/static/" + name + ".js"),
        "utf8",
      ),
    )
    .join("\n") + "\n({ inboxInvoiceTasks, inboxTasks })",
  context,
);
const summary = inboxInvoiceTasks(
  [
    invoice,
    { ...invoice, gross: 100, links: ["paid", "paid"] },
    { ...invoice, open: 0 },
    { ...invoice, links: ["paid"] },
    { ...invoice, due: state.today },
    { ...invoice, due: "", links: ["expense", "missing"] },
  ],
  ledger,
  state.today,
);
assert.equal(summary.overdue, 2);
assert.equal(summary.review, 3);

assert.deepEqual(
  Array.from(inboxTasks(), ({ go, count }) => [go, count]),
  [
    ["invoices", 1],
    ["receipt:new", 1],
    ["inbox-transfer:2026-04", 1],
  ],
);
state.bookings = [];
state.receipts[0].reviewed = true;
context.u.invoices[0] = { ...invoice, links: ["paid"] };
assert.equal(inboxTasks().length, 0);
console.log(
  "Inbox priorities, paid exports, deduplicated payment links and future dates passed.",
);
