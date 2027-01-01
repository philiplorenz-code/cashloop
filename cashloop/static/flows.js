// Values in this module are integer cents, including the saved monthly budget.
const flowKpi = (title, value, note) => `<div>${kpi(title, value, note)}</div>`;
const flowMoney = (cents) => eur(cents / 100);
const flowAmount = (rows) => sum(rows.map((x) => Math.abs(x.amount)));
const isStanding = (x) =>
  x.inferredOrder || x.kind?.toLowerCase() === "dauerauftrag";

// Several banks export recurring transfers as "Sonstige". Match the whole
// history before selecting a month. Ambiguous months break the series.
function recurringTransfers(entries) {
  const series = new Map();
  for (const x of entries) {
    if (x.amount >= 0 || !x.acct) continue;
    const transfer = /^(dauerauftrag|ueberweisung|überweisung)$/i.test(x.kind);
    if (!transfer && !(x.kind === "Sonstige" && (x.transfer || x.counterAcct)))
      continue;
    const payee = x.counterAcct || x.party;
    if (!payee || payee === "Ohne Name") continue;
    const key = JSON.stringify([x.acct, payee, !!x.transfer, x.amount]);
    if (!series.has(key)) series.set(key, new Map());
    const months = series.get(key);
    const ordinal = Number(x.day.slice(0, 4)) * 12 + Number(x.day.slice(5, 7));
    months.set(ordinal, months.has(ordinal) ? null : x);
  }
  const matches = new Set();
  for (const months of series.values()) {
    for (const [index, first] of months) {
      const second = months.get(index + 1),
        third = months.get(index + 2);
      if (!first || !second || !third) continue;
      const days = [first, second, third].map((x) => Number(x.day.slice(8)));
      if (Math.max(...days) - Math.min(...days) <= 3) {
        matches.add(first);
        matches.add(second);
        matches.add(third);
      }
    }
  }
  return entries.map((x) =>
    matches.has(x) && !isStanding(x) ? { ...x, inferredOrder: true } : x,
  );
}

function flowAccounts() {
  const accounts = new Map();
  for (const x of state.bookings) {
    if (x.day <= state.today) accounts.set(x.acct, x);
  }
  return accounts;
}

// Count the split parts rather than their parent, inheriting a transfer flag
// from the original in exactly the same way as the main spending analysis.
function flowEntries(bookings, today) {
  const parents = new Map(
    bookings.filter((x) => x.original).map((x) => [x.id, x]),
  );
  const entries = bookings
    .filter((x) => !x.original && x.day <= today && x.amount)
    .map((x) => {
      const parent = parents.get(x.parent);
      if (!parent) return x;
      return {
        ...x,
        transfer: x.transfer || parent.transfer,
        kind: x.kind || parent.kind,
        counterAcct: x.counterAcct || parent.counterAcct,
      };
    });
  return recurringTransfers(entries);
}

function flowGroups(rows, key) {
  const groups = new Map();
  for (const x of rows) {
    const name = key(x);
    if (!groups.has(name)) groups.set(name, { name, rows: [], amount: 0 });
    const group = groups.get(name);
    group.rows.push(x);
    group.amount += Math.abs(x.amount);
  }
  return [...groups.values()].sort((a, b) => b.amount - a.amount);
}

function flowAccountOptions(accounts, chosen, all) {
  const list = [...accounts.values()].sort((a, b) =>
    accountLabel(a).localeCompare(accountLabel(b), "de"),
  );
  return (
    (all ? '<option value="">Alle Konten</option>' : "") +
    list
      .map(
        (x) =>
          `<option value="${esc(x.acct)}" ${chosen === x.acct ? "selected" : ""}>${esc(accountLabel(x))}</option>`,
      )
      .join("")
  );
}

function flowList(rows, subtitle, title) {
  return rows
    .slice()
    .reverse()
    .map((x) =>
      B(
        "booking:" + esc(x.id),
        `<span>${esc(title ? title(x) : x.party)}<small>${esc(contactDay(x.day) + " · " + subtitle(x))}</small></span><strong>${flowMoney(x.amount)}</strong>`,
        "flow-booking",
      ),
    )
    .join("");
}

function flowDisclosure(name, rows, content, id = "") {
  if (!rows.length) return "";
  return `<details class="flow-details" ${id ? 'id="' + id + '"' : ""}>
    <summary><span>${esc(name)} <small>· ${rows.length}</small></span><strong>${flowMoney(flowAmount(rows))}</strong></summary>
    ${content}
  </details>`;
}

let includeInferred = true,
  flowSource = "",
  flowDestination = "all";
function setFlowFilter(element) {
  if (element.dataset.flowFilter === "account") reportAccount = element.value;
  if (element.dataset.flowFilter === "months") {
    if (!element.reportValidity()) return;
    reportMonths = element.valueAsNumber;
  }
  if (element.dataset.flowFilter === "inferred")
    includeInferred = element.checked;
  if (element.dataset.flowFilter === "source") flowSource = element.value;
  if (element.dataset.flowFilter === "destination")
    flowDestination = element.value;
  const report = element.closest(".account-report");
  if (report) {
    report.outerHTML = accountReport(flowAccounts(), flowEntries(state.bookings, state.today), page === "salary");
  } else render();
  app
    .querySelector(`[data-flow-filter="${element.dataset.flowFilter}"]`)
    ?.focus({ preventScroll: true });
}

function openFlowGroup(index) {
  const group = document.getElementById("flow-group-" + index);
  if (!group) return;
  group.open = true;
  if (
    index === 5 &&
    document.querySelectorAll("[id^=flow-group-]").length > 6
  ) {
    for (const other of document.querySelectorAll("[id^=flow-group-]")) {
      if (Number(other.id.slice("flow-group-".length)) > index)
        other.open = true;
    }
  }
  group.querySelector("summary").focus({ preventScroll: true });
  group.scrollIntoView({ block: "start" });
}

function flowTarget(x, accounts) {
  if (!x.transfer) return x.party;
  const target = accounts.get(x.counterAcct);
  return target ? accountLabel(target) : "Umbuchung · " + x.party;
}

// Keep one vertical scale for both sides. Gaps reserve label space, never
// change the width of a ribbon. Small destinations are bundled only visually.
function standingDiagram(rows, accounts, groups) {
  const origins = flowGroups(rows, (x) => x.acct);
  const limitGroups = (items) =>
    items.length <= 6
      ? items
      : [
          ...items.slice(0, 5),
          {
            name: "Weitere",
            amount: sum(items.slice(5).map((g) => g.amount)),
            rows: items.slice(5).flatMap((g) => g.rows),
            remainder: true,
          },
        ];
  const left = limitGroups(origins),
    right = limitGroups(groups);
  const scale = 185 / flowAmount(rows);
  const height = 185 + 60 * Math.max(left.length, right.length);
  for (const side of [left, right]) {
    const padding = (height - 185) / side.length;
    let offset = padding / 2;
    for (const group of side) {
      group.start = group.offset = offset;
      group.width = group.amount * scale;
      offset += group.width + padding;
    }
  }
  const colors = [
    "#176788",
    "#159583",
    "#db734b",
    "#4382d7",
    "#ad57a1",
    "#817d9c",
  ];
  const destinations = new Map();
  right.forEach((g, i) => g.rows.forEach((x) => destinations.set(x, i)));
  let paths = "";
  for (const source of left) {
    const amounts = right.map(() => 0);
    for (const x of source.rows)
      amounts[destinations.get(x)] += Math.abs(x.amount);
    amounts.forEach((amount, index) => {
      if (!amount) return;
      const dest = right[index],
        a = source.offset,
        b = dest.offset,
        width = amount * scale;
      paths += `<path fill="${colors[index]}" fill-opacity=".41"
        d="M2 ${a} C48 ${a} 52 ${b} 98 ${b} v${width} C52 ${b + width} 48 ${a + width} 2 ${a + width}Z">
        <title>${flowMoney(amount)}</title></path>`;
      source.offset += width;
      dest.offset += width;
    });
  }
  const nodes = (side, source) =>
    side
      .map(
        (g, i) =>
          `<rect x="${source ? 0 : 97}" y="${g.start}" width="3" height="${g.width}" fill="${source ? "var(--accent)" : colors[i]}"/>`,
      )
      .join("");
  const names = (side, source) =>
    side
      .map((g, i) => {
        const name =
          source && !g.remainder ? accountLabel(accounts.get(g.name)) : g.name;
        const text = `<span>${esc(name)}</span><strong>${flowMoney(g.amount)}</strong>`;
        const tag = source ? "div" : "button";
        return `<${tag} class="flow-label" title="${esc(name)}" style="top:${g.start + g.width / 2}px"
      ${source ? "" : 'type="button" data-go="flowgroup:' + i + '"'}>${text}</${tag}>`;
      })
      .join("");
  return `<div class="flow-chart" role="group" aria-label="Geldfluss von Konten links zu Empfängern rechts">
    <div>${names(left, true)}</div>
    <svg aria-hidden="true" width="100%" height="${height}" viewBox="0 0 100 ${height}" preserveAspectRatio="none">
      ${paths}${nodes(left, true)}${nodes(right, false)}
    </svg>
    <div>${names(right, false)}</div>
  </div>`;
}

function standing() {
  const accounts = flowAccounts();
  const entries = flowEntries(state.bookings, state.today);
  const report = accountReport(accounts, entries, false);
  const orders = entries.filter(
    (x) => isStanding(x) && x.amount < 0,
  );
  const sources = new Map(orders.map((x) => [x.acct, accounts.get(x.acct)]));
  if (!sources.has(flowSource)) flowSource = "";
  const candidates = orders.filter(
    (x) =>
      x.day.startsWith(query.time) &&
      (!flowSource || flowSource === x.acct) &&
      (flowDestination === "all" ||
        !!x.transfer === (flowDestination === "own")),
  );
  const inferred = candidates.filter((x) => x.inferredOrder).length;
  const rows = includeInferred
    ? candidates
    : candidates.filter((x) => !x.inferredOrder);
  const groups = flowGroups(rows, (x) => flowTarget(x, accounts));
  const controls = `<div class="flow-controls">
    ${field("Von", `<select data-flow-filter="source">${flowAccountOptions(sources, flowSource, true)}</select>`)}
    ${field(
      "An",
      `<select data-flow-filter="destination">${[
        ["all", "Alle Ziele"],
        ["own", "Eigene Konten"],
        ["other", "Externe Empfänger"],
      ]
        .map(
          ([key, name]) =>
            `<option value="${key}" ${flowDestination === key ? "selected" : ""}>${name}</option>`,
        )
        .join("")}</select>`,
    )}
    </div>
    <label class="row gap"><input type="checkbox" data-flow-filter="inferred" ${includeInferred ? "checked" : ""}>Auch erkannte Monatszahlungen anzeigen (${inferred})</label>
    ${inferred ? noted("Vermutete Daueraufträge basieren auf mindestens drei aufeinanderfolgenden Monaten mit gleichem Betrag, Ausgangskonto und Ziel. Die Buchungstage dürfen um bis zu drei Tage abweichen.") : ""}`;
  const header =
    head("Daueraufträge", periods(query)) +
    B("network", icon("network") + "Kontenflüsse", "link");
  if (!rows.length)
    return (
      header +
      block(
        controls +
          noted(
            inferred
              ? "Finanzguru hat hier keine Daueraufträge markiert. Aktiviere die erkannten Monatszahlungen."
              : orders.length
                ? "Keine passenden Daueraufträge. Wähle einen anderen Zeitraum oder ein anderes Konto."
                : "Noch keine Daueraufträge erkannt. Importiere weitere Monate für den Vergleich.",
          ) +
          B("inbox", "Zum Eingang →", "link gap"),
      ) + report
    );
  const internal = flowAmount(rows.filter((x) => x.transfer));
  return (
    header +
    block(
      controls +
        `<div class="flow-stats">${flowKpi("Abgeflossen", flowMoney(flowAmount(rows)), rows.length === 1 ? "1 Buchung" : rows.length + " Buchungen")}${flowKpi("An eigene Konten", flowMoney(internal))}${flowKpi("An Dritte", flowMoney(flowAmount(rows) - internal))}</div>` +
        standingDiagram(rows, accounts, groups) +
        noted(
          "Je breiter das Band, desto höher der Betrag. Wähle rechts ein Ziel für die einzelnen Zahlungen.",
        ) +
        '<h3 class="flow-subhead">Zahlungen nach Ziel</h3>' +
        groups
          .map((group, i) =>
            flowDisclosure(
              group.name,
              group.rows,
              flowList(
                group.rows,
                (x) =>
                  accountLabel(x) +
                  (x.inferredOrder ? " · Monatliches Muster" : " · Finanzguru"),
              ),
              "flow-group-" + i,
            ),
          )
          .join(""),
    ) + report
  );
}

function leisureAccount(accounts) {
  if (u.leisure?.acct) return accounts.get(u.leisure.acct);
  const candidates = [...accounts.values()].filter((x) =>
    /freizeit/i.test(x.account),
  );
  return candidates.length === 1 ? candidates[0] : null;
}

// Use the network's matches but keep the actual posting day on this account.
// A debit-only reference on a different account is not a recorded deposit.
function leisureEntries(
  entries,
  acct,
  pairs = networkTransfers(entries, new Set(entries.map((x) => x.acct))),
) {
  return entries
    .filter((x) => x.acct === acct)
    .map((x) => {
      if (!x.transfer) return { ...x, type: x.amount > 0 ? "income" : "spend" };
      const match = pairs.get(x);
      const other = match?.counterpart;
      const matchedOrder = match?.unique && isStanding(other);
      return {
        ...x,
        type:
          x.amount < 0
            ? "outgoing"
            : isStanding(x) || matchedOrder
              ? "regular"
              : "extra",
        counterAcct: other?.acct || x.counterAcct,
        inferredOrder: !!(
          x.inferredOrder ||
          (!isStanding(x) && matchedOrder && other.inferredOrder)
        ),
        evidence:
          other && !match.unique
            ? "ambiguous"
            : match?.confidence || "reference",
      };
    });
}
function leisureLedger(acct) {
  const { entries, pairs } = networkSnapshot(state.bookings, state.today);
  return leisureEntries(entries, acct, pairs);
}

const leisureRows = (entries, period, type) =>
  entries.filter((x) => x.type === type && x.day.startsWith(period));

function leisureOverview() {
  const target = leisureAccount(flowAccounts());
  if (!target) return "";
  const period = endMonth();
  const rows = leisureLedger(target.acct).filter((row) => row.day.startsWith(period));
  if (!rows.length) return "";
  const extra = rows.filter((row) => row.type === "extra");
  const first = extra.length ? leisurePath(rows).first : null;
  return block(
    `<div><h2>${icon("leisure")}Freizeitkonto</h2><small>${label(period)}</small></div>
    <dl><div><dt>Nachgelegt</dt><dd>${flowMoney(flowAmount(extra))}</dd></div>
    <div><dt>Zusätzliche Umbuchungen</dt><dd>${extra.length}</dd></div>
    ${first ? `<div><dt>Erster Engpass ohne Zuschüsse</dt><dd>${contactDay(first.day)}</dd></div>` : ""}</dl>
    ${quickLink(
      extra.length ? "leisure-sim" : "leisure",
      (extra.length ? "Simulation öffnen" : "Konto ansehen") + icon("forward"),
      "shortcut-action",
    )}`,
    "leisure-overview",
  );
}

function saveLeisure() {
  const acct = val("leisureAccount");
  if (!flowAccounts().has(acct)) throw Error("Wähle ein Konto.");
  const budget = val("leisureBudget");
  u.leisure = {
    acct,
    budget: budget ? Math.round(Number(budget) * 100) : null,
  };
  toast = "Freizeitkonto gespeichert.";
}

function leisureMonth(entries, time, budget) {
  const rows = entries.filter((x) => x.day.startsWith(time));
  const spending = rows
    .filter((x) => x.type === "spend")
    .sort((a, b) => a.day.localeCompare(b.day));
  let spent = 0,
    exhausted = "";
  const beyond = [];
  for (const x of spending) {
    const amount = Math.abs(x.amount);
    spent += amount;
    if (!Number.isInteger(budget) || spent < budget) continue;
    exhausted ||= x.day;
    const over = Math.min(amount, spent - budget);
    if (over > 0) beyond.push({ ...x, amount: -over });
  }
  return {
    time,
    spent,
    exhausted,
    beyond,
    observed: rows.length > 0,
    regular: flowAmount(rows.filter((x) => x.type === "regular")),
    extra: flowAmount(rows.filter((x) => x.type === "extra")),
  };
}

function leisureHistory(entries, budget) {
  const last = endMonth();
  const periods = query.time.length === 4 ? +last.slice(5) : 12;
  const months = Array.from({ length: periods }, (_, i) =>
    leisureMonth(entries, shift(last, -i), budget),
  );
  const observed = months.filter((m) => m.observed);
  const completed = observed.filter((m) => m.time < month(state.today));
  const funded = observed.filter((m) => m.extra);
  const over = observed.filter((m) => m.beyond.length);
  const top = flowGroups(
    over.flatMap((m) => m.beyond),
    (x) => x.category,
  )[0];
  const insight = observed.length
    ? noted(
        `In ${funded.length} von ${observed.length} Monaten mit Buchungen hast du zusammen ${flowMoney(sum(funded.map((m) => m.extra)))} nachgelegt.`,
      ) +
      (completed.length
        ? pair(
            "Ø Monatsausgaben",
            flowMoney(
              Math.round(sum(completed.map((m) => m.spent)) / completed.length),
            ),
          )
        : "") +
      (Number.isInteger(budget)
        ? pair(
            "Über dem heutigen Budget",
            over.length + " von " + observed.length + " Monaten",
          )
        : "") +
      (top
        ? noted(
            `Größter Posten nach Verbrauch des Budgets von ${flowMoney(budget)} je Monat war ${esc(top.name)} mit ${flowMoney(top.amount)}. Es zählt nur der Anteil über dem Limit in Buchungsreihenfolge.`,
          )
        : "") +
      noted(
        "Nur Monate mit Buchungen zählen. Der Durchschnitt lässt den laufenden Monat aus. Lücken im Export können ihn verzerren.",
      )
    : "";
  const max = Math.max(1, ...months.map((m) => m.regular + m.extra));
  return block(
    "<h3>Geld von anderen Konten</h3>" +
      insight +
      '<details class="period-review"><summary>Monatsvergleich · ' +
      label(months.at(-1).time) +
      " bis " +
      label(last) +
      '</summary><div class="flow-key"><span>Regelmäßig</span><span>Weitere Zugänge</span></div>' +
      months
        .map(
          ({
            time,
            regular,
            extra,
            spent,
            exhausted,
            observed,
          }) => `<button type="button" class="flow-month" data-go="leisure-month:${time}" ${observed ? "" : "disabled"}>
      <span>${label(time)}</span>
      <span class="flow-stack"><i style="width:${(100 * regular) / max}%"></i><i style="width:${(100 * extra) / max}%"></i></span>
      <strong>${observed ? flowMoney(regular + extra) : "–"}</strong>
      ${observed ? `<small>${extra ? flowMoney(extra) + " zusätzlich · " : ""}${flowMoney(spent)} ausgegeben${exhausted ? " · Budget verbraucht am " + contactDay(exhausted) : ""}</small>` : ""}
    </button>`,
        )
        .join("") +
      "</details>",
  );
}

function leisure() {
  const accounts = flowAccounts();
  const target = leisureAccount(accounts);
  const header = head("Freizeitkonto", periods(query));
  if (!accounts.size)
    return (
      header +
      block(
        "<h3>Welches Konto nutzt du für deine Freizeit?</h3>" +
          noted("Importiere zuerst deine Kontobuchungen.") +
          B("inbox", "Zum Eingang →", "link gap"),
      )
    );
  const budget = u.leisure?.budget;
  const form = `<form id="leisureForm" class="flow-controls">
    ${field("Freizeitkonto", `<select id="leisureAccount" required>${target ? "" : '<option value="">Konto auswählen</option>'}${flowAccountOptions(accounts, target?.acct, false)}</select>`)}
    ${field("Monatsbudget (€)", `<input type="number" inputmode="decimal" id="leisureBudget" placeholder="Optional" min="0" max="1000000" step="0.01" value="${Number.isInteger(budget) ? budget / 100 : ""}">`)}
    ${save("Speichern")}
    </form>`;
  if (!target) return header + block(form);
  const entries = leisureLedger(target.acct);
  const selected = entries.filter((x) => x.day.startsWith(query.time));
  const rows = (type) => selected.filter((x) => x.type === type);
  const extra = rows("extra"),
    regular = rows("regular"),
    spending = rows("spend");
  const extraDays = new Set(extra.map((x) => x.day)).size;
  const source = (x) =>
    accounts.get(x.counterAcct)
      ? accountLabel(accounts.get(x.counterAcct))
      : x.party;
  const details = (name, type) =>
    flowDisclosure(
      name,
      rows(type),
      flowList(
        rows(type),
        (x) => (x.inferredOrder ? "Monatliches Muster" : x.category),
        (x) => (x.transfer ? source(x) : x.party),
      ),
    );
  const remaining = budget - flowAmount(spending);
  const exhausted =
    query.time.length === 7 && Number.isInteger(budget)
      ? leisureMonth(selected, query.time, budget).exhausted
      : "";
  const latest = entries.at(-1)?.day;
  const days =
    query.time.length !== 7
      ? 0
      : latest?.startsWith(query.time)
        ? Number(latest.slice(8))
        : latest && month(latest) > query.time
          ? (Date.parse(shift(query.time, 1) + "-01") -
              Date.parse(query.time + "-01")) /
            86400000
          : 0;

  const comparison =
    Number.isInteger(budget) && query.time.length === 7
      ? `<div class="flow-budget"><strong>${flowMoney(Math.abs(remaining))} ${remaining < 0 ? "über Budget" : "übrig"}</strong> · Monatsbudget ${flowMoney(budget)}${remaining < 0 && budget > 0 ? " · " + pct(money((-remaining / budget) * 100)) + " darüber" : ""}${exhausted ? noted("Budget aufgebraucht am " + contactDay(exhausted) + ".") : ""}</div>`
      : "";
  return (
    header +
    block(
      `<details id="leisure-settings"><summary><span>${esc(accountLabel(target))}</span><b>Konto &amp; Budget ändern</b></summary>${form}</details>` +
        (selected.length
          ? `<div class="flow-stats">${flowKpi("Zusätzlich eingezahlt", flowMoney(flowAmount(extra)), extra.length === 1 ? "1 Umbuchung" : extra.length + " Umbuchungen")}${flowKpi("Regelmäßig eingezahlt", flowMoney(flowAmount(regular)), regular.some((x) => x.inferredOrder) ? "Davon " + flowMoney(flowAmount(regular.filter((x) => x.inferredOrder))) + " per Muster erkannt" : "Per Dauerauftrag")}${flowKpi("Ausgaben", flowMoney(flowAmount(spending)), "ohne Umbuchungen")}</div>` +
            comparison +
            (days
              ? noted(
                  flowMoney(Math.round(flowAmount(spending) / days)) +
                    " pro Kalendertag · " +
                    days +
                    " Tage ab Monatsbeginn." +
                    (latest.startsWith(query.time)
                      ? " Letzte Buchung auf diesem Konto am " +
                        contactDay(latest) +
                        "."
                      : ""),
                )
              : "")
          : noted("Keine Buchungen in diesem Zeitraum.")),
    ) +
    (selected.length && query.time.length === 7
      ? leisureScenario(selected, target, source)
      : "") +
    grid(
      block(
        "<h3>Zusätzlich überwiesen</h3>" +
          (extra.length
            ? noted(
                "Erste zusätzliche Einzahlung am " +
                  contactDay(extra[0].day) +
                  ". Insgesamt an " +
                  extraDays +
                  " " +
                  (extraDays === 1 ? "Tag." : "Tagen."),
              ) +
              flowGroups(extra, source)
                .map((g) =>
                  flowDisclosure(
                    g.name,
                    g.rows,
                    flowList(g.rows, (x) => leisureEvidence(x)),
                  ),
                )
                .join("")
            : noted("Keine weiteren Umbuchungen im Zeitraum.")) +
          noted(
            "Weitere Zugänge sind eingehende Umbuchungen ohne erkennbaren Dauerauftrag. Auch planmäßige Überweisungen können enthalten sein.",
          ) +
          '<h3 class="flow-subhead">Weitere Bewegungen</h3>' +
          details("Regelmäßige Einzahlungen", "regular") +
          details("Sonstige Gutschriften", "income") +
          details("Ausgehende Umbuchungen", "outgoing") +
          pair(
            "Kontoveränderung",
            flowMoney(sum(selected.map((x) => x.amount))),
          ) +
          B(
            "network-acct:" + encodeURIComponent(target.acct),
            "Kontenflüsse öffnen →",
            "link gap",
          ) +
          noted(
            "Hier zählt der Buchungstag auf diesem Konto. Der Graph zeigt Paare am Abbuchungstag.",
          ),
      ),
      leisureHistory(entries, budget),
    ) +
    (spending.length
      ? block(
          "<h3>Wofür ging das Geld drauf?</h3>" +
            flowGroups(spending, (x) => x.category)
              .map((g) =>
                flowDisclosure(
                  g.name,
                  g.rows,
                  flowList(g.rows, (x) => x.category),
                ),
              )
              .join(""),
          "gap",
        )
      : "")
  );
}

// Both account reports use booking dates and share the selection during navigation.
let reportAccount = "", reportMonths = 12;

function accountMonths(entries, acct, today, length, inferred) {
  const current = month(today);
  const periods = Array.from({ length: length + 1 }, (_, index) => ({
    time: shift(current, index - length), index, count: 0,
    income: 0, received: 0, orders: 0, moved: 0, spent: 0,
  }));
  const byTime = new Map(periods.map((p) => [p.time, p]));
  for (const x of entries) {
    if (x.acct !== acct) continue;
    const p = byTime.get(month(x.day));
    if (!p) continue;
    p.count++;
    if (x.amount > 0) {
      if (x.transfer) p.received += x.amount;
      else p.income += x.amount;
    } else if (isStanding(x) && (inferred || !x.inferredOrder)) {
      p.orders -= x.amount;
    } else if (x.transfer) p.moved -= x.amount;
    else p.spent -= x.amount;
  }
  for (const p of periods) {
    p.left = p.income - p.orders;
    p.net = p.left - p.spent + p.received - p.moved;
  }
  return periods;
}

function incomeEstimate(periods) {
  const history = periods.slice(0, -1).filter((p) => p.count);
  if (history.length < 2) return null;
  // Least squares on calendar offsets keeps gaps from compressing time.
  const center = sum(history.map((p) => p.index)) / history.length;
  const mean = sum(history.map((p) => p.income)) / history.length;
  const slope = sum(history.map((p) => (p.index - center) * (p.income - mean))) /
    sum(history.map((p) => (p.index - center) ** 2));
  const current = periods.at(-1);
  const forecast = Array.from({ length: 6 }, (_, i) => ({
    time: shift(current.time, i),
    income: Math.max(0, Math.round(mean + slope * (current.index + i - center))),
  }));
  return { mean: Math.round(mean), slope: Math.round(slope), forecast };
}

function accountReport(accounts, entries, predict) {
  if (!accounts.size) return noted("Für die Kontoauswertung fehlen Buchungen.");
  if (!accounts.has(reportAccount)) {
    const list = [...accounts.values()];
    reportAccount = (list.find((x) => /commerzbank/i.test(accountLabel(x))) || list[0]).acct;
  }
  const periods = accountMonths(entries, reportAccount, state.today, reportMonths, includeInferred);
  const history = periods.slice(0, -1).filter((p) => p.count);
  const range = label(periods[0].time) + " bis " + label(periods.at(-2).time);
  const controls = `<div class="flow-controls">
    ${field("Konto", `<select data-flow-filter="account">${flowAccountOptions(accounts, reportAccount, false)}</select>`)}
    ${field("Rückblick in Monaten", `<input type="number" min="2" max="120" required step="1" data-flow-filter="months" value="${reportMonths}">`)}
    </div>` + noted(`${range} · ${history.length} von ${reportMonths} Monaten mit Buchungen. 12 Monate = 1 Jahr, 60 Monate = 5 Jahre. Monate ohne Buchungen bleiben offen.`);
  const heading = predict ? "Einkommen je Konto" : "Was bleibt nach Daueraufträgen?";
  return block("<h2>" + heading + "</h2>" + controls +
    (predict ? incomeView(periods) : remainderView(periods, history)), "account-report");
}

function incomeChart(periods, forecast) {
  const history = periods.slice(0, -1);
  const points = [...history, ...forecast];
  const high = Math.max(1, ...points.map((p) => p.income));
  const x = (i) => 360 * i / (points.length - 1);
  const y = (p) => 115 - 100 * p.income / high;
  const boundary = x(history.length - 0.5);
  let dots = "", actual = "", future = "";
  points.forEach((p, i) => {
    if (p.count === 0) return;
    const pos = x(i) + "," + y(p);
    if (i < history.length) actual += (points[i-1]?.count ? "L" : "M") + pos;
    else future += (future ? "L" : "M") + pos;
    dots += `<circle cx="${x(i)}" cy="${y(p)}" r="${points.length > 40 ? 1.4 : 2.5}" fill="var(--accent)"><title>${label(p.time)} · ${flowMoney(p.income)}</title></circle>`;
  });
  return `<svg class="chart" role="img" aria-label="Einkommen und gestrichelte Prognose" viewBox="-5 0 370 130" preserveAspectRatio="none">
    <rect x="${boundary}" width="${360-boundary}" height="120" fill="var(--accent-soft)"/>
    <path d="M0 15H360 M0 65H360 M0 115H360" stroke="var(--line)" stroke-dasharray="3 4"/>
    <g fill="none" stroke="var(--accent)" stroke-width="2">
      <path d="${actual}"/><path d="${future}" stroke-dasharray="4 3"/>
    </g>${dots}</svg>
    <div class="spread chartlabels"><span>${label(points[0].time)}</span><span>Prognose bis ${label(points.at(-1).time)}</span></div>`;
}

function incomeView(periods) {
  const estimate = incomeEstimate(periods);
  const current = periods.at(-1);
  const result = estimate
    ? `<div class="flow-stats">${flowKpi("Ø Einkommen", flowMoney(estimate.mean), "pro Monat")}${flowKpi("Linearer Trend", flowMoney(estimate.slope), "Änderung pro Monat")}${flowKpi("Schätzung", flowMoney(estimate.forecast[0].income), label(current.time))}</div>` +
      incomeChart(periods, estimate.forecast) +
      estimate.forecast.map((p) => pair(label(p.time), flowMoney(p.income))).join("") +
      noted("Die gestrichelte Linie zeigt den linearen Trend für sechs Monate ab dem laufenden Monat. Negative Schätzwerte werden auf 0 € gesetzt. Kurze Zeiträume, Lücken und Einmalzahlungen können die Schätzung stark verzerren.")
    : noted("Für einen Trend brauchst du mindestens zwei abgeschlossene Monate mit Buchungen. Vergrößere den Rückblick oder importiere weitere Buchungen.");
  return noted("Alle externen Gutschriften nach Buchungstag, auch Erstattungen. Eigene Umbuchungen zählen nicht zum Einkommen.") +
    result + pair(label(current.time) + " · bisher", current.count ? flowMoney(current.income) : "–") +
    "<details><summary>Einkommen nach Monat</summary>" +
    periods.slice(0, -1).reverse().map((p) => pair(label(p.time), p.count ? flowMoney(p.income) : "–")).join("") +
    "</details>" + B("standing", "Rest nach Daueraufträgen prüfen →", "link gap");
}

function remainderView(periods, history) {
  const average = (key) => flowMoney(Math.round(sum(history.map((p) => p[key])) / history.length));
  return noted(`Externe Gutschriften abzüglich aller Daueraufträge an eigene Konten und Dritte. ${includeInferred ? "Erkannte Monatszahlungen zählen mit." : "Nur markierte Daueraufträge zählen."} Öffne einen Monat für weitere Ausgaben und Umbuchungen. Der Geldfluss ist kein Kontostand.`) +
    (history.length ? `<div class="flow-stats">${flowKpi("Ø nach Daueraufträgen", average("left"))}${flowKpi("Ø weitere Ausgaben", average("spent"))}${flowKpi("Ø Geldfluss", average("net"))}</div>` : "") +
    periods.slice().reverse().map((p, i) => {
      const title = label(p.time) + (i ? "" : " · bisher");
      if (!p.count) return pair(title, "–");
      return `<details class="period-review"><summary>${title} · ${flowMoney(p.left)}</summary>` +
        pair("Einkommen", flowMoney(p.income)) +
        pair("Daueraufträge", flowMoney(-p.orders || 0)) +
        pair("Nach Daueraufträgen", flowMoney(p.left)) +
        pair("Weitere Ausgaben", flowMoney(-p.spent || 0)) +
        pair("Nach Ausgaben", flowMoney(p.left - p.spent)) +
        pair("Eigene Zugänge", flowMoney(p.received)) +
        pair("Weitere eigene Abgänge", flowMoney(-p.moved || 0)) +
        pair("Geldfluss", flowMoney(p.net)) + "</details>";
    }).join("") + B("salary", "Einkommensprognose →", "link gap");
}
