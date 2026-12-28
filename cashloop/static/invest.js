let investRate = null;
const investTypes = ["ETF", "Aktie", "Cash", "Fonds", "Anleihe", "Sonstiges"];
const investColumns = [
  "name",
  "type",
  "isin",
  "units",
  "cost",
  "price",
  "rate",
  "fee",
  "region",
  "sector",
  "holdings",
];
const investHeader =
  "Name;Typ;ISIN;Stück;Einstand;Kurs;Sparrate;Kosten;Region;Branche;Enthaltene Titel";
function investPosition(raw) {
  const p = Object.fromEntries(
    investColumns.map((key) => [key, String(raw[key] ?? "").trim()]),
  );
  if (
    !p.name ||
    !investTypes.includes(p.type) ||
    Object.values(p).some((x) => x.length > 180)
  )
    throw Error("Bitte Name, Typ und Feldlängen prüfen.");
  p.isin = p.isin.toUpperCase();
  if (p.isin && !/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(p.isin))
    throw Error("Die ISIN muss zwölf Stellen haben.");
  for (const key of ["units", "cost", "price", "rate", "fee"]) {
    const v = p[key] || (["fee", "rate"].includes(key) ? "0" : "");
    const n = Number(v.replace(",", "."));
    if (
      !/^\d+(?:[.,]\d{1,10})?$/.test(v) ||
      n > (key === "fee" ? 100 : 1e9) ||
      (key === "units" && !n)
    )
      throw Error(
        "Bitte Stückzahl, Preise, Kosten und Rate ohne Tausendertrennzeichen prüfen.",
      );
    p[key] = n;
  }
  return p;
}
function investCSV(text, positions) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  if (header !== investHeader || !lines.length || lines.length > 500)
    throw Error(
      "Bitte die Kopfzeile der Vorlage und 1 bis 500 Positionen verwenden.",
    );
  const seen = new Set(positions.map(investKey));
  return lines.map((line, i) => {
    try {
      const cols = line.split(";");
      if (cols.length !== investColumns.length)
        throw Error("Falsche Spaltenzahl.");
      const p = investPosition(
        Object.fromEntries(investColumns.map((k, j) => [k, cols[j]])),
      );
      if (seen.has(investKey(p)))
        throw Error("Diese Position existiert schon.");
      seen.add(investKey(p));
      return p;
    } catch (e) {
      throw Error(`Zeile ${i + 2} – ${e.message}`);
    }
  });
}
function investKey(p) {
  return p.isin || p.name.toLowerCase();
}
function investTotals(rows) {
  const total = (key) => sum(rows.map((p) => p.units * p[key]));
  const value = total("price"),
    cost = total("cost"),
    fees = sum(rows.map((p) => (p.units * p.price * p.fee) / 100));
  return {
    value,
    cost,
    fees,
    rate: sum(rows.map((p) => p.rate)),
    fee: value ? (fees * 100) / value : 0,
  };
}
function investProjection(s) {
  const growth = ((1 + s.returnPct / 100) * (1 - s.fee / 100)) ** (1 / 12);
  let balance = s.start + s.extra,
    paid = balance,
    withdrawn = 0,
    unpaid = 0,
    rate = s.rate;
  const target = (Math.max(0, s.needs - s.income) * 1200) / s.draw;
  const series = [balance],
    deposits = [paid];
  let hit = balance >= target ? 0 : null;
  for (let i = 1; i <= s.years * 12; i++) {
    balance = balance * growth + rate;
    paid += rate;
    const taken = Math.min(balance, s.withdraw);
    withdrawn += taken;
    unpaid += s.withdraw - taken;
    balance -= taken;
    const net =
      balance - (Math.max(0, balance + withdrawn - paid) * s.tax) / 100;
    const real = Math.max(0, net) / (1 + s.inflation / 100) ** (i / 12);
    if (hit === null && real >= target) hit = i;
    if (i % 12 === 0) {
      series.push(balance);
      deposits.push(paid - withdrawn);
      rate *= 1 + s.increase / 100;
    }
  }
  const gain = balance + withdrawn - paid,
    tax = (Math.max(0, gain) * s.tax) / 100;
  return {
    balance,
    gain,
    paid,
    withdrawn,
    unpaid,
    tax,
    real: Math.max(0, balance - tax) / (1 + s.inflation / 100) ** s.years,
    hit,
    target,
    series,
    deposits,
  };
}
function investResults(s) {
  if (!Number.isInteger(s.years) || s.years < 1 || s.years > 80)
    return noted("Wähle einen Zeitraum zwischen 1 und 80 Jahren.");
  const r = investProjection(s),
    start = s.start + s.extra;
  const points = r.series
    .map((_, i) => i)
    .filter((i) => i === s.years || i % Math.ceil(s.years / 8) === 0);
  const monthly = (r.real * s.draw) / 1200;
  const reached =
    r.hit === null
      ? "Im Zeitraum nicht erreicht"
      : r.hit === 0
        ? "Heute"
        : `Nach ${Math.floor(r.hit / 12)} J. ${r.hit % 12} Mon.`;
  return (
    kpi(
      `Nach ${s.years} ${s.years === 1 ? "Jahr" : "Jahren"}`,
      eur(r.balance),
      "Vor Steuern · gestrichelt siehst du die Nettoeinzahlungen",
    ) +
    trend(
      points.map((i) => r.series[i]),
      points.map((i) => "J" + i),
      "Depotwert und Nettoeinzahlungen",
      points.map((i) => r.deposits[i]),
    ) +
    pair("Start und Einzahlungen", eur(r.paid)) +
    pair("Entnommen", eur(r.withdrawn)) +
    pair("Ertrag nach Kosten", eur(r.gain)) +
    pair("Modellsteuer", eur(r.tax)) +
    pair("Kaufkraft nach Steuer", eur(r.real)) +
    "<details><summary>Wie wirkt sich die Rendite aus?</summary>" +
    noted(
      "Kaufkraft am Ende bei gleicher Sparrate und unterschiedlichen jährlichen Renditen. Die Bandbreite ist beispielhaft.",
    ) +
    bars(
      [-2, 0, 2]
        .map((delta) => s.returnPct + delta)
        .filter((v) => v >= -100 && v <= 50)
        .map((returnPct) => [
          pct(returnPct),
          investProjection({ ...s, returnPct }).real,
        ]),
    ) +
    "</details>" +
    (r.unpaid > 0.005
      ? noted(
          `Für deine geplanten Entnahmen fehlen insgesamt ${eur(r.unpaid)}.`,
        )
      : "") +
    (r.tax > r.balance
      ? noted(
          "Die Modellsteuer übersteigt den Restwert. Ein Teil müsste aus Entnahmen bezahlt werden.",
        )
      : "") +
    '<h3 class="gap">Finanzielle Unabhängigkeit</h3>' +
    pair("Ziel in heutiger Kaufkraft", eur(r.target)) +
    pair("Erstmals erreicht", reached) +
    pair("Mögliche Monatsentnahme am Ende", eur(monthly)) +
    pair(
      "Offener Monatsbedarf am Ende",
      eur(Math.max(0, s.needs - s.income - monthly)),
    ) +
    noted(
      `Ohne Rendite deckt dein Startkapital ${s.needs > s.income ? Math.floor(start / (s.needs - s.income)) + " Monate" : "den gesamten offenen Bedarf"}. Das Ziel teilt den ungedeckten Jahresbedarf durch die angenommene Entnahmerate. Auch nach dem ersten Erreichen kann der Wert wieder sinken.`,
    )
  );
}
function investNum(name, label, value, max = 1e9, min = 0, step = "any") {
  return field(
    label,
    `<input type="number" inputmode="${min < 0 ? "text" : "decimal"}" name="${name}" min="${min}" max="${max}" step="${step}" required value="${esc(value)}">`,
  );
}
function investScenario(t, plan) {
  const recent = [1, 2, 3].map((i) => shift(month(state.today), -i));
  const spending = recent.map((m) =>
    sum(
      data
        .filter(
          (x) => x.r === "Privat" && x.t === "Ausgabe" && x.budgetMonth === m,
        )
        .map((x) => x.n),
    ),
  );
  const known = spending.every((x) => x > 0);
  const s = {
    start: money(t.value),
    rate: t.rate || 150,
    returnPct: 5,
    years: 20,
    fee: money(t.fee),
    tax: 0,
    extra: 0,
    inflation: 2,
    increase: 0,
    withdraw: 0,
    needs: known ? Math.round(sum(spending) / 3) : 2000,
    income: 0,
    draw: 4,
    ...plan,
  };
  if (investRate != null) s.rate = investRate;
  const n = (key, label, ...args) => investNum(key, label, s[key], ...args);
  return grid(
    block(`<h2>Sparplan simulieren</h2>${noted("Beispielannahmen in Euro. Ändere die Werte für deine Rechnung.")}<form data-invest-form="plan"><div class="form">${n("start", "Startkapital")}${n("rate", "Sparrate pro Monat")}${n("years", "Jahre", 80, 1, 1)}${n("returnPct", "Rendite pro Jahr (%)", 50, -100)}</div>
 ${actions('<button type="button" data-invest-reset>Depotwerte übernehmen</button>')}
 <details><summary>Kosten, Inflation und Entnahmen</summary><div class="form">${n("extra", "Einmalig zum Start")}${n("increase", "Rate jährlich erhöhen (%)", 30)}${n("inflation", "Inflation pro Jahr (%)", 30)}${n("fee", "Kosten pro Jahr (%)", 100)}${n("tax", "Steuer auf Gewinn (%)", 100)}${n("withdraw", "Entnahme pro Monat")}</div>
 ${noted("Monatliche Verzinsung, danach Einzahlung und Entnahme zum Monatsende. Kosten mindern die Rendite. Die vereinfachte Steuer fällt einmal am Ende auf den gesamten positiven Ertrag seit Simulationsbeginn an, inklusive Entnahmen. Keine Freibeträge oder Verlustverrechnung.")}</details>
 <details><summary>Mein monatlicher Bedarf</summary>${noted(known ? `Private Ausgaben der letzten drei Kalendermonate im Schnitt ${eur(sum(spending) / 3)}. Prüfe deinen Bedarf separat.` : "Für den Durchschnitt fehlen Ausgaben in mindestens einem der letzten drei Monate. Trage deinen Bedarf ein.")}<div class="form">${n("needs", "Bedarf heute")}${n("income", "Weitere Einnahmen im Ruhestand")}${n("draw", "Entnahmerate pro Jahr (%)", 100, 0.01)}</div></details>
 ${actions(save("Szenario speichern"))}${noted("Gespeicherte Annahmen bleiben bei Kursänderungen unverändert. Die Rechnung ist keine Renditezusage.")}</form>`),
    block(`<div id="invest-results">${investResults(s)}</div>`),
  );
}

function investText(key, label, value = "", required = false) {
  return field(
    label,
    `<input name="${key}" ${required ? 'required pattern=".*\\S.*"' : ""} maxlength="180" value="${esc(value)}">`,
  );
}
function investDelete(kind, i) {
  return `<button type="button" data-invest-remove="${kind}" data-index="${i}">Entfernen</button>`;
}
function investEditor(p = {}, i = -1) {
  const n = (key, label, max, min) =>
    investNum(key, label, p[key] ?? (key === "units" ? 1 : 0), max, min);
  return `<details><summary>${i < 0 ? "+ Position hinzufügen" : pair(esc(p.name), eur(p.price * p.units))}</summary><form data-invest-form="position" data-index="${i}">
 ${i < 0 ? "" : pair("Kursgewinn / Verlust", eur(p.units * (p.price - p.cost)))}
 <div class="form">${investText("name", "Name", p.name, true)}${field("Typ", `<select name="type">${investTypes.map((v) => `<option ${p.type === v ? "selected" : ""}>${v}</option>`).join("")}</select>`)}
 ${investText("isin", "ISIN (optional)", p.isin)}${n("units", "Stück", 1e9, 1e-10)}${n("cost", "Einstand je Stück (€)")}${n("price", "Kurs je Stück (€)")}${n("rate", "Sparrate pro Monat (€)")}${n("fee", "Kosten pro Jahr (%)", 100)}
 ${investText("region", "Region", p.region)}${investText("sector", "Branche", p.sector)}</div>
 ${investText("holdings", "Enthaltene Titel, mit Komma trennen", p.holdings)}
 ${actions(save("Position speichern"), i < 0 ? "" : investDelete("positions", i))}</form></details>`;
}
function investAllocation(rows, value) {
  const grouped = (key) => {
    const totals = new Map();
    for (const p of rows) {
      const name = p[key] || "Ohne Angabe";
      totals.set(name, (totals.get(name) || 0) + p.units * p.price);
    }
    return bars(
      [...totals]
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => [k + " · " + pct((v * 100) / value), v]),
    );
  };
  const names = new Map();
  for (const p of rows) {
    for (const title of [p.name, ...p.holdings.split(",")]) {
      const key = title.trim().toLowerCase();
      if (!key) continue;
      if (!names.has(key)) names.set(key, new Set());
      names.get(key).add(p);
    }
  }
  const overlaps = [...names].filter(([, set]) => set.size > 1);
  const top = rows.reduce((a, b) =>
    a.units * a.price > b.units * b.price ? a : b,
  );
  return (
    "<h2>Verteilung</h2>" +
    grouped("type") +
    pair(
      "Größte Position",
      esc(top.name) + " · " + pct((top.units * top.price * 100) / value),
    ) +
    `<details><summary>Regionen und Branchen</summary><h3>Regionen</h3>${grouped("region")}<h3>Branchen</h3>${grouped("sector")}${noted("Die Zuordnung gilt für die gesamte Position.")}</details><details><summary>Überschneidungen · ${overlaps.length}</summary>${noted("Verglichen werden nur manuell erfasste, gleich benannte Titel und Positionen. Hinterlege die größten ETF-Bestandteile in der Position.")}${overlaps.map(([key, set]) => pair(esc(key), esc([...set].map((p) => p.name).join(", ")))).join("")}</details>`
  );
}
function investDividends(rows) {
  const year = state.today.slice(0, 4);
  const total = sum(
    rows.filter((x) => x.date.startsWith(year)).map((x) => x.amount),
  );
  const groups = new Map();
  rows.forEach((v, i) => {
    const m = month(v.date);
    if (!groups.has(m)) groups.set(m, []);
    groups.get(m).push({ ...v, i });
  });
  return block(`<h2>Ausschüttungen</h2>${pair("Erfasst " + year, eur(total))}
 ${[...groups]
   .sort(([a], [b]) => b.localeCompare(a))
   .map(
     ([m, events]) =>
       `<details><summary>${pair(esc(label(m)), eur(sum(events.map((v) => v.amount))))}</summary>${events
         .sort((a, b) => b.date.localeCompare(a.date))
         .map((v) =>
           pair(
             esc(v.name) + "<small>" + esc(v.date) + "</small>",
             eur(v.amount) +
               (v.trade
                 ? "<small>Trade Republic</small>"
                 : investDelete("dividends", v.i)),
           ),
         )
         .join("")}</details>`,
   )
   .join("")}
 <details><summary>+ Ausschüttung eintragen</summary><form data-invest-form="dividend">${investText("name", "Titel", "", true)}${field("Zahlungstag", `<input name="date" type="date" max="${state.today}" required value="${state.today}">`)}${investNum("amount", "Nettobetrag (€)", "", 1e9, 0.01, 0.01)}${actions(save("Eintragen"))}</form></details>`);
}
function combinedTotals(p = {}) {
  const t = investTotals(p.positions || []);
  const auto = p.trades?.length
    ? portfolioPerformance(p.trades, currentMarkets(), state.today)
        .assets.filter((h) => h.price != null)
        .map((h) => ({ symbol: h.symbol, price: h.price, date: h.asOf }))
    : [];
  const tr = tradeSummary(
    p.trades || [],
    [...auto, ...(p.quotes || [])].sort((a, b) => b.date.localeCompare(a.date)),
  );
  const value = t.value + tr.value;
  const assets = tr.valued.map((h) => ({
    ...h,
    holdings: "",
    type:
      { STOCK: "Aktie", FUND: "Fonds", CRYPTO: "Krypto" }[h.asset] ||
      "Sonstiges",
  }));
  return {
    ...t,
    value,
    fee: value ? (t.fees / value) * 100 : 0,
    allocation: [...(p.positions || []), ...assets],
  };
}
function invest() {
  const { positions = [], dividends = [], plan } = u.portfolio || {},
    t = investTotals(positions);
  if (u.portfolio?.trades?.length && !tradeDraft) {
    if (marketTab === "income")
      return marketShell(marketIncome(u.portfolio.trades));
    if (marketTab === "plan")
      return marketShell(investScenario(combinedTotals(u.portfolio), plan));
    if (marketTab !== "entries") return marketShell(marketBody());
  }
  const template =
    investHeader +
    "\nBeispiel;ETF;;2,5;80;100;150;0,2;Welt;Gemischt;Titel A, Titel B";
  const holdings = block(
    kpi(
      "Manuelles Depot",
      eur(t.value),
      "Manuelle Kurse · getrennt vom Kontostand",
    ) +
      (positions.length
        ? pair("Einstand", eur(t.cost)) +
          pair(
            "Kursgewinn / Verlust",
            eur(t.value - t.cost) +
              (t.cost ? " · " + pct((100 * (t.value - t.cost)) / t.cost) : ""),
          ) +
          pair("Sparrate pro Monat", eur(t.rate)) +
          pair("Kosten pro Jahr bei heutigem Wert", eur(t.fees)) +
          positions.map(investEditor).join("")
        : noted(
            "Trage ETFs, Aktien oder Guthaben ein oder starte direkt mit einer Beispielrechnung.",
          )) +
      investEditor() +
      `<details><summary>CSV importieren</summary>${noted("Nutze die Cashloop-Vorlage in Euro und ersetze die Beispielzeile. Semikolon als Trennzeichen, keine Anführungszeichen. Neue Positionen werden ergänzt.")}<a href="data:text/csv;charset=utf-8,${encodeURIComponent(template)}" download="Cashloop-Depot.csv">Vorlage herunterladen</a><form data-invest-form="csv">${field("CSV-Datei", '<input type="file" name="file" accept=".csv,text/csv" required>')}${actions(save("Positionen importieren"))}</form></details>`,
  );
  const imported = (u.portfolio?.trades || [])
    .filter((x) => x.kind === "DIVIDEND")
    .map((x) => ({
      date: x.date,
      name: x.name,
      amount: x.amount + x.tax + x.fee,
      trade: true,
    }));
  const totals = combinedTotals(u.portfolio),
    scenario = investScenario(totals, plan),
    summary = grid(
      holdings,
      stack(
        totals.value
          ? block(
              pair("Bewertetes Depot gesamt", eur(totals.value)) +
                investAllocation(totals.allocation, totals.value),
            )
          : "",
        investDividends([...dividends, ...imported]),
      ),
    );
  if (u.portfolio?.trades?.length)
    return marketShell(tradePanel(u.portfolio) + (tradeDraft ? "" : summary));
  return (
    head("Investieren") +
    `<div class="investment">${investRate != null ? scenario + tradePanel(u.portfolio || {}) + summary : tradePanel(u.portfolio || {}) + summary + scenario}</div>`
  );
}
function investRead(form) {
  return Object.fromEntries(
    [...new FormData(form)].map(([k, v]) => [k, Number(v)]),
  );
}
function investRefresh(form) {
  document.getElementById("invest-results").innerHTML = form.checkValidity()
    ? investResults(investRead(form))
    : noted("Bitte prüfe deine Eingaben.");
}
app.addEventListener("input", (e) => {
  const form = e.target.closest('form[data-invest-form="plan"]');
  if (form) investRefresh(form);
});
app.addEventListener("click", (e) => {
  const reset = e.target.closest("[data-invest-reset]");
  if (reset) {
    const form = reset.form,
      t = combinedTotals(u.portfolio);
    for (const [k, v] of Object.entries({
      start: t.value,
      rate: t.rate,
      fee: t.fee,
    }))
      form.elements.namedItem(k).value = money(v);
    investRefresh(form);
    return;
  }
  const btn = e.target.closest("[data-invest-remove]");
  if (btn && confirm("Eintrag wirklich entfernen?"))
    run(() => {
      u.portfolio[btn.dataset.investRemove].splice(
        Number(btn.dataset.index),
        1,
      );
      toast = "Eintrag entfernt.";
    });
});
app.addEventListener(
  "submit",
  (e) => {
    const form = e.target,
      kind = form.dataset.investForm;
    if (!kind) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    run(async () => {
      const raw = Object.fromEntries(new FormData(form));
      if (kind === "tradeFile")
        return tradeSubmit(kind, raw, u.portfolio || {});
      const p = (u.portfolio ??= { positions: [], dividends: [] });
      if (kind === "tradeConfirm" || kind === "tradeQuote")
        return tradeSubmit(kind, raw, p);
      switch (kind) {
        case "position": {
          const row = investPosition(raw),
            i = Number(form.dataset.index);
          if (
            p.positions.some(
              (v, j) => j !== i && investKey(v) === investKey(row),
            )
          )
            throw Error(
              "Diese Position ist bereits vorhanden. Öffne sie, um den Bestand zu ändern.",
            );
          if (i < 0) p.positions.push(row);
          else p.positions[i] = row;
          break;
        }
        case "csv": {
          if (raw.file.size > 512000)
            throw Error("Die Datei darf maximal 500 KB groß sein.");
          const rows = investCSV(await raw.file.text(), p.positions);
          p.positions.push(...rows);
          toast = rows.length + " Positionen importiert.";
          return;
        }
        case "plan":
          p.plan = investRead(form);
          investRate = null;
          break;
        case "dividend":
          p.dividends.push({
            name: raw.name.trim(),
            amount: Number(raw.amount),
            date: raw.date,
          });
          break;
      }
      toast = "Gespeichert.";
    });
  },
  true,
);
