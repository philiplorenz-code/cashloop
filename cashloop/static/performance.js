// Security sleeve only. The bank ledger and broker cash account are intentionally
// outside the calculation. All quote prices are EUR, adjusted for splits only.
function portfolioPerformance(rows, quotes, today) {
  const ms = 86400000;
  const day = (date) => Date.parse(date) / ms;
  const iso = (index) => new Date(index * ms).toISOString().slice(0, 10);
  const end = day(today);
  const maxAge = 7; // carry weekend/holiday closes, never indefinitely
  const changes = new Set([
    "BUY",
    "SELL",
    "FREE_RECEIPT",
    "SPLIT",
    "REVERSE_SPLIT",
    "MERGER",
  ]);
  const journal = rows
    .filter((x) => x.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const book = new Map();
  const payouts = new Map();
  let dividends = 0;
  const net = (x) => (x.amount || 0) + (x.fee || 0) + (x.tax || 0);
  for (const x of journal) {
    if (x.kind === "DIVIDEND") {
      dividends += net(x);
      payouts.set(x.symbol, (payouts.get(x.symbol) || 0) + net(x));
    }
    if (!changes.has(x.kind) || !x.units) continue;
    if (!book.has(x.symbol)) {
      const feed = quotes?.[x.symbol];
      const series = Object.entries(
        feed?.currency && feed.currency !== "EUR" ? {} : feed?.prices || {},
      )
        .filter(
          ([date, v]) =>
            date <= today &&
            Number.isFinite(day(date)) &&
            Number.isFinite(v) &&
            v > 0,
        )
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, value]) => ({ date, value }));
      const splits = Object.entries(feed?.splits || {})
        .filter(([date, r]) => date <= today && Number.isFinite(r) && r > 0)
        .map(([date, ratio]) => ({ date, ratio }));
      book.set(x.symbol, {
        symbol: x.symbol,
        name: x.name,
        asset: x.asset,
        units: 0,
        series,
        opened: null,
        splits,
        index: -1,
        unknownBefore: "",
      });
    }
    const asset = book.get(x.symbol);
    // When a split was booked on a different day from the exchange date,
    // undo the vendor's normalization at the broker's booking date.
    if (x.kind === "SPLIT" || x.kind === "REVERSE_SPLIT") {
      const split = asset.splits.find(
        (s) => !s.matched && Math.abs(day(s.date) - day(x.date)) <= 7,
      );
      if (split) {
        split.date = x.date;
        split.matched = true;
      } else if (x.kind === "SPLIT") asset.unknownBefore = x.date;
    }
  }

  // An ISIN change can retire the old price feed. Only bridge an
  // unambiguous delivery pair corroborated by the successor's split event.
  const bridges = [];
  const conversions = journal.filter(
    (x) => x.kind === "REVERSE_SPLIT" && x.units,
  );
  for (const old of conversions.filter((x) => x.units < 0)) {
    const pair = conversions.filter((x) => x.date === old.date);
    const next = pair.find((x) => x.units > 0);
    if (
      pair.length !== 2 ||
      !next ||
      next.symbol === old.symbol ||
      old.asset !== next.asset
    )
      continue;
    const before = book.get(old.symbol),
      after = book.get(next.symbol);
    if (before.series.length || before.splits.length) continue;
    const split = after.splits.find((s) => s.matched && s.date === old.date);
    if (!split || Math.abs(old.units * split.ratio + next.units) > 0.000001)
      continue;
    before.series = after.series
      .filter((p) => p.date < old.date)
      .map((p) => ({ date: p.date, value: p.value * split.ratio }));
    if (before.series.length) bridges.push(old.date);
  }
  const values = [],
    coveredValues = [];
  let returns = [],
    change = null,
    returnPct = null,
    from = null,
    previous = null,
    gap = false;
  const first = journal.find((x) => changes.has(x.kind) && x.units);
  // Bound runtime even for malformed dates. Replay earlier trades to establish
  // opening holdings, without attributing their cash flows to the chart period.
  const start = first ? Math.max(day(first.date), end - 5 * 366) : end + 1;
  let cursor = 0,
    covered = 0,
    value = 0,
    asOf = null;
  for (let i = start; i <= end; i++) {
    const date = iso(i);
    covered = 0;
    value = 0;
    asOf = null;
    let complete = true,
      inflow = 0,
      outflow = 0,
      income = 0,
      holding = false,
      validFlows = true;
    const contributed = new Map();
    while (cursor < journal.length && journal[cursor].date <= date) {
      const x = journal[cursor++];
      if (changes.has(x.kind) && x.units) {
        const h = book.get(x.symbol);
        if (!h.units) h.opened = x.date;
        h.units = Number((h.units + x.units).toFixed(10));
      }
      if (x.date !== date) continue;
      if (x.kind === "BUY" && x.amount < 0) inflow -= net(x);
      else if (x.kind === "FREE_RECEIPT" || x.kind === "BUY") {
        // Unpriced IPO allocations and transfers have no reliable purchase
        // basis. Treat delivery at the close as a contribution, not a gain.
        contributed.set(x.symbol, (contributed.get(x.symbol) || 0) + x.units);
      } else if (x.kind === "SELL") {
        if (x.amount > 0) outflow += net(x);
        else validFlows = false;
      } else if (
        ["DIVIDEND", "EARNINGS", "MERGER", "REVERSE_SPLIT", "SPLIT"].includes(
          x.kind,
        )
      )
        income += net(x);
    }
    for (const h of book.values()) {
      while (h.series[h.index + 1]?.date <= date) h.index++;
      const last = h.series[h.index];
      // A split in the quote feed after the last broker export would make
      // the recorded units stale. Do not silently revalue the old quantity.
      const unmatched = h.splits.some(
        (s) => !s.matched && s.date > h.opened && s.date <= date,
      );
      const fresh =
        last &&
        !unmatched &&
        i - day(last.date) <= maxAge &&
        last.date >= h.unknownBefore;
      const factor = h.splits.reduce(
        (n, s) => (s.date > date ? n * s.ratio : n),
        1,
      );
      h.price = fresh ? last.value * factor : null;
      h.asOf = last?.date || null;
      if (contributed.has(h.symbol)) {
        if (h.price === null) validFlows = false;
        else inflow += contributed.get(h.symbol) * h.price;
      }
      if (!h.units) continue;
      holding = true;
      if (h.price === null || h.units < 0) {
        complete = false;
        continue;
      }
      covered++;
      value += h.units * h.price;
      if (!asOf || asOf > last.date) asOf = last.date;
    }
    values.push({ date, value: complete ? value : null });
    coveredValues.push({ date, value: covered || !holding ? value : null });
    // Time-weighted daily factors. Contributions arrive before the daily
    // return, sales and distributions leave afterwards. Never chain across
    // unvalued positions, missing prices or unknown proceeds.
    if (!complete || !validFlows || !holding) {
      if (!complete || !validFlows) gap = true;
      previous = null;
      returns = [];
      from = change = returnPct = null;
    } else if (previous === null) {
      from = date;
      returns = [{ date, value: 0 }];
      change = returnPct = null;
      previous = value;
    } else {
      const factor = (value + outflow + income) / (previous + inflow);
      if (!Number.isFinite(factor) || factor < 0) {
        gap = true;
        from = date;
        change = returnPct = null;
        returns = [{ date, value: 0 }];
      } else {
        change = (change ?? 0) + value - previous + outflow + income - inflow;
        returnPct = ((1 + (returnPct ?? 0) / 100) * factor - 1) * 100;
        returns.push({ date, value: returnPct });
      }
      previous = value;
    }
  }

  const assets = [...book.values()]
    .filter((h) => h.units)
    .map((h) => {
      const { symbol, name, asset, units, asOf, price } = h;
      const series = h.series.filter((p) => p.date >= h.unknownBefore);
      const last = series.at(-1),
        prior = series.at(-2);
      const compare = (base, days) =>
        price != null && base && day(asOf) - day(base.date) <= days + maxAge
          ? (last.value / base.value - 1) * 100
          : null;
      const yearAgo = series.findLast((p) => day(p.date) <= day(asOf) - 365);
      const subtotal = price !== null && units > 0 ? units * price : null;
      return {
        symbol,
        name,
        asset,
        units,
        price,
        asOf,
        value: subtotal,
        weight: subtotal != null && value > 0 ? (100 * subtotal) / value : null,
        dividends: payouts.get(symbol) || 0,
        dayPct: compare(prior, 0),
        yearPct: compare(yearAgo, 365),
        series,
      };
    })
    .sort((a, b) => (b.value || 0) - (a.value || 0));
  return {
    values,
    coveredValues,
    bridges,
    returns,
    assets,
    count: assets.length,
    covered,
    value,
    asOf,
    change,
    returnPct,
    from,
    gap,
    dividends,
  };
}
