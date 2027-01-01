// Use booking dates for received pay, even when the budget belongs to next month.
function salaryHistory(rows) {
  const received = new Map();
  for (const x of rows) {
    if (!isPaycheck(x)) continue;
    const period = month(x.day);
    if (!received.has(period))
      received.set(period, { period, total: 0, payments: [] });
    const group = received.get(period);
    group.total += x.amount;
    group.payments.push(x);
  }
  return [...received.values()].sort((a, b) =>
    a.period.localeCompare(b.period),
  );
}

// Input rows come from hydrate(), excluding own transfers and split parents.
function drawScenario(rows, today, plan) {
  const end = month(today);
  const periods = Array.from({ length: 12 }, (_, i) => ({
    period: shift(end, i - 12),
    inc: 0,
    out: 0,
  }));
  const index = new Map(periods.map((x) => [x.period, x]));
  for (const x of rows) {
    const bucket = index.get(month(x.day));
    if (!bucket || x.scope !== "Gewerbe") continue;
    if (x.amount < 0) bucket.out -= x.amount;
    else if (x.role === "Kunde") bucket.inc += x.amount;
  }
  const eligible =
    periods.some((x) => x.inc > 0) &&
    rows.some(
      (x) => x.scope === "Gewerbe" && month(x.day) <= periods[0].period,
    );
  const result = { periods, eligible };
  if (
    !eligible ||
    !plan ||
    plan.day !== today ||
    ![plan.free, plan.buffer, plan.extra, plan.rate].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    plan.rate > 10000
  )
    return result;
  // Reserve on profitable months only. Losses still count in full.
  const available = periods.map((x) => {
    const net = x.inc - x.out;
    return net - Math.ceil((Math.max(0, net) * plan.rate) / 10000) - plan.extra;
  });
  const annual = Math.floor(sum(available) / 12);
  const recent = Math.floor(sum(available.slice(-3)) / 3);
  const cash = Math.floor((plan.free - plan.buffer) / 3);
  return {
    ...result,
    annual,
    recent,
    cash,
    amount: Math.max(0, Math.min(annual, recent, cash)),
  };
}

function salary() {
  const history = salaryHistory(data);
  const last = history.at(-1);
  const previous =
    last && history.find((x) => x.period === shift(last.period, -12));
  const graph = history.slice(-12);
  const pay = last
    ? kpi(
        "Eingegangen · " + label(last.period),
        flowMoney(last.total),
        last.period === month(state.today)
          ? "Laufender Monat"
          : "Letzter Monat mit Eingang",
      ) +
      (previous
        ? pair(
            "Zum Vorjahresmonat",
            flowMoney(last.total - previous.total) +
              " · " +
              pct(money((last.total / previous.total - 1) * 100)),
          )
        : noted("Noch kein Vergleich zum Vorjahresmonat.")) +
      (graph.length > 1
        ? trend(
            graph.map((x) => x.total / 100),
            graph.map((x) => x.period),
            "Gehalt nach Zahlungseingang",
          )
        : "") +
      noted(
        "Bis zu zwölf Monate mit Gehaltseingang nach Bankdatum. Monate ohne Eingang fehlen im Diagramm. Sonderzahlungen sind enthalten.",
      ) +
      `<details><summary>Alle Gehaltseingänge</summary>${history
        .slice()
        .reverse()
        .map(
          (x) =>
            `<details><summary>${label(x.period)} · ${flowMoney(x.total)}</summary>${x.payments.map((p) => pair(esc(p.party) + "<small>" + esc(p.day) + "</small>", flowMoney(p.amount))).join("")}</details>`,
        )
        .join("")}</details>`
    : noted(
        "Markiere private Gehaltseingänge als Gehalt, Lohn oder Lohn / Gehalt.",
      );
  const plan = u.ownerDraw;
  const r = drawScenario(data, state.today, plan);
  const result =
    r.amount == null
      ? noted(
          r.eligible
            ? "Bitte bestätige die Eingaben für heute."
            : "Für einen Vorschlag fehlen Gewerbebuchungen bis mindestens " +
                label(r.periods[0].period) +
                " oder Kundenzahlungen in den letzten zwölf vollen Monaten.",
        )
      : kpi(
          "Privatentnahme pro Monat",
          flowMoney(r.amount),
          "Planwert für die nächsten drei Monate",
        ) +
        pair("Ø 12 Monate nach Rücklage", flowMoney(r.annual)) +
        pair("Ø letzte 3 Monate nach Rücklage", flowMoney(r.recent)) +
        pair("Freier Betrag nach Puffer ÷ 3", flowMoney(r.cash)) +
        noted(
          "Der niedrigste Wert begrenzt die Entnahme, mindestens 0 €. Vor jeder Entnahme den Kontostand erneut prüfen.",
        );
  const amount = (name, title, key) =>
    numeric(name, title, plan ? plan[key] / 100 : "", 10000000, 0.01);
  return (
    head("Gehalt & Privatentnahme", B("allocation", "Gehaltsplan", "link")) +
    grid(
      block(
        "<h2>Gehaltsentwicklung</h2>" +
          pay +
          B("bookings", "Buchungen prüfen", "link gap"),
      ),
      block(
        "<h2>Nebengewerbe</h2>" +
          result +
          `<details class="gap"><summary>Berechnung und Zahlungen</summary>${noted("Nur gebuchte Kundenzahlungen abzüglich aller gewerblichen Ausgänge, ohne eigene Umbuchungen. Monate ohne Buchungen zählen mit 0 €. Von positiven Monatssalden geht die geschätzte Steuerrücklage ab, danach jeden Monat die Zusatzkosten. Keine Steuerberechnung oder Überweisung.")}${r.periods.map((x) => pair(label(x.period) + "<small>" + flowMoney(x.inc) + " − " + flowMoney(x.out) + "</small>", flowMoney(x.inc - x.out))).join("")}</details>` +
          `<form id="owner-draw"><h3>Liquidität prüfen</h3>${noted("Vom heutigen Gewerbeguthaben Fremdgeld, Steuern einschließlich Umsatzsteuer und fällige Verpflichtungen der nächsten drei Monate abziehen. Den Sicherheitspuffer separat eintragen. Zusatzkosten nur für neue laufende Ausgaben ansetzen.")}<div class="form">${amount("freeCash", "Danach frei (€)", "free")}${amount("cashFloor", "Sicherheitspuffer (€)", "buffer")}${numeric("drawRate", "Steuerrücklage (%)", plan ? plan.rate / 100 : u.rate || "", 100, 0.01)}${amount("extraCost", "Zusatzkosten / Monat (€)", "extra")}</div><label class="row"><input type="checkbox" required>Ich habe die zwölf Monate auf Vollständigkeit und Zuordnung geprüft.</label>${actions(save("Für heute berechnen"), B("business", "Gewerbe", "link"))}</form>`,
      ),
    ) +
    accountReport(flowAccounts(), flowEntries(state.bookings, state.today), true)
  );
}
