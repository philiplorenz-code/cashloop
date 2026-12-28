// Reserven und geplante Käufe verändern keine gebuchten Umsätze.
function reserve(time = query.time) {
  const t = totals({ ...empty, scope: "Gewerbe", time });
  const target = money((Math.max(0, t.net) * u.rate) / 100);
  return { ...t, target, gap: Math.max(0, money(target - u.held)) };
}
function businessContacts(rows, income) {
  const relevant = rows.filter((x) => (income ? x.amount > 0 : x.amount < 0));
  const groups = flowGroups(relevant, (x) =>
    contactName(x.party, u.contactNames),
  );
  const total = flowAmount(relevant);
  const heading = income ? "Einnahmen nach Kontakt" : "Ausgaben nach Kontakt";
  if (!total)
    return block(
      "<h3>" + heading + "</h3>" + noted("Keine Zahlungen im Zeitraum."),
    );
  const share = (g) => pct(money((g.amount * 100) / total));
  const line = (g) =>
    flowDisclosure(
      g.name + " · " + share(g),
      g.rows,
      flowList(g.rows, (x) => x.category),
    );
  return block(
    "<h3>" +
      heading +
      "</h3>" +
      noted(
        esc(groups[0].name) +
          " macht " +
          share(groups[0]) +
          (income ? " des Umsatzes aus." : " der Ausgaben aus."),
      ) +
      groups.slice(0, 5).map(line).join("") +
      (groups.length > 5
        ? `<details class="period-review"><summary>Weitere Kontakte (${groups.length - 5})</summary>${groups.slice(5).map(line).join("")}</details>`
        : ""),
  );
}

function businessCoverage(rows, links, receipts) {
  const covered = new Set(Object.values(links));
  for (const receipt of receipts)
    if (receipt.reviewed && receipt.booking) covered.add(receipt.booking);
  const expenses = rows.filter((x) => x.amount < 0);
  const open = expenses.filter((x) => !covered.has(x.id));
  return { expenses, open };
}

function businessLag(rows, docs, links) {
  const sales = new Map(rows.filter((x) => x.amount > 0).map((x) => [x.id, x]));
  return docs.flatMap((d) => {
    const sale = sales.get(links[d.id]);
    if (!sale || !/rechnung|invoice/i.test(d.type || "")) return [];
    const days = (Date.parse(sale.day) - Date.parse(d.day)) / 86400000;
    return Number.isInteger(days) && days >= 0 ? [{ sale, days }] : [];
  });
}
function businessPayments(rows) {
  if (!state.connections.paper) return "";
  const payments = businessLag(rows, documentsList || [], u.links);
  return block(
    "<h3>Zahlungsdauer</h3>" +
      (payments.length
        ? pair(
            "Ø bis zum Geldeingang",
            Math.round(sum(payments.map((p) => p.days)) / payments.length) +
              " Tage",
          ) +
          noted(
            payments.length +
              " verknüpfte Rechnungen mit Geldeingang im Zeitraum. Gemessen vom Dokumentdatum bis zum Buchungstag. Vorauszahlungen sind ausgenommen.",
          )
        : noted(
            documentsList
              ? "Keine verknüpften Rechnungen mit passendem Geldeingang gefunden."
              : "Lade die freigegebenen Rechnungen aus Paperless, um die Zahlungsdauer zu prüfen.",
          )) +
      '<button type="button" class="link" data-invoice-load>Rechnungen aus Paperless laden</button>',
    "gap",
  );
}
app.addEventListener("click", (e) => {
  if (e.target.closest("[data-invoice-load]"))
    run(async () => {
      documentsList = await api("documents");
    });
});

function businessEvidence(rows) {
  const { expenses, open } = businessCoverage(rows, u.links, state.receipts);
  if (!expenses.length) return "";
  return block(
    "<h3>Belegprüfung</h3>" +
      pair(
        "Mit Verknüpfung",
        expenses.length - open.length + " von " + expenses.length,
      ) +
      noted(
        "Gezählt werden geprüfte Bons und zugeordnete Paperless-Dokumente. Eine offene Zuordnung bedeutet nicht zwingend, dass der Beleg fehlt.",
      ) +
      (open.length
        ? `<details class="period-review" ${open.some((x) => x.id === contactDocument) ? "open" : ""}><summary>Offene Zuordnungen (${open.length}) · ${flowMoney(flowAmount(open))}</summary>${open
            .slice()
            .reverse()
            .map(
              (x) =>
                `<div class="item"><div class="spread wrap"><b>${esc(x.party)}</b><strong>${flowMoney(-x.amount)}</strong></div><small>${contactDay(x.day)} · ${esc(x.category)}</small>
    <div class="row wrap">${B("booking:" + esc(x.id), "Buchung", "link")}${state.connections.paper ? `<button type="button" class="link" data-contact-doc="${esc(x.id)}">Rechnung zuordnen</button>` : ""}</div>
    ${state.connections.paper && contactDocument === x.id ? contactPicker(x) : ""}</div>`,
            )
            .join("")}</details>`
        : "") +
      (state.connections.paper
        ? ""
        : B("docs", "Paperless einrichten", "link")),
    "gap",
  );
}
function business() {
  const t = reserve();
  return (
    head("Nebengewerbe", periods(query)) +
    grid(
      block(
        kpi("Überschuss vor Rücklage", eur(t.net), "Gebuchte Zahlungen") +
          pair("Bankeingänge", eur(t.inc)) +
          pair("Betriebsausgaben", eur(t.out)) +
          B("bizdetail", "Alle Vorgänge →", "link gap"),
      ),
      block(
        `<form id="tax">${kpi("Steuerrücklage", eur(t.target), t.gap ? eur(t.gap) + " noch offen" : "Ziel abgedeckt")}<div class="form gap">${numeric("rate", "Annahme (%)", u.rate, 100, 0.5)}${numeric("held", "Reserviert (€)", u.held, 50000, 0.01)}</div>${actions(save("Übernehmen"))}</form>${noted("Eigene Planannahme auf positiven Überschuss. Keine Steuerberechnung.")}`,
        "mini",
      ),
    ) +
    actions(B("salary", "Privatentnahme berechnen"), B("invoices", "Umsatz und Kosten · Lexware Office")) +
    businessEvidence(t.rows) +
    businessPayments(t.rows) +
    grid(businessContacts(t.rows, true), businessContacts(t.rows, false)) +
    actions(
      B("plan", "Kaufkraft simulieren", "primary"),
      B("docs", "Dokumente ansehen", "link"),
    )
  );
}
function plannedWishes() {
  return u.wishes.filter((w) => !w.purchasedAt && w.price > 0);
}

function forecast() {
  const periods = times
    .filter(
      (t) =>
        t.length === 7 &&
        t < month(state.today) &&
        data.some((x) => x.budgetMonth === t),
    )
    .slice(0, 12);
  const budgets = periods
    .map((time) => money(totals({ ...empty, time }).net - reserve(time).target))
    .sort((a, b) => a - b);
  const monthly = !budgets.length
    ? 0
    : cautious
      ? budgets[Math.floor((budgets.length - 1) / 4)]
      : money(sum(budgets) / budgets.length);
  const r = reserve(empty.time);
  const initial = money(
    (u.liquid ?? 0) - u.buffer - Math.max(r.target, u.held),
  );
  return { count: budgets.length, ...purchasePath(initial, monthly, plannedWishes()) };
}
function purchasePath(initial, monthly, wishes) {
  let balance = initial,
    fees = 0,
    cursor = 0;
  const plain = [initial],
    series = [initial],
    purchases = [];
  for (let i = 1; i <= 12; i++) {
    balance = money(balance + monthly - fees);
    plain.push(money(initial + monthly * i));
    while (cursor < wishes.length) {
      const w = wishes[cursor];
      if (balance < money(w.price + w.fee)) break;
      balance = money(balance - w.price - w.fee);
      fees = money(fees + w.fee);
      purchases.push(i);
      cursor++;
    }
    series.push(balance);
  }
  return { initial, monthly, plain, series, purchases };
}
function scenarioSummary(f) {
  const low = Math.min(...f.series);
  const first = f.series.findIndex((n) => n < 0);
  return (
    `<div class="scenario">${[3, 6, 12].map((i) => `<div><small>Nach ${i} Monaten</small><strong>${eur(f.series[i])}</strong><small>${eur(money(f.plain[i] - f.series[i]))} für Wünsche</small></div>`).join("")}</div>` +
    (first < 0
      ? noted(
          "Niedrigster freier Betrag im Verlauf einschließlich Startwert und nach Rücklagen " +
            eur(low) +
            ".",
        )
      : noted(
          "Die freien Mittel reichen " +
            (first ? "ab " + future()[first - 1] : "bereits heute") +
            " nicht aus. Größte Lücke im Verlauf " +
            eur(-low) +
            ".",
        )) +
    (f.purchases.length
      ? noted(
          "Letzter finanzierter Wunsch bis " +
            future()[f.purchases.at(-1) - 1] +
            " · " +
            f.purchases.length +
            " von " +
            plannedWishes().length +
            " finanzierbar.",
        )
      : "")
  );
}

function wishImpact(f, k, months) {
  if (!f.count || u.liquid === null) return "";
  const m = f.purchases[k];
  const wishes = plannedWishes();
  const w = wishes[k];
  const without = purchasePath(
    f.initial,
    f.monthly,
    wishes.filter((_, i) => i !== k),
  );
  const next = wishes[k + 1];
  const when = (i) => (i ? months[i - 1] : "außerhalb der 12 Monate");
  const effects =
    next && without.purchases[k] !== f.purchases[k + 1]
      ? noted(
          "Nächster Wunsch „" +
            esc(next.name) +
            "“ mit diesem Kauf " +
            when(f.purchases[k + 1]) +
            ", ohne ihn " +
            when(without.purchases[k]) +
            ".",
        )
      : "";
  return `<details class="period-review"><summary>Kaufauswirkung</summary>${pair("Bei Einzelkauf heute frei", eur(money(f.initial - w.price - w.fee)))}${m ? pair("Kosten im Plan bis Monat 12", eur(money(w.price + (13 - m) * w.fee))) + pair("Im Kaufmonat nach allen Käufen frei", eur(f.series[m])) : noted("Dieser Wunsch wird im aktuellen Plan nicht gekauft.")}${pair("Nach 12 Monaten ohne diesen Wunsch frei", eur(without.series[12]))}${effects}</details>`;
}

app.addEventListener("input", (e) => {
  if (e.target.id !== "unexpected") return;
  const output = document.getElementById("stress-results");
  if (!e.target.validity.valid || !Number.isFinite(e.target.valueAsNumber)) {
    output.textContent = "Bitte gültigen Betrag eingeben.";
    return;
  }
  const f = forecast();
  output.innerHTML = scenarioSummary(
    purchasePath(
      money(f.initial - e.target.valueAsNumber),
      f.monthly,
      plannedWishes(),
    ),
  );
});

function future() {
  return months.map((_, i) => label(shift(month(state.today), i + 1)));
}
function plan() {
  const months = future();
  const f = forecast(),
    r = reserve(empty.time);
  return (
    head(
      "Prognose",
      `<div class="pillset">${B("optimistic", "Erwartet", !cautious ? "active" : "")}${B("cautious", "Vorsichtig", cautious ? "active" : "")}</div>`,
    ) +
    grid(
      block(
        u.liquid === null || f.count === 0
          ? "<h2>Grundlage fehlt</h2>" +
              noted(
                "Trage zuerst deine liquiden Mittel ein. Für die Simulation ist mindestens ein früherer Monat mit Buchungen nötig.",
              )
          : kpi(
              "Frei nach 12 Monaten",
              eur(f.series[12]),
              "Mit Wünschen · " + eur(f.plain[12]) + " ohne Käufe",
            ) +
              trend(
                f.series,
                ["Start", ...months],
                "Freie Mittel mit und ohne Wünsche",
                f.plain,
              ) +
              noted("Durchgezogen mit Käufen, gestrichelt ohne") +
              scenarioSummary(f) +
              `<details class="period-review"><summary>Unerwartete Ausgabe simulieren</summary>${numeric("unexpected", "Einmalige Ausgabe heute (€)", 0, 100000000, 0.01)}<div id="stress-results" aria-live="polite">${scenarioSummary(f)}</div>${noted("Dieser Test gilt nur für die Vorschau. Die Wunschliste darunter zeigt weiterhin den ursprünglichen Plan.")}</details>` +
              `<details class="gap"><summary>Monatswerte öffnen</summary>${months.map((m, i) => pair(m, eur(f.series[i + 1]))).join("")}</details>`,
      ),
      block(
        `<form id="bufferform" class="gap"><h3>Dein Spielraum</h3>${numeric("liquid", "Liquide Mittel inkl. Reserve (€)", u.liquid ?? "", 100000000, 0.01, -1e8)}${pair("Steuerrücklage", eur(Math.max(u.held, r.target)))}${numeric("buffer", "Puffer (€)", u.buffer, 100000)}${actions(save("Neu berechnen"))}</form>${pair("Heute frei", eur(f.initial))}${pair("Pro Monat", eur(f.monthly))}${noted((cautious ? "Unteres Viertel" : "Durchschnitt") + " aus " + f.count + " früheren Monaten mit Buchungen nach Rücklage. Datenlücken können das Ergebnis verzerren.")}${B("business", "Rücklage bearbeiten →", "link")}`,
        "mini",
      ),
    ) +
    block(
      `<div class="spread wrap"><div><h2>Geplante Käufe</h2><p class="hint">${plannedWishes().length} mit Preis in dieser Prognose</p></div>${B("wishes", "Wunschliste öffnen", "link")}</div>`,
      "gap",
    )
  );
}

function wishURL(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

function wishList() {
  const f = forecast();
  const months = future();
  const planned = plannedWishes();
  const rows = (bought) => u.wishes.map((w, index) => {
    if (Boolean(w.purchasedAt) !== bought) return "";
    const position = planned.indexOf(w);
    const month = f.purchases[position];
    const when = bought
      ? "Gekauft am " + contactDay(w.purchasedAt)
      : w.price == null
        ? "Preis offen"
        : !f.count || u.liquid === null
          ? "Noch offen"
          : month
            ? "Finanzierbar " + months[month - 1]
            : "Später als 12 Monate";
    const url = wishURL(w.url);
    return `<div class="wish-line">
      <div><h3>${esc(w.name)}</h3>
        <p class="hint">${w.price == null ? "" : eur(w.price) + " · "}${esc(when)}${!bought && w.due ? " · Ziel " + months[w.due - 1] : ""}</p>
        ${w.note ? `<p class="wish-note">${esc(w.note)}</p>` : ""}
        ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Produktseite öffnen</a>` : ""}
      </div>
      ${actions(
        !bought && position > 0 ? B("promote:" + index, "Vorziehen", "bare") : "",
        B("wish:" + index, "Bearbeiten", "bare"),
        B((bought ? "wish-reopen:" : "wish-bought:") + index, bought ? "Wieder öffnen" : "Als gekauft markieren", "link"),
      )}
      ${position >= 0 ? wishImpact(f, position, months) : ""}
    </div>`;
  }).join("");
  const purchased = rows(true);
  return head("Wunschliste", B("wishnew", "Wunsch hinzufügen", "primary")) +
    block(
      "<h2>Offene Wünsche</h2>" +
      (rows(false) || noted("Hier kannst du Kaufideen sammeln und später einen Preis ergänzen.")) +
      (planned.length ? actions(B("plan", "Auswirkung auf die Prognose", "link")) : ""),
      "wish-list",
    ) +
    (purchased ? block("<details><summary>Gekaufte Wünsche</summary>" + purchased + "</details>", "wish-list gap") : "");
}

function wishEditor() {
  const months = future();
  const w = u.wishes[wish] || { name: "", price: "", fee: 0, due: 6 };
  return (
    head(wish >= 0 ? "Wunsch bearbeiten" : "Wunsch hinzufügen", B("wishes", "Abbrechen", "bare")) +
    block(
      `<form id="wishform"><div class="form">
        ${input("wishname", "Name", w.name)}
        ${field("Kaufpreis in € (optional)", `<input type="number" id="price" inputmode="decimal" min="0.01" max="1000000" step="0.01" value="${w.price ?? ""}">`)}
        ${numeric("fee", "Folgekosten pro Monat (€)", w.fee, 100000, 0.01)}
        ${field("Wunschmonat", options("due", months, months[w.due - 1]))}
        ${field("Produktlink (optional)", `<input type="url" id="wishurl" maxlength="600" value="${esc(w.url || "")}" placeholder="https://…">`)}
        ${field("Notiz (optional)", `<input id="wishnote" maxlength="500" value="${esc(w.note || "")}">`)}
        </div>${actions(save("Wunsch speichern"), wish >= 0 ? B("wishdel", "Wunsch löschen", "bare") : "")}</form>`,
    )
  );
}
