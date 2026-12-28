const healthRules = {
  bunq: ["bunq-Abruf prüfen", "bunq", 24, "Stunden"],
  lexware: ["Lexware-Import prüfen", "invoices", 30, "Tage"],
  notion: ["Notion aktualisieren", "articles", 48, "Stunden"],
  category: ["Buchungen ohne Kategorie", "bookings", 10, "Anzahl"],
  payments: ["Kundenzahlungen ohne Zuordnung", "invoices", 7, "Tage"],
  proof: ["Gewerbeausgaben ohne Beleg", "business", 14, "Tage"],
  articles: [
    "Veröffentlichungen ohne eindeutige Rechnung",
    "articles",
    30,
    "Tage",
  ],
  tax: ["Steueraufgaben überfällig", "taxes"],
  firm: ["Kanzleiantwort ausstehend", "taxes"],
  quarter: ["Quartalscheck fehlt", "taxes"],
  deadline: ["Offene Steuerfrist rückt näher", "taxes", 7, "Tage"],
  invoice: ["Rechnung überfällig", "invoices", 30, "Tage"],
  reserve: ["Steuerrücklage reicht im Szenario nicht aus", "taxes"],
  fixed: ["Fixkosten steigen seit drei Monaten", "allocation"],
  draw: ["Gewerbeüberschuss unter geplanter Entnahme", "salary"],
  salary: ["Erwarteter Gehaltseingang fehlt", "salary", 3, "Tage Toleranz"],
  record: ["Neuer Höchststand im Vermögensverlauf", "wealth"],
};
const healthMoney = (n) => (n == null ? "–" : flowMoney(n));
const healthRatio = (a, b) => (b > 0 ? pct(money((100 * a) / b)) : "–");
function healthMonth(rows, period) {
  const m = {
    period,
    income: 0,
    expenses: 0,
    fixed: 0,
    salary: 0,
    revenue: 0,
    cost: 0,
    private: 0,
    count: 0,
  };
  for (const x of rows) {
    if (month(x.day) !== period) continue;
    m.count++;
    if (x.amount > 0) m.income += x.amount;
    else m.expenses -= x.amount;
    if (isPaycheck(x)) m.salary += x.amount;
    if (x.role === "Privat" && x.amount < 0) {
      m.private -= x.amount;
      if (allocationBucket(x) === "Fixkosten") m.fixed -= x.amount;
    }
    if (x.role === "Kunde" && x.amount > 0) m.revenue += x.amount;
    if (x.scope === "Gewerbe" && x.amount < 0) m.cost -= x.amount;
  }
  m.net = m.income - m.expenses;
  m.profit = m.revenue - m.cost;
  return m;
}
function healthInvoices() {
  const credits = new Map(
    data.filter((b) => b.amount > 0).map((b) => [b.id, b]),
  );
  let open = 0,
    late = 0,
    days = [];
  for (const b of u.invoices || []) {
    const p = invoiceProgress(b, credits, state.today);
    if (b.open !== 0) open += Math.min(p.rest, b.open ?? Infinity);
    if (p.overdue) late += Math.min(p.rest, b.open ?? Infinity);
    const paid = p.links
      .map((id) => credits.get(id)?.day)
      .filter(Boolean)
      .sort()
      .at(-1);
    if (!p.rest && paid >= b.day)
      days.push((Date.parse(paid) - Date.parse(b.day)) / 86400000);
  }
  return (
    pair("Offene Forderungen", flowMoney(open)) +
    pair("Davon überfällig", flowMoney(late)) +
    pair(
      "Ø bis zur vollständigen Zahlung",
      days.length ? Math.round(sum(days) / days.length) + " Tage" : "–",
    )
  );
}
function healthAlerts(r) {
  const messages = r.Alerts.map((key) => {
    const [title, go] = healthRules[key];
    const n = r.Quality[key];
    return B(
      go,
      `<span>${title}${n > 1 ? " · " + n : ""}</span>${icon("forward")}`,
      "health-note " + (key === "record" ? "positive" : ""),
    );
  }).join("");
  return (
    messages || noted("Keine aktiven Hinweise in den geprüften Bereichen.")
  );
}
function healthForm() {
  const pref = u.health || {};
  return `<details class="gap"><summary>Warnschwellen und Push</summary><form id="health-options">
 ${check("healthPush", "Neue Hinweise auf allen aktivierten Geräten melden", pref.push)}
 ${noted("Prüfung alle 15 Minuten. Zwischen 8 und 21 Uhr Berliner Zeit wird jede neu aktive Hinweisart einmal gemeldet. Die Nachricht enthält keine Beträge.")}
 ${B("push", "Push auf diesem Gerät einrichten", "link")}
 <div class="form gap">${numeric("healthDraw", "Geplante Privatentnahme (€ / Monat)", Number(pref.draw || 0) / 100, 10000000, 0.01)}
 ${Object.entries(healthRules)
   .map(([k, [title, , limit, unit]]) =>
     limit
       ? numeric(
           "limit-" + k,
           title + " · " + unit,
           Number(pref.limits?.[k] || limit),
           3650,
           1,
           1,
         )
       : "",
   )
   .join("")}</div>
 ${noted("0 € deaktiviert den Entnahmevergleich. Für Veröffentlichungen zählt der erste beobachtete Status. Bei Kategorien gilt die Warnung oberhalb der angegebenen Anzahl.")}
 ${actions(save("Warnungen speichern"))}</form></details>`;
}
function saveHealth() {
  const limits = {};
  for (const [key, rule] of Object.entries(healthRules))
    if (rule[2]) limits[key] = num("limit-" + key);
  u.health = {
    push: checked("healthPush"),
    draw: Math.round(num("healthDraw") * 100),
    limits,
  };
  toast = "Warnungen gespeichert";
}
function healthTax(t) {
  if (!t) return noted("Für das aktuelle Jahr fehlt noch ein Steuerszenario.");
  const required =
    t.Balance == null ? null : Math.max(t.Balance, 0) + t.Pending;
  return (
    pair("Einkommensteuer im Szenario", healthMoney(t.Annual)) +
    pair("Offene Vorauszahlungen", healthMoney(t.Pending)) +
    pair("Rücklage", healthMoney(t.Reserve)) +
    pair(
      "Deckung",
      t.Reserve == null ? "–" : healthRatio(Math.max(0, t.Reserve), required),
    ) +
    pair("Lücke", healthMoney(t.Gap)) +
    noted(
      "Schätzung aus dem Steuercheck. Fehlende Angaben oder veraltete Salden bleiben offen.",
    )
  );
}
async function mountHealth() {
  const slot = document.getElementById("health-signals");
  if (!slot) return;
  try {
    const r = await api("health-report");
    if (!slot.isConnected) return;
    if (r.UID !== state.uid) throw Error("Profil gewechselt");
    if (page === "home") {
      slot.innerHTML = B(
        "health",
        `${icon("health")} Finanzcheck${r.Alerts.length ? " · " + r.Alerts.length + " Hinweise" : ""} ${icon("forward")}`,
        "health-jump",
      );
      return;
    }
    slot.innerHTML = healthAlerts(r);
    document.getElementById("health-tax").innerHTML = healthTax(r.Tax);
    document.getElementById("health-quality").innerHTML =
      Object.entries(r.Quality)
        .map(([k, n]) =>
          pair(
            healthRules[k][0],
            Object.hasOwn(r.Last, k)
              ? r.Last[k]
                ? new Date(r.Last[k] * 1000).toLocaleString("de-DE", {
                    dateStyle: "short",
                    timeStyle: "short",
                    timeZone: "Europe/Berlin",
                  })
                : "unbekannt"
              : String(n),
          ),
        )
        .join("") || noted("Noch keine Datenquellen für die Prüfung.");
  } catch {
    if (slot.isConnected)
      slot.innerHTML =
        noted("Aktuelle Hinweise nicht verfügbar.") +
        B("health", "Finanzcheck öffnen", "link");
  }
}
function health() {
  const current = month(state.today);
  const history = wealthSeries(current, empty, 12),
    last = history.at(-1),
    prev = history.at(-2);
  const months = Array.from({ length: 12 }, (_, i) =>
    healthMonth(data, shift(current, i - 12)),
  );
  const m = months.at(-1),
    recent = months.slice(-3);
  const delta = prev ? money(last.own - prev.own) : null;
  const header = last
    ? `<div class="health-split"><div><small>Eigenes Vermögen</small><strong>${eur(last.own)}</strong></div><div><small>Fremdgeld</small><b>${eur(last.foreign)}</b></div></div>
 ${last.own >= 0 && last.foreign >= 0 && last.gross > 0 ? `<div class="health-bar"><i style="width:${(100 * last.own) / last.gross}%"></i></div>` : ""}
 ${pair("Gesamt inkl. manueller Werte", eur(last.gross))}
 ${delta == null ? "" : pair("Zum Vormonat", eur(delta))}
 ${
   history.length > 1
     ? trend(
         history.map((v) => v.own),
         history.map((v) => v.period),
         "Eigener Anteil in Euro",
       )
     : ""
 }
 ${last.older || last.missing ? noted(last.older + " ältere Stände · " + last.missing + " ohne bekannten Saldo") : ""}`
    : noted("Für den Verlauf fehlen noch Kontostände.");
  const draw = drawScenario(data, state.today, u.ownerDraw);
  const monthly = recent.every((x) => x.count)
    ? sum(recent.map((x) => x.private)) / 3
    : null;
  const free =
    u.liquid == null
      ? null
      : Math.max(
          0,
          money(
            u.liquid - u.buffer - Math.max(reserve(current).target, u.held),
          ),
        );
  const latest = salaryHistory(data).at(-1);
  const p = u.portfolio || {},
    trades = p.trades || [],
    portfolio = combinedTotals(p);
  const perf = trades.length
    ? portfolioPerformance(trades, currentMarkets(), state.today)
    : null;
  const deposit = sum(
    trades
      .filter(
        (x) =>
          x.date <= state.today &&
          [
            "CUSTOMER_INBOUND",
            "CUSTOMER_INPAYMENT",
            "CUSTOMER_INPAYMENT_REVERSAL",
            "TRANSFER_INSTANT_INBOUND",
            "TRANSFER_INSTANT_OUTBOUND",
          ].includes(x.kind),
      )
      .map((x) => x.amount + x.fee + x.tax),
  );
  const section = (title, body, go, link) =>
    block("<h2>" + title + "</h2>" + body + B(go, link, "link gap"));
  return (
    head("Finanzcheck", B("push", "Mitteilungen", "link")) +
    `<div class="health-page">` +
    grid(
      block(header + B("wealth", "Vermögen im Detail", "link"), "health-hero"),
      block(
        `<h2>Deine Hinweise</h2><div id="health-signals" role="status">Prüfung läuft …</div>${healthForm()}<details><summary>Datenqualität und letzte Abrufe</summary><div id="health-quality">Noch keine Prüfdaten.</div></details>`,
      ),
    ) +
    `<h2>Letzter voller Monat · ${label(m.period)}</h2>` +
    grid(
      section(
        "Geldfluss",
        m.count
          ? pair("Gehalt", flowMoney(m.salary)) +
              pair("Einnahmen", flowMoney(m.income)) +
              pair("Ausgaben", flowMoney(m.expenses)) +
              pair("Überschuss", flowMoney(m.net)) +
              pair("Sparquote", healthRatio(m.net, m.income)) +
              pair(
                "Private Fixkosten / Einnahmen",
                healthRatio(m.fixed, m.income),
              ) +
              pair("Gehaltsanteil", healthRatio(m.salary, m.income))
          : noted("Keine Buchungen in diesem Monat."),
        "salary",
        "Gehaltsentwicklung",
      ),
      section(
        "Nebengewerbe",
        (m.count
          ? pair("Kundenzahlungen", flowMoney(m.revenue)) +
            pair("Überschuss vor Rücklage", flowMoney(m.profit)) +
            pair("Marge", healthRatio(m.profit, m.revenue)) +
            pair(
              "Anteil an privaten Ausgaben",
              healthRatio(m.profit, m.private),
            )
          : "") +
          pair("Mögliche Entnahme heute", healthMoney(draw.amount)) +
          noted(
            "Überschuss nach Bankdatum, vor Steuern. Für den Entnahmevorschlag Liquidität bestätigen.",
          ),
        "salary",
        "Entnahme berechnen",
      ),
    ) +
    block(
      `<details><summary>Zwölf Monate im Vergleich</summary>${months
        .slice()
        .reverse()
        .map(
          (v) =>
            `<details><summary>${label(v.period)} · ${v.count ? flowMoney(v.net) : "keine Buchungen"}</summary>${v.count ? pair("Gehalt", flowMoney(v.salary)) + pair("Gewerbeüberschuss", flowMoney(v.profit)) + pair("Fixkosten", flowMoney(v.fixed)) + pair("Sparquote", healthRatio(v.net, v.income)) : ""}</details>`,
        )
        .join("")}</details>`,
    ) +
    "<h2>Aktueller Stand</h2>" +
    grid(
      section(
        "Liquidität",
        pair("Frei laut Planung", free == null ? "–" : eur(free)) +
          pair(
            "Reichweite ohne Einnahmen",
            free != null && monthly > 0
              ? money((free * 100) / monthly).toLocaleString("de-DE") +
                  " Monate"
              : "–",
          ) +
          pair("Letzter Gehaltseingang", latest ? label(latest.period) : "–") +
          noted(
            "Liquide Mittel abzüglich Puffer und Steuerrücklage, geteilt durch die privaten Ausgaben der letzten drei vollen Monate im Schnitt. Weiteres Fremdgeld vor Eingabe abziehen.",
          ),
        "plan",
        "Planung prüfen",
      ),
      section(
        "Steuerdeckung",
        '<div id="health-tax">Noch keine Prüfdaten.</div>',
        "taxes",
        "Steuercheck öffnen",
      ),
    ) +
    grid(
      section(
        "Rechnungen",
        u.invoices?.length
          ? healthInvoices()
          : noted("Noch keine Ausgangsrechnungen."),
        "invoices",
        "Rechnungen abgleichen",
      ),
      section(
        "Depot",
        portfolio.allocation.length || trades.length
          ? pair(
              "Bewertete Positionen",
              portfolio.allocation.length ? eur(portfolio.value) : "–",
            ) +
              pair(
                "Einzahlungen netto · Import",
                trades.length ? eur(deposit) : "–",
              ) +
              pair(
                "Wertentwicklung · Import",
                perf?.change != null ? eur(perf.change) : "–",
              ) +
              noted(
                "Nur verfügbare Kurse. Für aktuelle Bewertungen das Depot öffnen. Das Depot wird hier separat gezeigt.",
              )
          : noted("Noch keine Positionen erfasst."),
        "invest",
        "Depot öffnen",
      ),
    ) +
    "</div>"
  );
}
