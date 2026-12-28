// Compare equal numbers of posted days. Never extrapolate the rest of a cycle.
function netComparison(current, previous, focus) {
  const offset = (start, end) =>
    (Date.parse(end) - Date.parse(start)) / 86400000;
  const span = Math.min(
    offset(current.start, current.end),
    offset(previous.start, previous.end),
  );
  if (
    !Number.isInteger(span) ||
    span < 0 ||
    current.start <= previous.end ||
    current.cycle !== previous.cycle ||
    !previous.hasActivity ||
    !current.hasActivity
  )
    return null;
  const until = (model) =>
    new Date(Date.parse(model.start) + span * 86400000)
      .toISOString()
      .slice(0, 10);
  const routes = new Map();
  function collect(model, field) {
    const end = until(model);
    for (const e of model.edges) {
      if (e.day > end || (focus && e.from !== focus && e.to !== focus))
        continue;
      const key = JSON.stringify([e.from, e.to]);
      if (!routes.has(key))
        routes.set(key, { from: e.from, to: e.to, now: [], then: [] });
      routes.get(key)[field].push(e);
    }
  }
  collect(current, "now");
  collect(previous, "then");
  const rows = [...routes.values()]
    .map((r) => {
      const amount = flowAmount(r.now),
        before = flowAmount(r.then);
      return { ...r, amount, before, diff: amount - before };
    })
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || b.amount - a.amount);
  return {
    rows,
    days: span + 1,
    end: until(current),
    priorEnd: until(previous),
  };
}

function netComparePanel(m, focus) {
  if (query.time.length !== 7) return "";
  const previous = netScopeModel(
    netModel(shift(query.time, -1), net.clock),
    net.bank,
    net.tag,
  );
  const comparison = netComparison(m, previous, focus);
  if (!comparison?.rows.length) return "";
  const { rows, days, end, priorEnd } = comparison;
  const scale = rows.reduce((n, r) => Math.max(n, r.amount, r.before), 1);
  const dateRange = (a, b) => contactDay(a) + " – " + contactDay(b);
  const renderRow = (r) => {
    const name = focus
      ? r.to === focus
        ? "Von " + netName(m, r.from)
        : "An " + netName(m, r.to)
      : netName(m, r.from) + " → " + netName(m, r.to);
    const diff =
      r.diff === 0
        ? "Unverändert"
        : (r.diff > 0 ? "+" : "−") + flowMoney(Math.abs(r.diff));
    const details = (title, events) =>
      events.length
        ? `<h4>${title} · ${events.length}</h4>${events
            .map((e) =>
              B(
                "booking:" + esc(e.booking.id),
                `<span>${contactDay(e.day)}<small>${esc(netEvidence(e))}</small></span><strong>${flowMoney(e.amount)}</strong>`,
                "ledger-line",
              ),
            )
            .join("")}`
        : "";
    return `<details class="net-change"><summary><span>${esc(name)}</span><b>${diff}</b>
      <span class="net-bars" aria-hidden="true"><i style="width:${(r.amount * 100) / scale}%"></i><i style="width:${(r.before * 100) / scale}%"></i></span>
      <small>${flowMoney(r.amount)} · zuvor ${flowMoney(r.before)}</small></summary>
      ${details("Aktuell", r.now)}${details("Zuvor", r.then)}</details>`;
  };
  return block(
    `<h2>Was hat sich verändert?</h2>
    <div class="net-legend"><span>${dateRange(m.start, end)}</span><span>${dateRange(previous.start, priorEnd)}</span></div>
    ${noted("Interne Überweisungen in jeweils " + days + (days === 1 ? " Tag" : " Tage") + ", nach größter Änderung sortiert. Fehlende Buchungen können den Vergleich verzerren.")}
    ${rows.slice(0, 5).map(renderRow).join("")}
    ${rows.length > 5 ? `<details class="net-rest"><summary>Weitere Verbindungen (${rows.length - 5})</summary>${rows.slice(5).map(renderRow).join("")}</details>` : ""}`,
    "net-compare",
  );
}

function netEvidence(e) {
  return (
    {
      paired: "Beide Buchungen",
      reference:
        e.booking.amount > 0 ? "Nur Eingang belegt" : "Nur Ausgang belegt",
      inferred: "Vermutete Zuordnung",
      ambiguous: "Mehrere mögliche Gegenbuchungen",
      unknown: "Gegenbuchung fehlt",
    }[e.confidence] || ""
  );
}

function netRoundTrip(m, from, to, events) {
  if (!from || !to) return "";
  const back = m.edges.filter((e) => e.from === to && e.to === from);
  if (!back.length) return "";
  const diff = flowAmount(events) - flowAmount(back);
  return `<div class="net-round"><h2>Hin und zurück</h2>${pair("An " + esc(netName(m, to)), flowMoney(flowAmount(events)))}
    ${pair("In Gegenrichtung", flowMoney(flowAmount(back)))}
    ${pair(diff === 0 ? "Ausgeglichen" : "Netto an " + esc(netName(m, diff < 0 ? from : to)), flowMoney(Math.abs(diff)))}
    <details><summary>Rückweg ansehen · ${back.length}</summary>${netTimeline(m, back, false, true)}</details></div>`;
}

// Several transfers on the first day often belong to one allocation.
// Count only subsequent days, keeping the initial amount visible for context.
function netFollowups(edges) {
  return flowGroups(edges, (e) => e.to)
    .map((group) => {
      const first = group.rows.reduce(
        (day, e) => (e.day < day ? e.day : day),
        group.rows[0].day,
      );
      const later = group.rows.filter((e) => e.day > first);
      return {
        account: group.name,
        first,
        initial: group.amount - flowAmount(later),
        later,
        amount: flowAmount(later),
        days: new Set(later.map((e) => e.day)).size,
      };
    })
    .filter((g) => g.days)
    .sort((a, b) => b.amount - a.amount);
}

function netFollowupCard(m, edges, focus) {
  const groups = netFollowups(edges);
  if (!groups.length) return "";
  const context = focus
    ? "Nur Verbindungen mit " + esc(netName(m, focus)) + ". "
    : "";
  return block(
    `<h2>An mehreren Tagen überwiesen</h2>
  ${noted(context + "Je Zielkonto siehst du die Summe vom ersten Tag und alle späteren Überweisungen im Zeitraum. Auch geplante Raten können dabei sein.")}
  ${groups
    .map(
      (
        g,
      ) => `<details class="net-follow"><summary><span>${esc(netName(m, g.account))}
  <small>${contactDay(g.first)} · ${flowMoney(g.initial)} am ersten Tag</small></span>
  <span>+${flowMoney(g.amount)}<small>${g.days === 1 ? "an einem weiteren Tag" : "an " + g.days + " weiteren Tagen"}</small></span></summary>
  ${netTimeline(m, g.later, false, true)}</details>`,
    )
    .join("")}`,
    "gap",
  );
}

// Keep unmatched booking sides separate from transfers already in graph totals.
function netVerification(m, groups) {
  const active = groups.filter((g) => g.rows.length);
  if (!active.length)
    return block(noted("Keine offenen Zuordnungen in dieser Auswahl."));
  return block(
    `<h2>Zuordnungen prüfen</h2>${active
      .map(
        (
          { title, note, rows },
          i,
        ) => `<details class="net-check" ${i === 0 ? "open" : ""}>
 <summary>${title} · ${rows.length}</summary>${noted(note)}${netTimeline(m, rows, false, true)}</details>`,
      )
      .join("")}`,
  );
}
