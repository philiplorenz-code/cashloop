// Separate views keep the existing main navigation compact.
const labPages = [
  ["cleanup", "Kategorien prüfen", "Zahlungspartner und Korrekturen"],
  ["digital", "Digitale Kosten", "Dienste, Apps und Projekte"],
  ["wallet", "Bargeld", "Abhebungen und Barbelege"],
  ["mobility", "Mobilität", "Fahrzeugkosten, Strecke und Verbrauch"],
  ["experiments", "Experimente", "Ziele testen und Zeitaufwand vergleichen"],
];
function lab() {
  return (
    head("Auswertungen", periods(query)) +
    block(
      labPages
        .map(([id, name, sub]) =>
          B(id, `<span>${name}<small>${sub}</small></span>›`, "ledger-line"),
        )
        .join(""),
    )
  );
}
const labHead = (name, period = true) =>
  head(
    name,
    `<div class="row">${period ? periods(query) : ""}${B("lab", "Auswertungen", "link")}</div>`,
  );
const labRows = () =>
  data.filter((x) => x.budgetMonth.startsWith(query.time) && x.amount < 0);
function labEntries(rows) {
  return rows
    .slice()
    .reverse()
    .map((x) =>
      B(
        "booking:" + esc(x.id),
        `<span>${esc(x.party)}<small>${contactDay(x.day)} · ${esc(x.c)}</small></span><strong>${flowMoney(-x.amount)}</strong>`,
        "ledger-line",
      ),
    )
    .join("");
}
function digital() {
  const rows = labRows().filter(
    (x) =>
      /cloud|in-app|software|domain|streaming|hosting|online-dienst|gaming/i.test(
        x.c,
      ) || u.projects?.some((p) => p.party === x.party),
  );
  const groups = flowGroups(rows, (x) => x.party),
    projects = flowGroups(
      rows,
      (x) =>
        u.projects?.find((p) => p.party === x.party)?.name || "Ohne Projekt",
    );
  return (
    labHead("Digitale Kosten") +
    grid(
      block(
        kpi(
          "Ausgaben",
          flowMoney(flowAmount(rows)),
          rows.length + " Buchungen",
        ) +
          pair(
            "Gewerbe",
            flowMoney(flowAmount(rows.filter((x) => x.scope === "Gewerbe"))),
          ) +
          pair(
            "Privat",
            flowMoney(flowAmount(rows.filter((x) => x.scope === "Privat"))),
          ) +
          flowGroups(rows, (x) => x.c)
            .map((g) => pair(esc(g.name), flowMoney(g.amount)))
            .join(""),
      ),
      block(
        "<h3>Projekte</h3>" +
          projects.map((g) => pair(esc(g.name), flowMoney(g.amount))).join("") +
          `<form id="projectForm">${field("Zahlungspartner", `<input id="project-party" list="project-list" required><datalist id="project-list">${[...new Set(data.map((x) => x.party))].map((x) => `<option value="${esc(x)}"></option>`).join("")}</datalist>`)}${field("Projekt · leer zum Entfernen", '<input maxlength="70" id="project-name">')}${save("Zuordnung speichern")}</form>` +
          noted(
            "Die Zuordnung gilt für alle Ausgaben dieses Zahlungspartners.",
          ),
      ),
    ) +
    block(
      "<h2>Dienste</h2>" +
        noted(
          "Automatisch aus digitalen Kategorien und deinen Projektzuordnungen. Regelmäßig bedeutet eine Zahlung in mindestens drei aufeinanderfolgenden Monaten.",
        ) +
        groups
          .map((g) => {
            const dates = new Set(
              data
                .filter(
                  (x) =>
                    x.party === g.name &&
                    x.amount < 0 &&
                    x.budgetMonth <= endMonth(),
                )
                .map((x) => x.budgetMonth),
            );
            const regular = g.rows.some(
              (x) =>
                dates.has(shift(x.budgetMonth, -1)) &&
                dates.has(shift(x.budgetMonth, -2)),
            );
            return `<details><summary>${esc(g.name)} · ${flowMoney(g.amount)} · ${regular ? "regelmäßig" : "einzeln / unregelmäßig"}</summary>${labEntries(g.rows)}</details>`;
          })
          .join(""),
      "gap lab-card",
    )
  );
}
function wallet() {
  const start = u.cashStart,
    through = state.today;
  const receipts = state.receipts.filter(
    (r) => r.reviewed && !r.booking && r.total > 0 && r.day <= through,
  );
  const cash = receipts.filter((r) => u.cashIds?.includes(r.id));
  const entries = data.filter(
    (x) => x.amount < 0 && (x.kind === "Barentnahme" || x.c === "Bargeld"),
  );
  const inWindow = (x) => x.day.startsWith(query.time);
  const after = (x) => x.day >= start?.day;
  const balance = start
    ? start.cents +
      flowAmount(entries.filter(after)) -
      sum(cash.filter(after).map((x) => x.total))
    : null;
  return (
    labHead("Bargeld") +
    grid(
      block(
        kpi(
          "Rechnerischer Bestand heute",
          balance == null ? "–" : flowMoney(balance),
          start ? "Seit " + contactDay(start.day) : "Startwert festlegen",
        ) +
          pair(
            "Abhebungen · " + label(query.time),
            flowMoney(flowAmount(entries.filter(inWindow))),
          ) +
          pair(
            "Barbelege · " + label(query.time),
            flowMoney(sum(cash.filter(inWindow).map((r) => r.total))),
          ) +
          noted(
            "Abhebungen zählen im Überblick bereits als Ausgabe. Barbelege erklären den Betrag und werden nicht erneut addiert. Ein negativer Bestand deutet auf fehlende Geldzuflüsse hin.",
          ),
      ),
      block(
        `<form id="cashForm"><h3>Start der Bargeldkasse</h3>${textfield("cash-day", "Bestand am Morgen des", "date", start?.day || state.today)}${numeric("cash-opening", "Bargeld (€)", (start?.cents || 0) / 100, 1000000, 0.01)}${save("Startwert speichern")}</form>`,
      ),
    ) +
    block(
      "<h3>Bar bezahlte Bons markieren</h3>" +
        noted(
          "Geprüfte Bons ohne Kartenzuordnung. Bei späterer Kartenverknüpfung fällt der Bon aus der Kasse.",
        ) +
        receipts
          .filter(inWindow)
          .map((r) =>
            pair(
              esc(r.party) +
                " · " +
                contactDay(r.day) +
                " · " +
                flowMoney(r.total),
              B(
                "cash-toggle:" + encodeURIComponent(r.id),
                cash.includes(r) ? "Bar · entfernen" : "Bar bezahlt",
              ),
            ),
          )
          .join("") +
        B("inbox", "Zum Eingang", "link"),
      "gap",
    ) +
    block(
      "<details><summary>Abhebungen</summary>" +
        labEntries(entries.filter(inWindow)) +
        "</details>",
      "gap lab-card",
    )
  );
}
function mobility() {
  const rows = labRows().filter((x) =>
    /tanken|benzin|diesel|kraftstoff|kfz|auto\b|parken|werkstatt|reifen|autowäsche/i.test(
      x.c,
    ),
  );
  const amount = flowAmount(rows) / 100;
  const log = u.distances?.[query.time];
  const km = log ? log.end - log.start : 0;
  return (
    labHead("Mobilität") +
    grid(
      block(
        kpi("Erfasste Fahrzeugkosten", eur(amount), label(query.time)) +
          flowGroups(rows, (x) => x.c)
            .map((g) => pair(esc(g.name), flowMoney(g.amount)))
            .join("") +
          (km
            ? pair("Gefahren", km + " km") +
              pair("Kosten je km", eur(amount / km)) +
              pair(
                "Getankte Liter je 100 km",
                money((log.litres * 100) / km).toLocaleString("de-DE"),
              ) +
              pair("Alternative im Zeitraum", eur(log.alternative)) +
              pair(
                "Differenz Auto − Alternative",
                eur(amount - log.alternative),
              )
            : ""),
      ),
      block(
        `<form id="distanceForm"><h3>Fahrdaten · ${label(query.time)}</h3>${numeric("km-start", "Kilometerstand zu Beginn", log?.start ?? 0, 1e7)}${numeric("km-end", "Kilometerstand am Ende", log?.end ?? 0, 1e7)}${numeric("litres", "Getankte Liter insgesamt", log?.litres ?? 0, 1e5, 0.01)}${numeric("alternative", "Vergleichskosten, z. B. Bahn (€)", log?.alternative ?? 0, 1e6, 0.01)}${save("Vergleichen")}</form>` +
          noted(
            "Alle Fahrzeuge zusammen, ohne Wertverlust. Der Verbrauch ist nur bei gleichem Tankfüllstand vergleichbar. Monats- und Jahreswerte separat eingeben.",
          ),
      ),
    ) +
    block(
      "<details><summary>Kosten prüfen</summary>" +
        labEntries(rows) +
        "</details>",
      "gap lab-card",
    )
  );
}
function trialStats(rows, start, days, categories) {
  const from = Date.parse(start),
    weeks = Array.from({ length: Math.ceil(days / 7) }, () => new Set());
  let cost = 0,
    other = 0,
    all = 0;
  for (const x of rows) {
    const d = (Date.parse(x.day) - from) / dayMs;
    if (d < 0 || d >= days) continue;
    all++;
    if (x.amount >= 0) continue;
    if (categories.includes(x.category)) {
      weeks[Math.floor(d / 7)].add(x.day);
      cost -= x.amount;
    } else if (
      foodCategories.includes(x.category) &&
      categories.some((c) => foodCategories.includes(c))
    )
      other -= x.amount;
  }
  return {
    days: sum(weeks.map((w) => w.size)),
    weeks: weeks.map((w) => w.size),
    cost,
    other,
    all,
  };
}
let experimentDraft;
function trialLedger(t, start, days) {
  const end = liquidityShift(start, days - 1);
  const related = foodCategories.includes(t.category)
    ? foodCategories
    : [t.category];
  const rows = data.filter(
    (x) =>
      x.day >= start &&
      x.day <= end &&
      x.amount < 0 &&
      related.includes(x.category),
  );
  return (
    "<details><summary>" +
    contactDay(start) +
    " – " +
    contactDay(end) +
    " · " +
    rows.length +
    " Buchungen</summary>" +
    flowList(rows.slice(-40), (x) => x.category) +
    (rows.length > 40
      ? noted("Die letzten 40 Buchungen dieses Vergleichszeitraums.")
      : "") +
    "</details>"
  );
}
function experimentView(t, i) {
  const start = Date.parse(t.start),
    last = Date.parse(data.at(-1)?.day || "");
  const days =
    Math.max(
      0,
      Math.min(t.weeks * 7, Math.floor((last - start) / dayMs) + 1),
    ) || 0;
  const prior = new Date(start - t.weeks * 7 * dayMs)
    .toISOString()
    .slice(0, 10);
  const before = trialStats(data, prior, days, [t.category]),
    now = trialStats(data, t.start, days, [t.category]);
  const delta = before.cost + before.other - now.cost - now.other;
  const valid = days && before.all && now.all && data[0]?.day <= prior;
  return block(
    `<div class="trial-title"><div><h3>${esc(t.category)}</h3><span>Seit ${contactDay(t.start)}</span></div>
    <div class="trial-progress"><span>${days} von ${t.weeks * 7} Tagen</span><progress aria-label="Tage mit Buchungsdaten" max="${t.weeks * 7}" value="${days}"></progress></div></div>
    ${t.measure ? noted(esc(t.measure)) : ""}
    ${valid ? `<dl class="trial-comparison"><div><dt>Ausgaben vorher</dt><dd>${flowMoney(before.cost)}</dd></div><div><dt>Im Versuch</dt><dd>${flowMoney(now.cost)}</dd></div></dl>` : ""}
    ${t.origin ? noted("Aus Insight „" + esc(t.origin.title) + "“. Geschätzter Spielraum im Vergleichsmonat " + flowMoney(t.origin.estimate) + ".") : ""}
    ${noted("Ziel · höchstens " + t.limit + " Zahlungstage je Woche" + (data.length ? " · Daten bis " + contactDay(data.at(-1).day) : ""))}${
      valid
        ? pair("Zahlungstage vorher → jetzt", before.days + " → " + now.days) +
          (foodCategories.includes(t.category)
            ? pair(
                "Übrige Essenskosten",
                flowMoney(before.other) + " → " + flowMoney(now.other),
              )
            : "") +
          pair(
            "Differenz inkl. Ausweichkäufen",
            flowMoney(Math.abs(delta)) +
              (delta > 0 ? " weniger" : delta < 0 ? " mehr" : ""),
          ) +
          pair(
            "Ziel erreicht · volle Wochen",
            now.weeks.slice(0, Math.floor(days / 7)).filter((n) => n <= t.limit)
              .length +
              " / " +
              Math.floor(days / 7),
          ) +
          pair(
            "Zeitersparnis (Annahme)",
            (before.days - now.days) * t.minutes + " Min.",
          ) +
          noted(
            "Tage je Versuchswoche: " +
              now.weeks.join(" · ") +
              ". Vergleich mit " +
              days +
              " Tagen ab " +
              contactDay(prior) +
              ". Buchungstage können vom Einkauf abweichen. Fehlende Importe verzerren den Vergleich.",
          ) +
          trialLedger(t, prior, days) +
          trialLedger(t, t.start, days) +
          (days === t.weeks * 7 && delta > 0
            ? B(
                "invest:" + money(((delta / 100) * 30.44) / days),
                "Monatswert simulieren",
                "link",
              )
            : "")
        : noted(
            "Für den Vergleich fehlen noch Buchungen vor oder während des Experiments.",
          )
    }${B("trial-remove:" + i, "Experiment entfernen", "bare")}`,
    "finance-focus trial-card gap",
  );
}
function experiments() {
  const draft = experimentDraft;
  const cats = [
    ...new Set(
      ["Lebensmittel", ...data.map((x) => x.c), draft?.category].filter(
        Boolean,
      ),
    ),
  ].sort();
  return (
    labHead("Experimente", false) +
    block(
      `<form id="trialForm"><h3>${draft ? "Einsparidee testen" : "Zahlungstage reduzieren"}</h3>${draft ? noted(esc(draft.title)) : ""}<div class="form">${field("Kategorie", options("trial-category", cats, draft?.category || "Lebensmittel", "Kategorie"))}${field("Maßnahme", '<input id="trial-action" maxlength="180" value="' + esc(draft?.action || "") + '" placeholder="Zum Beispiel einmal pro Woche bestellen">')}${textfield("trial-start", "Beginn", "date", state.today)}${numeric("trial-weeks", "Wochen", 4, 52, 1, 1)}${numeric("trial-limit", "Zieltage pro Woche", 2, 7)}${numeric("trial-min", "Minuten pro Zahlungstag", 15, 1440)}</div>${save("Experiment anlegen")}</form>` +
        noted(
          "Der Vergleich nutzt die gleich langen Wochen direkt vor dem Versuch. Bei Lebensmitteln zählen auch Restaurants und Lieferservice zum Kostenvergleich.",
        ),
    ) +
    (u.trials || []).map(experimentView).join("")
  );
}
function saveLab(id) {
  if (id === "trialForm") {
    (u.trials ??= []).unshift({
      category: option("trial-category"),
      start: val("trial-start"),
      weeks: num("trial-weeks"),
      limit: num("trial-limit"),
      minutes: num("trial-min"),
      measure: val("trial-action"),
      ...(experimentDraft ? { origin: experimentDraft } : {}),
    });
    experimentDraft = null;
  } else if (id === "cashForm") {
    if (val("cash-day") > state.today)
      throw Error("Bitte ein Datum bis heute wählen.");
    u.cashStart = {
      day: val("cash-day"),
      cents: Math.round(num("cash-opening") * 100),
    };
  } else if (id === "distanceForm") {
    if (num("km-end") <= num("km-start"))
      throw Error("Endstand muss größer als der Anfangsstand sein.");
    (u.distances ??= {})[query.time] = {
      start: num("km-start"),
      end: num("km-end"),
      litres: num("litres"),
      alternative: num("alternative"),
    };
  } else if (id === "projectForm") {
    const party = val("project-party"),
      name = val("project-name");
    if (!data.some((x) => x.party === party))
      throw Error("Wähle einen bekannten Zahlungspartner.");
    u.projects = (u.projects || []).filter((p) => p.party !== party);
    if (name) u.projects.push({ name, party });
  }
  toast = "Gespeichert.";
}
