// Filters are session-only. An account is identified by its key, never its label.
const netDefaults = () => ({
  focus: "salary",
  bank: "",
  tag: "",
  search: "",
  clock: "cycle",
  view: "graph",
  route: null,
  kind: "internal",
  max: 50,
});
let net = netDefaults(),
  netCache;
function netModel(time = query.time, clock = net.clock) {
  if (
    netCache?.state !== state ||
    netCache.bookings !== state.bookings ||
    netCache.today !== state.today ||
    netCache.length !== state.bookings.length
  )
    netCache = {
      state,
      today: state.today,
      length: state.bookings.length,
      bookings: state.bookings,
      periods: new Map(),
    };
  const cache = netCache.periods;
  const key = time + clock;
  if (cache.has(key)) return cache.get(key);
  function budget(period) {
    const k = period + "budget";
    if (!cache.has(k))
      cache.set(k, accountNetwork(state.bookings, state.today, period));
    return cache.get(k);
  }
  // Apply the same anchor rule to both ends of a cycle, even if a
  // second employer pays a higher amount late in the month.
  const preferred = (e) =>
    Number(
      !!e.booking.salarySource &&
        (u.nextMonthSalary || []).includes(e.booking.salarySource),
    );
  const payday = (period) =>
    [...budget(period).salaries].sort(
      (a, b) => preferred(b) - preferred(a) || b.amount - a.amount,
    )[0];
  const salary = time.length === 7 ? payday(time) : null;
  let model,
    start = "",
    end = "";
  const latest = state.bookings.reduce(
    (d, x) => (x.day <= state.today && x.day > d ? x.day : d),
    "",
  );
  const monthly = time.length === 7;
  const byPayday = monthly && clock === "cycle";
  const next = monthly ? payday(shift(time, 1))?.day : "";
  const after = shift(monthly ? time : time + "-12", 1) + "-01";
  start = byPayday && salary ? salary.day : time + (monthly ? "-01" : "-01-01");
  // A missing anchor must not pull the next cycle's paycheck into this one.
  const boundary =
    byPayday && next > start && (salary || next < after) ? next : after;
  end = new Date(Date.parse(boundary) - 86400000).toISOString().slice(0, 10);
  if (end > latest && latest >= start) end = latest;
  model = accountNetwork(state.bookings, state.today, time, start, end);
  const result = {
    ...model,
    start,
    end,
    latest,
    hasActivity: !!(
      model.edges.length ||
      model.salaries.length ||
      model.incomes.length ||
      model.expenses.length ||
      model.unmatched.length
    ),
    canCycle: !!salary || (monthly && !!next && next < after),
    shortened: byPayday && !salary && boundary < after,
    payAccount: salary?.to || "",
    cycle: !!salary && time.length === 7 && clock === "cycle",
  };
  if (cache.size > 10) cache.clear();
  cache.set(key, result);
  return result;
}
const netKey = (id) => encodeURIComponent(id);
const netName = (m, id) =>
  m.accounts.has(id) ? accountLabel(m.accounts.get(id)) : "Unbekannt";
function netFocus(m) {
  return net.focus === "salary"
    ? m.payAccount
    : m.accounts.has(net.focus)
      ? net.focus
      : "";
}
function netHome() {
  const m = netModel(query.time, "cycle"),
    source = m.payAccount;
  const outgoing = m.edges.filter((e) => !source || e.from === source);
  const routes = flowGroups(outgoing, (x) => x.to);
  const salary = flowAmount(m.salaries.filter((e) => e.to === source));
  if (!routes.length && !salary) return "";
  const title = source ? "Vom Gehaltskonto" : "Zwischen deinen Konten";
  return `<section class="net-home"><div class="net-intro"><h2>${title}</h2><small>${source ? esc(netName(m, source)) + " · " : ""}${contactDay(m.start)} – ${contactDay(m.end)}</small></div>
 <div class="net-trail">${salary ? `<div><small>Gehalt</small><strong>${flowMoney(salary)}</strong></div>` : ""}<div><small>Umbuchungen an ${routes.length} ${routes.length === 1 ? "Konto" : "Konten"}</small><strong>${flowMoney(flowAmount(outgoing))}</strong></div></div>
 ${B("network", icon("network") + "Kontenflüsse", "primary")}</section>`;
}
function netScopedAccount(m, acct, bank, tag) {
  return (
    !!acct &&
    (!bank || m.accounts.get(acct)?.bank === bank) &&
    accountHasTag(acct, tag)
  );
}
function netScopeModel(m, bank, tag) {
  if (!bank && !tag) return m;
  const scoped = { ...m };
  for (const key of ["edges", "salaries", "incomes", "expenses", "unmatched"]) {
    scoped[key] = m[key].filter(
      (e) =>
        netScopedAccount(m, e.from, bank, tag) ||
        netScopedAccount(m, e.to, bank, tag),
    );
  }
  return scoped;
}
function netChooser(m, focus) {
  const list = [...m.accounts.values()].sort(
    (a, b) =>
      Number(accountMeta(b.acct).favorite) -
        Number(accountMeta(a.acct).favorite) ||
      accountLabel(a).localeCompare(accountLabel(b), "de"),
  );
  const banks = [...new Set(list.map((x) => x.bank))].sort((a, b) =>
    a.localeCompare(b, "de"),
  );
  const bankOptions =
    banks.length > 1 || net.bank
      ? `<optgroup label="Banken">${banks.map((bank) => `<option data-bank value="${esc(bank)}" ${net.bank === bank && !net.tag ? "selected" : ""}>Bank · ${esc(bank)}</option>`).join("")}</optgroup>`
      : "";
  const tags = accountTags(net.tag || "Alle");
  const tagOptions = tags.length
    ? `<optgroup label="Kontogruppen">${tags.map((tag) => `<option data-tag value="tag:${esc(tag)}" ${net.tag === tag ? "selected" : ""}>Gruppe · ${esc(tag)}${net.tag === tag && net.bank ? " · " + esc(net.bank) : ""}</option>`).join("")}</optgroup>`
    : "";
  const active = new Set(
    [...m.salaries, ...m.edges, ...m.unmatched, ...m.expenses, ...m.incomes]
      .flatMap((e) => [e.from, e.to])
      .filter(Boolean),
  );
  const group = (title, items) =>
    items.length
      ? `<optgroup label="${title} · ${items.length}">${items.map((x) => `<option value="${esc(x.acct)}" ${x.acct === focus ? "selected" : ""}>${accountMeta(x.acct).favorite ? "★ " : ""}${esc(accountLabel(x))}</option>`).join("")}</optgroup>`
      : "";
  return `<div class="net-pick"><select id="net-account" aria-label="Konto, Bank oder Gruppe auswählen"><option value="">Alle Konten</option>${bankOptions}${tagOptions}${group(
    "Mit Bewegung",
    list.filter((x) => active.has(x.acct)),
  )}${group(
    "Weitere Konten",
    list.filter((x) => !active.has(x.acct)),
  )}</select>
 <details id="net-lookup"><summary aria-label="Konto, Bank oder Gruppe suchen">${icon("search")}</summary><div><input id="net-search" type="search" placeholder="Konto, Bank oder Gruppe" aria-label="Konto, Bank oder Gruppe"><div id="net-results">${list.map((x) => B("net-focus:" + netKey(x.acct), esc([accountLabel(x), ...accountMeta(x.acct).tags].join(" · ")), "bare")).join("")}</div><small hidden>Kein Konto gefunden.</small></div></details></div>`;
}
function netRouteName(m, e) {
  const salary = m.salaries.includes(e);
  return [
    e.from
      ? netName(m, e.from)
      : salary || e.confidence === "external"
        ? e.party || e.booking.party
        : "Zugang ungeklärt",
    e.to
      ? netName(m, e.to)
      : e.confidence === "external"
        ? e.party || e.booking.party
        : "Ziel ungeklärt",
  ];
}
function netTimeline(m, events, route = false, embedded = false) {
  const sorted = [...events].sort((a, b) => a.day.localeCompare(b.day));
  let day = "";
  const list = sorted
    .slice(0, embedded ? events.length : net.max)
    .map((e) => {
      const [a, b] = netRouteName(m, e);
      const text = m.salaries.includes(e)
        ? "Gehalt"
        : e.standing
          ? e.inferred
            ? "Vermuteter Dauerauftrag"
            : "Dauerauftrag"
          : e.kind === "Ueberweisung"
            ? "Überweisung"
            : e.kind || "Buchung";
      const hint = netEvidence(e);
      const splitLinks = (x) =>
        (x?.splitParts || [])
          .map((part) =>
            B(
              "booking:" + esc(part.id),
              "Teilbuchung · " + flowMoney(Math.abs(part.amount)),
              "link net-counter",
            ),
          )
          .join("");
      const date = e.day === day ? "" : `<h3>${contactDay(e.day)}</h3>`;
      day = e.day;
      const other = e.counterpart;
      return (
        date +
        `<div class="net-event">${B("booking:" + esc(e.booking.id), `<span>${esc(a)} <i>→</i> ${esc(b)}<small>${esc([text, hint].filter(Boolean).join(" · "))}</small></span><strong>${flowMoney(e.amount)}</strong>`, "ledger-line")}${splitLinks(e.booking)}${splitLinks(other)}${other ? B("booking:" + esc(other.id), "Gegenbuchung · " + contactDay(other.day), "link net-counter") : ""}</div>`
      );
    })
    .join("");
  if (embedded) return `<div class="net-ledger">${list}</div>`;
  return `<div class="net-ledger"><div class="spread wrap"><h2>${route ? "Verbindung" : "Zeitverlauf"} · ${sorted.length}</h2>${route ? B("net-view:graph", "Zurück zum Graphen", "link") : ""}</div>${route ? netRoundTrip(m, ...net.route, sorted) || pair("Summe", flowMoney(flowAmount(sorted))) : ""}${list || noted("Keine passenden Buchungen in diesem Zeitraum.")}${sorted.length > net.max ? B("net-more", "Weitere Buchungen") : ""}</div>`;
}
function netOverview(m, focus) {
  const hits = (e) => !focus || e.from === focus || e.to === focus;
  const group = (rows, key) => flowGroups(rows.filter(hits), key);
  const targets = group(m.edges, (e) => e.to),
    sources = group(m.edges, (e) => e.from);
  const amounts = (name, groups) =>
    block(
      "<h2>" +
        name +
        "</h2>" +
        (groups
          .map((g) =>
            B(
              "net-focus:" + netKey(g.name),
              `<span>${esc(netName(m, g.name))}<small>${g.rows.length} Bewegungen</small></span><strong>${flowMoney(g.amount)}</strong>`,
              "ledger-line",
            ),
          )
          .join("") || noted("Keine Umbuchungen.")),
    );
  const inflow = focus ? sources.filter((g) => g.name !== focus) : sources;
  const outflow = focus ? targets.filter((g) => g.name !== focus) : targets;
  return (
    netComparePanel(m, focus) +
    netFollowupCard(m, m.edges.filter(hits), focus) +
    grid(
      amounts(focus ? "Überwiesen an" : "Empfängerkonten", outflow),
      amounts(focus ? "Erhalten von" : "Absenderkonten", inflow),
    ) +
    grid(
      ...[
        [m.expenses, "Ausgaben nach Empfänger"],
        [m.incomes, "Weitere Einnahmen"],
      ].map(([rows, name]) =>
        block(
          "<h2>" +
            name +
            "</h2>" +
            (group(rows, (x) => x.party || x.booking.party).length > 12
              ? noted(
                  "Die zwölf größten Beträge. Alle Buchungen stehen im Zeitverlauf.",
                )
              : "") +
            (group(rows, (x) => x.party || x.booking.party)
              .slice(0, 12)
              .map(
                (g) =>
                  `<details><summary>${pair(esc(g.name), flowMoney(g.amount))}</summary>${flowList(
                    g.rows.map((x) => x.booking),
                    accountLabel,
                  )}</details>`,
              )
              .join("") || noted("Keine Buchungen.")),
        ),
      ),
    )
  );
}
let netRows;
function netResults(m, events) {
  netRows = events;
  const words = (net.search || "")
    .toLocaleLowerCase("de")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const hits = words.length
    ? events.filter((e) => {
        const text = [
          ...netRouteName(m, e),
          e.party,
          e.day,
          contactDay(e.day),
          e.booking.purpose,
          e.booking.category,
          flowMoney(e.amount),
          (e.amount / 100).toFixed(2).replace(".", ","),
        ]
          .join(" ")
          .toLocaleLowerCase("de");
        return words.every((w) => text.includes(w));
      })
    : events;
  return netTimeline(m, hits);
}
function network() {
  const full = netModel(),
    m = netScopeModel(full, net.bank, net.tag),
    focus = netFocus(m),
    hits = (e) => !focus || e.from === focus || e.to === focus;
  const edges = m.edges.filter(hits),
    salary = m.salaries.filter(hits),
    missing = m.unmatched.filter(hits);
  const incoming = edges.filter((e) => e.to === focus),
    outgoing = edges.filter((e) => !focus || e.from === focus);
  const amount = (rows) => flowMoney(flowAmount(rows));
  const review = [
    {
      title: "Ohne eindeutiges Gegenkonto",
      note: "Diese Buchungsseiten fehlen im Graphen und in den internen Summen. Prüfe, ob beide Konten importiert wurden und die Markierung als eigene Umbuchung stimmt.",
      rows: missing,
    },
    {
      title: "Nur eine Seite belegt",
      note: "Das Gegenkonto ist bekannt. Cashloop zeigt die Überweisung mit dem vorliegenden Buchungsdatum im Graphen. Prüfe bei Bedarf den Export des anderen Kontos.",
      rows: edges.filter((e) => e.confidence === "reference"),
    },
    {
      title: "Vermutete Zuordnung",
      note: "Diese Paare sind im Graphen enthalten. Es fehlen Kontoreferenzen oder die Buchungstage liegen mehr als drei Tage auseinander. Öffne beide Buchungen zum Vergleich.",
      rows: edges.filter((e) => e.confidence === "inferred"),
    },
  ];
  const pending = review.reduce((n, g) => n + g.rows.length, 0);
  const views = [
    ["graph", "Graph"],
    ["time", "Zeitverlauf"],
    ["balance", "Verteilung"],
    ...(pending || net.view === "missing"
      ? [["missing", "Prüfen · " + pending]]
      : []),
  ];
  const toggle = (action, choices, current) =>
    `<div class="net-segment">${choices.map(([id, n]) => `<button type="button" aria-pressed="${id === current}" data-go="${action}:${id}">${esc(n)}</button>`).join("")}</div>`;
  const scoped = !!(net.bank || net.tag);
  const inScope = (acct) => netScopedAccount(m, acct, net.bank, net.tag);
  const title = focus
    ? esc(netName(m, focus))
    : scoped
      ? [net.tag, net.bank].filter(Boolean).map(esc).join(" · ")
      : "Alle Konten";
  let body;
  if (net.route) {
    const [a, b] = net.route;
    body = block(
      netTimeline(
        m,
        [...salary, ...edges].filter((e) => e.from === a && e.to === b),
        true,
      ),
    );
  } else if (net.view === "time") {
    const kinds = {
      internal: [...edges, ...salary],
      standing: [...edges, ...m.expenses.filter(hits)].filter(
        (x) => x.standing,
      ),
      out: [
        ...outgoing.filter((e) => !scoped || inScope(e.from)),
        ...m.expenses.filter(hits),
      ],
      in: [
        ...edges.filter((x) =>
          scoped ? inScope(x.to) : !focus || x.to === focus,
        ),
        ...salary,
        ...m.incomes.filter(hits),
      ],
    };
    const kindsLabels = [
      ["internal", "Gehalt & Umbuchungen"],
      ["standing", "Daueraufträge"],
      ["in", "Zugeordnete Eingänge"],
      ["out", "Zugeordnete Abgänge"],
    ];
    body = block(
      `<div class="net-tools"><select aria-label="Buchungsart" id="net-kind">${kindsLabels.map(([key, name]) => `<option value="${key}" ${key === net.kind ? "selected" : ""}>${name} · ${kinds[key].length}</option>`).join("")}</select>
      <input type="search" id="net-find" aria-label="Im Zeitverlauf suchen" placeholder="Konto, Name, Betrag, Datum …" value="${esc(net.search || "")}"></div><div id="net-matches" aria-live="polite">${netResults(m, kinds[net.kind])}</div>`,
    );
  } else if (net.view === "balance") body = netOverview(m, focus);
  else if (net.view === "missing") body = netVerification(m, review);
  else
    body = block(
      edges.length || salary.length
        ? networkGraph(m, focus)
        : "<h2>Keine erkannten Verbindungen</h2>" +
            noted(
              "Wähle ein anderes Konto, prüfe ungeklärte Buchungen oder importiere die Umsätze der Gegenkonten.",
            ) +
            actions(
              B("net-focus:", "Alle Konten"),
              B("inbox", "Import öffnen"),
            ),
    );
  return (
    head("Kontenflüsse", periods(query)) +
    `<div class="net-root"><div class="net-filters">${netChooser(full, focus)}${
      m.canCycle && query.time.length === 7
        ? toggle(
            "net-clock",
            [
              ["cycle", "Ab Gehalt"],
              ["calendar", "Kalendermonat"],
            ],
            net.clock,
          )
        : ""
    }</div>
 <div class="net-shortcuts">${m.payAccount && focus !== m.payAccount ? B("net-focus:salary", "Gehaltskonto", "link") : ""}${focus || scoped ? B("net-focus:", "Alle Konten", "link") : ""}${B("accounts", "Kontenübersicht", "link")}</div>
 <div class="net-summary"><div><h2>${title}</h2><small>${contactDay(m.start)} – ${contactDay(m.end)}${m.cycle ? " · ab Gehalt" : m.shortened ? " · bis vor das nächste Gehalt" : ""}</small></div>
 ${salary.length ? "<div>" + summaryValue("Gehalt", amount(salary)) + "</div>" : ""}
 ${focus ? `<div>${summaryValue("Intern erhalten", amount(incoming))}</div>` : ""}<div>${summaryValue(focus ? "Intern gesendet" : "Intern bewegt", amount(outgoing))}</div></div>
 ${scoped ? noted("Verbindungen mit mindestens einem Konto aus der Auswahl. Gegenkonten können außerhalb der Auswahl liegen.") : ""}
 ${m.shortened ? noted("Kein Gehalt für diesen Monat erkannt. Der nächste Gehaltseingang gehört bereits zum Folgemonat.") : ""}
 ${toggle("net-view", views, net.view)}<div id="net-body">${body}</div>
 ${noted("Für Paare zählt der Abbuchungstag, bei einseitigen Nachweisen der bekannte Buchungstag. Bei mehreren Stationen kann derselbe Betrag erneut auftauchen. Die zeitliche Abfolge belegt nicht, dass eine Überweisung aus dem Gehalt bezahlt wurde.")}
 ${actions(B("standing", "Daueraufträge"), B("allocation", "Gehaltsplan"), B("leisure", "Freizeitkonto"))}</div>`
  );
}
function netAction(action, arg) {
  net.route = null;
  if (action !== "net-kind") net.search = "";
  net.max = 50;
  if (
    action === "network" ||
    action === "network-acct" ||
    action === "network-bank" ||
    action === "network-tag"
  ) {
    net = netDefaults();
    if (action === "network-bank") {
      net.bank = decodeURIComponent(arg);
      net.focus = "";
      net.clock = "calendar";
    }
    if (action === "network-tag") {
      net.tag = query.accountTag === "Alle" ? "" : query.accountTag || "";
      net.bank = query.bank === "Alle" ? "" : query.bank || "";
      net.focus = "";
      net.clock = "calendar";
    }
    if (action === "network-acct") {
      net.focus = decodeURIComponent(arg);
      net.clock = "calendar";
    }
    page = "network";
    return;
  }
  if (action === "net-bank") {
    net.focus = "";
    net.tag = "";
    net.bank = decodeURIComponent(arg);
    net.view = "graph";
  }
  if (action === "net-focus") {
    net.bank = "";
    net.tag = "";
    net.focus = decodeURIComponent(arg);
    net.view = "graph";
  }
  if (action === "net-tag") {
    net.focus = "";
    net.bank = "";
    net.tag = decodeURIComponent(arg);
    net.view = "graph";
  }
  if (action === "net-edge") {
    net.route = arg.split("|").map(decodeURIComponent);
  }
  if (action === "net-kind") net.kind = arg;
  if (action === "net-view") net.view = arg;
  if (action === "net-clock") net.clock = arg;
}
app.addEventListener("input", (e) => {
  if (e.target.id === "net-find") {
    net.search = e.target.value;
    net.max = 50;
    document.getElementById("net-matches").innerHTML = netResults(
      netModel(),
      netRows,
    );
    return;
  }
  if (e.target.id !== "net-search") return;
  const terms = e.target.value.trim().toLowerCase().split(/\s+/);
  const results = document.getElementById("net-results");
  for (const b of results.children)
    b.hidden = !terms.every((term) =>
      b.textContent.toLowerCase().includes(term),
    );
  results.nextElementSibling.hidden = !!results.querySelector(
    "button:not([hidden])",
  );
});
app.addEventListener(
  "change",
  (e) => {
    if (e.target.id === "net-kind")
      run(() => netAction("net-kind", e.target.value));
    if (e.target.id !== "net-account") return;
    const option = e.target.selectedOptions[0];
    if (!option) return;
    const action = option.hasAttribute("data-tag")
      ? "net-tag"
      : option.hasAttribute("data-bank")
        ? "net-bank"
        : "net-focus";
    const value = action === "net-tag" ? option.value.slice(4) : option.value;
    run(() => netAction(action, netKey(value)));
  },
  true,
);
