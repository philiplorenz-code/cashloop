function home() {
  const healthLink = '<div id="health-signals">' + B("health","Finanzcheck","health-jump") + "</div>";
  if (!state.bookings.length && !u.assets.length && !state.snapshots?.length)
    return (
      head("Überblick") + healthLink +
      block(
        '<h2>Buchungen hinzufügen</h2>' +
        noted("Mit einem Finanzguru-Export füllst du den Kalender und siehst, wofür du Geld ausgibst.") +
        actions(
          B("inbox", icon("inbox") + "Datei importieren", "primary"),
          B("accounts", "Kontostand erfassen", "link"),
        ),
      )
    );
  const t = totals(query);
  const filtered = !!short(query) || query.measure !== "Automatisch";
  const moved = t.rows.filter((x) => x.budgetMonth !== month(x.day));
  const salaryNote =
    moved.length && query.time.length === 7
      ? noted(
          `${eur(money(sum(moved.map((x) => x.n))))} Gehalt aus ${label(shift(query.time, -1))} in den Einnahmen.`,
        )
      : "";
  const balanceTitle = filtered
    ? "Saldo der Auswahl"
    : t.net < 0
      ? "Fehlbetrag"
      : "Überschuss";
  const leisureCard = filtered ? "" : leisureOverview();
  const links = actions(
    leisureCard ? "" : B("leisure", icon("leisure") + "Freizeitkonto"),
    !filtered && !u.hidden.includes("Rückblick") ? B("review", icon("review") + "Rückblick") : "",
    B("chat-filter", icon("chat") + "Im Chat vertiefen", "link"),
  );
  const forecast = filtered ? null : paymentForecast({ ...empty, accountTag: activeLiquidityGroup() });
  const spending =
    query.type === "Einnahme"
      ? ""
      : t.out > 0
        ? breakdown(t)
        : block(
            `<h2>Keine Ausgaben für ${label(query.time)}</h2>` +
              (filtered
                ? B("reset", "Filter zurücksetzen", "link")
                : B("inbox", "Buchungen importieren", "link")),
            "spend-card",
          );
  const history = query.type === "Einnahme" || !t.out ? "" : spendingHistory();
  const tasks = filtered ? "" : inboxHomeTasks();
  return (
    tools("Überblick", filtered ? "" : B("inbox", icon("inbox") + "Importieren", "overview-import")) +
    `<div class="dashboard-month"><div class="summary">` +
    (query.type === "Ausgabe"
      ? `<div>${summaryValue("Einnahmen", "–")}</div>`
      : B("income", summaryValue("Einnahmen", eur(t.inc)) + icon("forward"))) +
    (query.type === "Einnahme"
      ? `<div>${summaryValue("Ausgaben", "–")}</div>`
      : B("all-spend", summaryValue("Ausgaben", eur(t.out)) + icon("forward"))) +
    `<div>${summaryValue(balanceTitle, eur(t.net))}</div>
    <div>${filtered ? summaryValue("Buchungen", t.rows.length.toLocaleString("de-DE")) : summaryValue("Sparquote", t.rate)}</div>
    </div>${salaryNote}</div>` +
    healthLink +
    (filtered
      ? `<div class="dashboard-grid">${spending}${history}</div>`
      : leisureCard + calendarPreview(forecast) +
        `<div class="dashboard-grid">${liquidityCard(forecast)}${spending}${history}${tasks}</div>
         <div class="dashboard-followup">
           ${!u.hidden.includes("Kontenflüsse") ? netHome() : ""}
           ${!u.hidden.includes("Hinweis") ? insightSlot(query.time, "home") : ""}
         </div>`) +
    `<div class="quick-actions">${links}</div>` +
    `<div class="widgets">${u.widgets.map(widget).join("")}</div>` +
    (filtered
      ? (query.account !== "Alle" ||
        query.bank !== "Alle" ||
        (query.accountTag && query.accountTag !== "Alle")
          ? wealthCard()
          : "") +
        block(`<h2>Treffer · ${title(query)}</h2>` + rows(query), "gap")
      : `<div class="overview-secondary">${wealthCard()}</div>`) +
    (filtered
      ? ""
      : actions(
          B("organize", organize ? "Fertig" : "Startseite anpassen", "link"),
          organize ? B("add", icon("add") + "Widget erstellen") : "",
          ...(organize
            ? ["Kontenflüsse", "Rückblick", "Hinweis"].map((n) =>
                B(
                  "hide:" + n,
                  (n === "Hinweis" ? "Insights" : n) +
                    (u.hidden.includes(n) ? " anzeigen" : " ausblenden"),
                  "chip",
                ),
              )
            : []),
        ))
  );
}
function spending() {
  const scope = { ...query, type: "Ausgabe", measure: "Ausgaben" };
  const t = totals(scope);
  const filtered = !!short(query);
  return tools("Ausgaben") +
    (t.out
      ? `<div class="dashboard-grid">${breakdown(t)}${spendingHistory(scope)}</div>`
      : block(
          `<h2>Keine Ausgaben für ${label(query.time)}</h2>` +
            (filtered
              ? B("reset", "Filter zurücksetzen", "link")
              : B("inbox", "Buchungen importieren", "link")),
          "spend-card",
        )) +
    (!filtered && t.out ? insightSlot(query.time, "home") : "");
}
function wealthCard() {
  const bal = balances(query.time, query);
  const m = endMonth();
  const range = Array.from({ length: 12 }, (_, i) => shift(m, i - 11));
  const values = range.map((time) => balances(time, query).value);
  const first = values.findIndex((v) => v !== null);
  return block(
    `<div class="spread wrap"><h3>Eigenes Vermögen</h3>${B("wealth", "Gesamtverlauf", "link")}</div>
    <div class="metric">${bal.value === null ? "–" : eur(bal.value)}</div>` +
      (bal.foreign ? pair("Fremdanteile",eur(bal.foreign)) : "") +
      noted(
        bal.list.filter((x) => x.balance !== null).length +
          " von " +
          bal.list.length +
          " Konten mit Saldo · " +
          bal.list.filter(
            (x) => x.balance !== null && !x.day.startsWith(query.time),
          ).length +
          " ältere Stände",
      ) +
      (first >= 0 && first < 11
        ? trend(
            values.slice(first),
            range.slice(first).map(label),
            "Vermögensverlauf",
          )
        : noted("Letzte bekannte Salden")),
    "wealth",
  );
}
function summaryValue(name, value) {
  return `<span>${name}</span><strong${value.length > 11 ? ' class="summary-long"' : ""}>${value}</strong>`;
}
function breakdown(t, action = "spend") {
  const amounts = new Map();
  for (const row of t.rows) {
    if (row.t === "Ausgabe")
      amounts.set(row.c, (amounts.get(row.c) || 0) + Math.round(row.n * 100));
  }
  const groups = [...amounts].sort((a, b) => b[1] - a[1]);
  const top = groups.slice(0, 5);
  const remaining = groups.slice(top.length);
  const peak = groups[0]?.[1] || 1;
  const entry = ([name, cents]) =>
    amountBar(
      action + ":" + encodeURIComponent(name),
      name, cents, peak,
      "category-line",
    );
  return block(
    `<div class="dashboard-card-heading"><h2>Wofür Geld rausgeht</h2><span class="spend-total">${eur(t.out)} gebucht</span></div>
    <div class="ranking">${top.map(entry).join("")}
    ${remaining.length ? `<details><summary><span>Weitere ${remaining.length} Kategorien</span><strong>${flowMoney(sum(remaining.map(([, cents]) => cents)))}</strong></summary>${remaining.map(entry).join("")}</details>` : ""}</div>
    ${action === "spend" ? B("all-spend", "Alle Ausgaben" + icon("forward"), "link") : ""}`,
    "spend-card",
  );
}
function spendingHistory(q = query, action = "period") {
  const annualView = q.time.length === 4;
  const periods = Array.from({ length: 6 }, (_, i) =>
    annualView ? String(+q.time - 5 + i) : shift(q.time, i - 5),
  );
  const values = periods.map((time) => totals({ ...q, time }).out);
  const peak = Math.max(1, ...values);
  const delta = money(values[5] - values[4]);
  const comparison = annualView ? "Vorjahr" : "Vormonat";
  const lastDay = data.at(-1)?.day;
  const asOf = lastDay?.startsWith(q.time)
    ? "Buchungen bis " + contactDay(lastDay)
    : "Gebuchte Ausgaben";

  return block(
    `<h2>Ausgabenverlauf</h2>
    <small>${asOf}</small>
    <p class="gap">${values[4] ? `<b>${eur(Math.abs(delta))}</b> ${delta >= 0 ? "mehr" : "weniger"} als im ${comparison}` : `Keine Ausgaben im ${comparison} erfasst`}</p>
    <div class="history-bars">${periods
      .map((time, i) => {
        const caption = annualView ? time : label(time).split(" ")[0];
        const hint = esc(label(time) + " · " + eur(values[i]));
        return `<button type="button" data-go="${action}:${time}" title="${hint}" aria-label="${hint}" ${times.includes(time) ? "" : "disabled"}>
        <span><i style="height:${(values[i] * 100) / peak}%"></i></span>${caption}</button>`;
      })
      .join("")}</div>`,
    "spending-history",
  );
}
