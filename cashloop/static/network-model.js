// Transfers are posted twice by banks. Resolve the whole timeline before
// slicing it, so a transfer around midnight belongs to the debit date only.
function networkTransfers(entries, accounts) {
  const groups = new Map(),
    credits = new Map(),
    pairs = new Map(),
    ambiguous = new Set(),
    possibleDuplicate = new Set();
  const calendar = (x) => Date.parse(x.day) / 86400000;
  const bucket = (day, amount) => day + ":" + amount;
  for (const x of entries) {
    if (!x.transfer) continue;
    const target = accounts.has(x.counterAcct) ? x.counterAcct : "";
    const key = JSON.stringify([
      x.day,
      x.amount,
      x.acct,
      target,
      !!x.counterAcct,
    ]);
    if (!groups.has(key))
      groups.set(key, {
        day: calendar(x),
        amount: x.amount,
        acct: x.acct,
        target,
        rows: [],
        used: 0,
      });
    groups.get(key).rows.push(x);
  }
  const debit = [];
  for (const g of groups.values()) {
    if (g.amount < 0) debit.push(g);
    else {
      const key = bucket(g.day, g.amount);
      if (!credits.has(key)) credits.set(key, []);
      credits.get(key).push(g);
    }
  }
  const candidates = [];
  for (const d of debit) {
    for (let delta = -7; delta <= 7; delta++) {
      for (const c of credits.get(bucket(d.day + delta, -d.amount)) || []) {
        if (
          d.acct === c.acct ||
          (d.target && d.target !== c.acct) ||
          (c.target && c.target !== d.acct)
        )
          continue;
        const refs = Number(!!d.target) + Number(!!c.target);
        // Only reciprocal references justify a delay beyond three days.
        // Retain a lower confidence for these late matches in the timeline.
        const distance = Math.abs(delta);
        if (distance > 3 && refs !== 2) continue;
        // No identifiable account on either side: only allow mutually unique
        // same-day matches when neither side names a foreign counterparty.
        if (!refs && (delta || d.rows[0].counterAcct || c.rows[0].counterAcct))
          continue;
        candidates.push({
          d,
          c,
          refs,
          rank: (refs === 2 ? 12 : refs * 4) - distance,
          confidence: refs === 2 && distance <= 3 ? "paired" : "inferred",
        });
      }
    }
  }
  const available = (g) => g.used < g.rows.length;
  // Prefer reciprocal references, then the closest booking day. Ambiguous
  // routes are never resolved by array order or a coincidentally similar name.
  for (let rank = 12; rank >= 0; rank--) {
    const options = candidates.filter(
      (x) => x.rank === rank && available(x.d) && available(x.c),
    );
    const neighbors = new Map();
    for (const { d, c } of options) {
      for (const [a, b] of [
        [d, c],
        [c, d],
      ]) {
        if (!neighbors.has(a)) neighbors.set(a, new Set());
        neighbors.get(a).add(b);
      }
    }
    for (const { d, c, refs, confidence } of options) {
      if (
        neighbors.get(d).size !== 1 ||
        neighbors.get(c).size !== 1 ||
        (!refs && (d.rows.length > 1 || c.rows.length > 1))
      ) {
        // An ambiguous credit with reciprocal references may already be
        // represented by one of several dated debits. Show only the debits
        // in the graph and flag the credit for review.
        if (refs === 2) possibleDuplicate.add(c);
        ambiguous.add(d);
        ambiguous.add(c);
        continue;
      }
      if (ambiguous.has(d) || ambiguous.has(c)) continue;
      // Identical transfers can be grouped for the graph, but an order
      // flag must not be copied to an arbitrary credit in that group.
      const unique = d.rows.length === 1 && c.rows.length === 1;
      while (available(d) && available(c)) {
        const out = d.rows[d.used++],
          credit = c.rows[c.used++];
        pairs.set(out, { counterpart: credit, confidence, unique });
        pairs.set(credit, { counterpart: out, confidence, unique });
      }
    }
  }
  for (const g of ambiguous)
    for (const x of g.rows)
      if (!pairs.has(x))
        pairs.set(x, {
          confidence: "ambiguous",
          possibleDuplicate: possibleDuplicate.has(g),
        });
  return pairs;
}

// A bank posts a single credit for a transfer split into categories on the
// debit side (or vice versa). Pair the original amount only if every part
// describes that same transfer. Mixed splits still go through flowEntries.
function networkSplitRows(bookings) {
  const children = new Map();
  for (const x of bookings) {
    if (!x.parent) continue;
    if (!children.has(x.parent)) children.set(x.parent, []);
    children.get(x.parent).push(x);
  }
  if (!children.size) return bookings;
  const merged = new Map();
  for (const x of bookings) {
    if (!x.original) continue;
    const parts = children.get(x.id);
    if (!parts || parts.length < 2) continue;
    const target = x.counterAcct || parts[0].counterAcct;
    if (
      !target ||
      target === x.acct ||
      !parts.every(
        (p) =>
          (p.transfer || x.transfer) &&
          (p.counterAcct || x.counterAcct) === target &&
          p.acct === x.acct &&
          p.day === x.day &&
          Math.sign(p.amount) === Math.sign(x.amount),
      ) ||
      parts.reduce((total, p) => total + p.amount, 0) !== x.amount
    )
      continue;
    merged.set(x.id, {
      ...x,
      original: false,
      transfer: true,
      counterAcct: target,
      splitParts: parts,
    });
  }
  if (!merged.size) return bookings;
  return bookings
    .filter((x) => !merged.has(x.parent))
    .map((x) => merged.get(x.id) || x);
}

// A refreshed/imported ledger gets a new array. Resolve split entries,
// recurring orders and transfer pairs once for all periods of that snapshot.
// Weak keys let old profiles and imports be collected without an explicit reset.
const networkSnapshots = new WeakMap();
function networkSnapshot(bookings, today) {
  const cached = networkSnapshots.get(bookings);
  if (cached?.today === today && cached?.length === bookings.length)
    return cached;
  const accounts = new Map();
  for (const x of bookings) {
    if (x.day > today || !x.acct || accounts.get(x.acct)?.day > x.day) continue;
    accounts.set(x.acct, x);
  }
  const entries = flowEntries(networkSplitRows(bookings), today).filter(
    (x) => x.acct,
  );
  const pairs = networkTransfers(entries, accounts);
  const snapshot = { today, length: bookings.length, accounts, entries, pairs };
  networkSnapshots.set(bookings, snapshot);
  return snapshot;
}

function accountNetwork(bookings, today, period, fromDay, toDay) {
  const snapshot = networkSnapshot(bookings, today);
  const { entries, pairs } = snapshot;
  const accounts = new Map(snapshot.accounts),
    nodes = new Map();
  for (const [acct, x] of accounts)
    nodes.set(acct, {
      acct,
      account: x.account,
      bank: x.bank,
      salary: 0,
      income: 0,
      expense: 0,
      incoming: 0,
      outgoing: 0,
      unmatchedIn: 0,
      unmatchedOut: 0,
    });
  const edges = [],
    salaries = [],
    unmatched = [],
    incomes = [],
    expenses = [];
  for (const x of entries) {
    const pair = pairs.get(x),
      counterpart = pair?.counterpart;
    const positive = x.amount > 0;
    if (positive && counterpart) continue;
    const salary =
      positive &&
      !x.transfer &&
      (!!x.salarySource ||
        /^(lohn\s*\/\s*gehalt|gehalt|lohn)$/i.test((x.category || "").trim()));
    const inRange =
      fromDay && toDay
        ? x.day >= fromDay && x.day <= toDay
        : ((salary && x.budgetMonth) || x.day).startsWith(period);
    if (!inRange) continue;
    const node = nodes.get(x.acct),
      amount = Math.abs(x.amount);
    const target =
      x.transfer &&
      !pair?.possibleDuplicate &&
      x.counterAcct !== x.acct &&
      accounts.has(x.counterAcct)
        ? x.counterAcct
        : "";
    const remote = counterpart?.acct || target;
    const from = positive ? remote : x.acct,
      to = positive ? x.acct : remote;
    const confidence = !x.transfer
      ? "external"
      : counterpart
        ? pair.confidence
        : target
          ? "reference"
          : pair?.confidence || "unknown";
    const event = {
      id: x.id,
      day: x.day,
      from,
      to,
      amount,
      kind: x.kind || "Sonstige",
      standing: !!(isStanding(x) || (pair?.unique && isStanding(counterpart))),
      inferred: !!x.inferredOrder,
      confidence,
      booking: x,
      counterpart,
      party: x.party,
    };
    if (!x.transfer) {
      if (salary) {
        node.salary += amount;
        salaries.push(event);
      } else if (positive) {
        node.income += amount;
        incomes.push(event);
      } else {
        node.expense += amount;
        expenses.push(event);
      }
    } else if (!remote) {
      node[positive ? "unmatchedIn" : "unmatchedOut"] += amount;
      unmatched.push(event);
    } else {
      nodes.get(from).outgoing += amount;
      nodes.get(to).incoming += amount;
      edges.push(event);
    }
  }
  const compare = (a, b) =>
    a.day.localeCompare(b.day) || String(a.id).localeCompare(String(b.id));
  for (const list of [edges, salaries, unmatched, incomes, expenses])
    list.sort(compare);
  return { accounts, nodes, edges, salaries, unmatched, incomes, expenses };
}
