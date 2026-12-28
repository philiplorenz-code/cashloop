let compareFund = "";
let marketState = null,
  marketTimer,
  marketTab = "overview",
  marketSelected = "",
  marketSort = "value",
  marketMetric = "value";
const marketMenu = [
  ["overview", "Verlauf"],
  ["assets", "Positionen"],
  ["mix", "Struktur"],
  ["income", "Erträge"],
  ["entries", "Import & Pflege"],
  ["plan", "Rechner"],
];
function currentMarkets() {
  return !u.portfolio?.offline && marketState?.uid === state.uid
    ? marketState.quotes
    : {};
}
function marketShell(content) {
  const tabs = marketMenu
    .map(([k, n]) =>
      B("market-tab:" + k, n, marketTab === k ? "primary" : "bare"),
    )
    .join("");
  return (
    head("Depot") +
    `<div class="investment"><div class="market-tabs" role="group" aria-label="Depotbereiche">${tabs}</div><div id="market-live">${content}</div></div>`
  );
}
const marketSigned = (n) =>
  Number.isFinite(n) ? (n > 0 ? "+" : "") + pct(n) : "–";
const marketValue = (n) => (Number.isFinite(n) ? eur(n) : "–");
function marketBars(list, formatter = pct) {
  const max = Math.max(1, ...list.map((x) => Math.abs(x[1])));
  return (
    list
      .map(
        ([name, v]) =>
          `<div class="market-bar">${pair(esc(name), formatter(v))}<div class="rail"><i style="width:${(Math.abs(v) * 100) / max}%;background:${v < 0 ? "#ba4662" : "#7057db"}"></i></div></div>`,
      )
      .join("") || noted("Noch keine Daten.")
  );
}
function marketHistory(rows, p) {
  const flows = new Map();
  for (const x of rows) {
    if (["BUY", "IPO_SUBSCRIPTION", "SELL"].includes(x.kind))
      flows.set(x.date, (flows.get(x.date) || 0) - x.amount - x.fee - x.tax);
  }
  let v = 0;
  const purchases = [...flows]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, x]) => ({ date, value: (v += x) }));
  const complete = p.values.some((x) => x.value != null);
  const choices = [
    ["value", "Depotwert"],
    ["returns", "Rendite"],
    ["purchases", "Kaufvolumen"],
  ];
  if (p.gap || p.covered < p.count) choices.push(["partial", "Teilwerte"]);
  const key =
    marketMetric === "partial" && choices.length === 3 ? "value" : marketMetric;
  let series =
    {
      value: p.values,
      partial: p.coveredValues,
      returns: p.returns,
      purchases,
    }[key] || [];
  const funds = p.assets.filter(
    (h) =>
      h.asset === "FUND" &&
      h.series.length &&
      series.length &&
      h.series[0].date <= series[0].date,
  );
  let reference = "",
    picker = "";
  if (key === "returns" && funds.length) {
    const fund = funds.find((h) => h.symbol === compareFund);
    picker = field(
      "Vergleich mit Fonds aus deinem Depot",
      `<select id="compare-fund"><option value="">Kein Vergleich</option>${funds.map((h) => `<option value="${esc(h.symbol)}" ${h === fund ? "selected" : ""}>${esc(h.name + " · " + h.symbol)}</option>`).join("")}</select>`,
    );
    if (fund) {
      let cursor = 0,
        base = null;
      reference = fund.name;
      series = series.map((x) => {
        while (fund.series[cursor + 1]?.date <= x.date) cursor++;
        const q = fund.series[cursor];
        const fresh = Date.parse(x.date) - Date.parse(q.date) <= 7 * 86400000;
        if (base === null) base = fresh ? q.value : 0;
        return {
          ...x,
          benchmark: fresh && base ? 100 * (q.value / base - 1) : null,
        };
      });
      picker += noted(
        "Die gestrichelte Linie zeigt nur die Kursänderung des Fonds, ohne ausgezahlte Ausschüttungen. Beide Linien starten am Beginn des gewählten Zeitraums bei 0 %.",
      );
    }
  }
  const notes = {
    value:
      "Wert der Wertpapiere und Kryptowährungen ohne Verrechnungskonto. Lücken markieren fehlende Kurse.",
    partial:
      "Nur jeweils bewertbare Positionen. Wechselnde Abdeckung kann Sprünge verursachen.",
    returns:
      "Zeitgewichtete Rendite inklusive Netto-Ausschüttungen. Käufe und Einlieferungen zählen als Zuflüsse, Verkäufe als Abflüsse. Ohne Guthabenzinsen.",
    purchases:
      "Kumulierte Käufe und IPO-Zahlungen abzüglich Verkaufserlösen, inklusive Gebühren und Steuern. Überträge fehlen in dieser Summe.",
  };
  const titled =
    key === "returns"
      ? "Zeitgewichtete Rendite"
      : key === "purchases"
        ? "Netto-Kaufvolumen"
        : key === "partial"
          ? "Bewerteter Teilbestand"
          : "Depotwert";
  return block(
    `<div class="market-tabs">${choices.map(([k, n]) => B("market-metric:" + k, n, k === key ? "primary" : "bare")).join("")}</div>` +
      (series.some((x) => x.value != null)
        ? marketChart(
            series,
            titled,
            key === "returns" ? "percent" : "eur",
            reference,
          ) + picker
        : noted("Für diese Kurve fehlen durchgängige Kurse.") +
          (key === "value" &&
          !complete &&
          p.coveredValues?.some((x) => x.value != null)
            ? B("market-metric:partial", "Teilwerte anzeigen")
            : B("market-metric:purchases", "Kaufvolumen anzeigen"))) +
      noted(
        notes[key] +
          (p.bridges.length
            ? " Historie vor ISIN-Wechsel aus dem bestätigten Splitverhältnis und der Kursreihe des Nachfolgers zurückgerechnet."
            : ""),
      ),
    "gap",
  );
}
function marketOverview(rows, p) {
  const complete = p.covered === p.count && p.count > 0;
  const period = p.from
    ? "Seit " + contactDay(p.from)
    : "Keine lückenlose Periode";
  const total = complete ? "Depotwert" : "Teilwert";
  return (
    `<div class="market-kpis">${block(kpi(total, p.covered ? eur(p.value) : "–", p.covered + " von " + p.count + " Positionen bewertet"), "portfolio-total")}${block(kpi("Wertänderung", marketValue(p.change), period))}${block(kpi("Rendite", marketSigned(p.returnPct), period))}</div>` +
    marketHistory(rows, p) +
    grid(
      block(
        "<h2>Größte Positionen</h2>" +
          marketRows(
            p.assets
              .filter((h) => h.value != null)
              .sort((a, b) => b.value - a.value)
              .slice(0, 5),
          ) +
          B("market-tab:assets", "Alle Positionen →", "link"),
      ),
      block(
        "<h2>Im Blick</h2>" +
          pair("Ausschüttungen netto", eur(p.dividends)) +
          pair("Ohne aktuellen Kurs", p.count - p.covered) +
          (p.covered
            ? pair(
                "Drei größte Positionen",
                pct(
                  sum(
                    p.assets
                      .map((a) => a.weight || 0)
                      .sort((a, b) => b - a)
                      .slice(0, 3),
                  ),
                ),
              )
            : "") +
          noted(
            "Gewichte beziehen sich auf den bewerteten Teil. Der letzte Import endet am " +
              contactDay(rows.at(-1).date) +
              ". Spätere Käufe und Verkäufe bitte nachtragen.",
          ) +
          B("market-tab:mix", "Überschneidungen prüfen →", "link"),
      ),
    )
  );
}
function marketRows(assets, sort = "dayPct") {
  return (
    assets
      .map((h) =>
        B(
          "market-item:" + encodeURIComponent(h.symbol),
          `<span>${esc(h.name)}<small>${esc(h.symbol)} · ${tradeQty(h.units)} Stück</small></span><strong>${marketValue(h.value)}<small>${sort === "yearPct" ? marketSigned(h.yearPct) + " · 12 Mon." : marketSigned(h.dayPct) + " · Tag"}</small></strong>`,
          "ledger-line",
        ),
      )
      .join("") || noted("Keine bewerteten Positionen.")
  );
}
function marketDetail(h, q, rows) {
  const events = rows.filter((x) => x.symbol === h.symbol);
  const facts = [
    ["ISIN / Symbol", h.symbol],
    ["Handelssymbol", q.ticker],
    ["Handelsplatz", q.exchange],
    ["Kategorie", q.type || h.asset],
    ["Sitz", q.country],
    ["Branche", q.industry || q.sector],
    ["Anbieter", q.issuer],
    ["Index", q.index],
    ["Fokus", q.focus],
    ["Ertragsverwendung", q.distribution],
    ["Replikation", q.replication],
    ["Laufende Kosten", q.ter > 0 ? pct(q.ter) : ""],
    ["Quelle", q.source],
  ];
  const maps = [
    ["Größte Bestandteile", q.holdings],
    ["Länder", q.countries],
    ["Sektoren", q.sectors],
  ];
  const cost = tradeSummary(rows, u.portfolio.quotes).positions.find(
    (x) => x.symbol === h.symbol,
  )?.cost;
  return (
    actions(B("market-tab:assets", "← Positionen", "link")) +
    block(
      "<h2>" +
        esc(h.name) +
        "</h2>" +
        noted(esc(q.name || h.symbol)) +
        (h.series?.length
          ? marketChart(h.series, "Kurs je Stück")
          : noted("Keine Kurshistorie verfügbar.")),
      "gap",
    ) +
    grid(
      block(
        kpi(
          "Positionswert",
          marketValue(h.value),
          tradeQty(h.units) + " Stück",
        ) +
          pair(
            "Kurs" + (h.asOf ? " · " + contactDay(h.asOf) : ""),
            marketValue(h.price),
          ) +
          pair("Tag", marketSigned(h.dayPct)) +
          pair("12 Monate", marketSigned(h.yearPct)) +
          pair("Einstand", marketValue(cost)) +
          (cost != null && h.value != null
            ? pair("Buchgewinn / Verlust", eur(h.value - cost))
            : "") +
          pair("Netto-Ausschüttungen", eur(h.dividends || 0)) +
          B("market-tab:entries", "Einstand und Kurse pflegen", "link"),
      ),
      block(
        "<h2>Stammdaten</h2>" +
          facts
            .filter((x) => x[1])
            .map(([k, v]) => pair(k, esc(v)))
            .join(""),
      ),
    ) +
    maps
      .filter(([, m]) => m && Object.keys(m).length)
      .map(([k, m]) =>
        block(
          "<h2>" +
            k +
            "</h2>" +
            marketBars(
              Object.entries(m)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 10),
            ),
          "gap",
        ),
      )
      .join("") +
    block(
      "<h2>Deine Vorgänge</h2>" +
        events
          .reverse()
          .map((x) =>
            pair(
              esc(tradeKinds[x.kind]) +
                " · " +
                contactDay(x.date) +
                (x.units && tradeChanges.includes(x.kind)
                  ? "<small>" + tradeQty(x.units) + " Stück</small>"
                  : ""),
              eur(x.amount + x.fee + x.tax),
            ),
          )
          .join(""),
      "gap",
    )
  );
}
function marketMix(p, quotes) {
  if (!p.value) return block(noted("Für die Gewichtung fehlen Kurse."), "gap");
  const classes = new Map(),
    funds = new Map();
  let fees = 0,
    feeValue = 0;
  for (const h of p.assets) {
    if (!h.value) continue;
    const q = quotes[h.symbol] || {};
    const group =
      { FUND: "Fonds / ETF", STOCK: "Aktien", CRYPTO: "Krypto" }[h.asset] ||
      "Sonstige";
    classes.set(group, (classes.get(group) || 0) + h.weight);
    if (q.ter > 0) {
      fees += (h.value * q.ter) / 100;
      feeValue += h.value;
    }
    const parts = h.asset === "STOCK" ? { [h.name]: 100 } : q.holdings || {};
    for (const [name, weight] of Object.entries(parts)) {
      const key = name.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (!key || !Number.isFinite(weight) || weight <= 0) continue;
      const v = funds.get(key) || { name, weight: 0, titles: new Set() };
      v.titles.add(h.symbol);
      v.weight += (h.weight * weight) / 100;
      funds.set(key, v);
    }
  }
  const sorted = (m) => [...m].sort((a, b) => b[1] - a[1]);
  const overlaps = [...funds.values()]
    .filter((x) => x.titles.size > 1)
    .sort((a, b) => b.weight - a.weight);
  const breakdown = (field, title) => {
    const m = new Map();
    for (const h of p.assets) {
      const q = quotes[h.symbol] || {},
        v = field === "countries" ? q.country : q.sector;
      const parts = q[field] || (v && h.asset === "STOCK" ? { [v]: 100 } : {});
      for (const [k, n] of Object.entries(parts))
        if (Number.isFinite(n) && n > 0)
          m.set(k, (m.get(k) || 0) + (n * h.weight) / 100);
    }
    return block(
      "<h2>" +
        title +
        "</h2>" +
        marketBars(sorted(m).slice(0, 10)) +
        noted("Bekannter Anteil · " + pct(sum([...m.values()]))),
    );
  };
  return (
    grid(
      block(
        "<h2>Anlageklassen</h2>" +
          marketBars(sorted(classes)) +
          pair("Produktkosten pro Jahr", feeValue ? eur(fees) : "–") +
          noted(
            "Schätzung nur für Positionen mit ausgewiesener Kostenquote (" +
              pct((feeValue * 100) / p.value) +
              " des bewerteten Bestands).",
          ),
      ),
      block(
        "<h2>Gewichtung</h2>" +
          marketBars(
            sorted(
              p.assets.filter((h) => h.weight).map((h) => [h.name, h.weight]),
            ).slice(0, 8),
          ),
      ),
    ) +
    grid(breakdown("countries", "Länder"), breakdown("sectors", "Sektoren")) +
    block(
      "<h2>Mögliche Überschneidungen</h2>" +
        noted(
          "Abgleich nach Namen in verfügbaren Fondsbestandteilen und Einzelaktien. Unterschiedliche Schreibweisen und fehlende Positionen können das Ergebnis verzerren.",
        ) +
        overlaps
          .map((v) =>
            pair(
              esc(v.name) +
                "<small>" +
                esc([...v.titles].join(" · ")) +
                "</small>",
              pct(v.weight),
            ),
          )
          .join("") +
        (overlaps.length
          ? ""
          : noted("Keine Übereinstimmungen in den verfügbaren Daten.")),
      "gap",
    )
  );
}
function marketIncome(rows) {
  const divs = rows
    .filter((x) => x.kind === "DIVIDEND")
    .map((x) => ({
      date: x.date,
      name: x.name,
      amount: x.amount + x.tax + x.fee,
      trade: true,
    }));
  const byMonth = new Map(),
    byTitle = new Map();
  for (const d of divs) {
    const m = month(d.date);
    byMonth.set(m, (byMonth.get(m) || 0) + d.amount);
    byTitle.set(d.name, (byTitle.get(d.name) || 0) + d.amount);
  }
  return (
    grid(
      block(
        "<h2>Netto nach Monat</h2>" +
          marketBars(
            [...byMonth]
              .sort(([a], [b]) => b.localeCompare(a))
              .slice(0, 12)
              .map(([m, n]) => [label(m), n]),
            eur,
          ),
      ),
      block(
        "<h2>Nach Wertpapier</h2>" +
          marketBars(
            [...byTitle].sort((a, b) => b[1] - a[1]),
            eur,
          ),
      ),
    ) + investDividends([...(u.portfolio.dividends || []), ...divs])
  );
}
function marketBody() {
  const p = u.portfolio,
    rows = p.trades,
    quotes = currentMarkets();
  const m = marketState?.uid === state.uid ? marketState : null;
  const performance = portfolioPerformance(rows, quotes, state.today);
  const active = performance.assets.find((h) => h.symbol === marketSelected);
  const status = p.offline
    ? "Kursabruf deaktiviert"
    : m?.error
      ? "Abruf fehlgeschlagen"
      : !m
        ? "Kurse werden geladen …"
        : m.pending
          ? "Kurse werden aktualisiert · " + m.pending + " ausstehend"
          : performance.asOf
            ? "Ältester berücksichtigter Kurs · " + contactDay(performance.asOf)
            : "Keine aktuellen Kurse";
  const controls = `<div class="spread wrap gap"><small role="status">${status}</small>${!p.offline ? B("market-refresh", "Aktualisieren", "link") : ""}</div>`;
  const settings = `<details><summary>Datenquellen & Abdeckung</summary>${noted("Cashloop fragt bei justETF und Yahoo Finance nur öffentliche Wertpapierkennungen und Wechselkurse ab. Kurse in Euro, zeitverzögert, ohne Gewähr. Abruf alle sechs Stunden, manuell frühestens nach fünf Minuten. Maximal 100 Kennungen. Diese Auswertung zeigt das Trade-Republic-Depot. Manuelle Bewertungen stehen unter Import & Pflege.")}${m?.failed?.length ? noted("Abruf fehlgeschlagen · " + esc(m.failed.join(", ")) + " · vorhandene Kurse bleiben erhalten.") : ""}${B("market-offline", p.offline ? "Abruf aktivieren" : "Abruf deaktivieren")}</details>`;
  let html;
  if (active) html = marketDetail(active, quotes[active.symbol] || {}, rows);
  else if (marketTab === "assets") {
    const assets = [...performance.assets].sort((a, b) =>
      marketSort === "name"
        ? a.name.localeCompare(b.name, "de")
        : (b[marketSort] ?? -Infinity) - (a[marketSort] ?? -Infinity),
    );
    html = block(
      actions(
        ...[
          ["value", "Wert"],
          ["dayPct", "Tag"],
          ["yearPct", "12 Monate"],
          ["name", "Name"],
        ].map(([k, n]) =>
          B("market-sort:" + k, n, k === marketSort ? "primary" : "bare"),
        ),
      ) + marketRows(assets, marketSort),
      "gap",
    );
  } else if (marketTab === "mix") html = marketMix(performance, quotes);
  else html = marketOverview(rows, performance);
  return controls + html + settings;
}
function mountMarkets(manual = false) {
  clearTimeout(marketTimer);
  const slot = document.getElementById("market-live");
  if (
    !slot ||
    !u.portfolio?.trades?.length ||
    u.portfolio.offline ||
    ["entries", "income", "plan"].includes(marketTab)
  )
    return;
  const uid = state.uid;
  if (
    !manual &&
    marketState?.uid === uid &&
    !marketState.pending &&
    Date.now() - marketState.loaded < 300000
  )
    return;
  async function poll() {
    if (!slot.isConnected || state.uid !== uid) return;
    try {
      const result = await api(
        "market",
        manual ? {} : undefined,
        AbortSignal.timeout(20000),
      );
      if (!slot.isConnected || result.uid !== uid) return;
      manual = false;
      const changed =
        marketState?.updated !== result.updated ||
        marketState?.pending !== result.pending ||
        marketState?.error ||
        marketState?.uid !== uid;
      marketState = { ...result, loaded: Date.now() };
      if (changed && !slot.querySelector("details[open]"))
        slot.innerHTML = marketBody();
      if (result.pending) marketTimer = setTimeout(poll, 5000);
    } catch {
      if (slot.isConnected) {
        marketState = { uid, error: true, quotes: currentMarkets() };
        slot.innerHTML = marketBody();
      }
    }
  }
  poll();
}

app.addEventListener("change", (e) => {
  if (e.target.id === "compare-fund") {
    compareFund = e.target.value;
    render();
  }
});
