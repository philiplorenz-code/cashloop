// Startseite, Widget-Konfigurator und Abfrageformular
const tools = (t, extra = "") => {
  const criteria = [
    short(query),
    query.measure === "Automatisch" ? "" : query.measure,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    head(
      t,
      `<div class="row query-tools">${periods(query)}${B("filter", icon("filter") + "Filter", criteria ? "selected-filter" : "")}${extra}</div>`,
    ) +
    (criteria
      ? `<div class="filter-note"><span>${esc(criteria)}</span>${B("reset", "Zurücksetzen", "link")}</div>`
      : "")
  );
};
function widget(q, i) {
  const v = q.follow ? { ...q, time: query.time } : q,
    t = totals(v);
  return block(
    `<div class="spread widget-heading"><h3>${esc(q.name)}</h3>${B("editw:" + i, "Bearbeiten", "link")}</div>${kpi(t.metric, t.rows.length ? eur(t.amount) : "–", esc(label(v.time)) + " · " + (q.follow ? "Folgt Zeitraum" : "Fixiert"))}${q.chart === "Balken" ? bars(groupValues(v)) : ""}${actions(B("load:" + i, "Ansehen ↗", "link"), i ? B("up:" + i, "Nach oben", "bare") : "", B("remove:" + i, "Entfernen", "bare"))}`,
    q.size === "Breit" ? "wide" : "",
  );
}
const metricOptions = ["Automatisch", "Einnahmen", "Ausgaben", "Überschuss"],
  groupOptions = [
    "Kategorie",
    "Monat",
    "Kontakt",
    "Gegenpartei",
    "Bank",
    "Konto",
  ];
let advanced = false;
function applyLabel(t) {
  return "Anwenden (" + t.rows.length.toLocaleString("de-DE") + ")";
}
function filterQuery() {
  return edit === -2 && previous === "spending"
    ? { ...draft, type: "Ausgabe", measure: "Ausgaben" }
    : draft;
}
function filters() {
  const preview = filterQuery();
  const t = totals(preview);
  const list = (index) => [
    "Alle",
    ...[
      ...new Set(
        data
          .filter((x) => draft.role === "Alle" || x.r === draft.role)
          .map((x) => (index ? x.c : x.p)),
      ),
    ].sort((a, b) => a.localeCompare(b, "de")),
  ];
  const codes = [
    "Alle",
    ...new Set([
      ...Object.values(u.codes),
      ...(draft.code !== "Alle" ? [draft.code] : []),
    ]),
  ];
  const contacts = new Map();
  for (const x of data) {
    const name = contactName(x.party, u.contactNames);
    if (name !== "Ohne Name") contacts.set(contactKey(name), name);
  }
  if (draft.contact && draft.contact !== "Alle")
    contacts.set(contactKey(draft.contact), draft.contact);
  const widgetMode = edit !== -2;
  const spendingMode = !widgetMode && previous === "spending";
  const widgetFields = `<div class="form compactform widget-fields">
    ${field("Widget-Titel", `<input maxlength="32" data-key="name" value="${esc(draft.name || "")}" placeholder="${title(draft)}">`)}
    ${control("chart", "Ansicht", ["Balken", "Kennzahl"])}
    ${control("size", "Breite", ["Halb", "Breit"])}
    ${control("period", "Zeitbezug", ["Fixieren", "Startseite folgen"])}
  </div>`;
  return (
    head(
      widgetMode ? "Widget gestalten" : "Filter",
      B("cancel", "Abbrechen", "link"),
    ) +
    block(
      `${widgetMode ? widgetFields : ""}
      <div class="form compactform">
        ${field("Zeitraum", periods(draft))}
        ${spendingMode ? "" : control("type", "Zahlungsart", ["Alle", "Einnahme", "Ausgabe"])}
        ${control("category", "Kategorie", list(3))}
        ${control("bank", "Bank", bankOptions(draft))}
        ${accountTagFilter(draft)}
        ${accountPicker(draft)}
      </div>
      <details id="more" class="gap" ${advanced ? "open" : ""}>
        <summary>Weitere Filter und Gruppierung</summary>
        <div class="form gap">
          ${control("contact", "Kontakt (zusammengefasst)", ["Alle", ...[...contacts.values()].sort((a, b) => a.localeCompare(b, "de"))])}
          ${control("party", "Name in der Buchung", list(0))}
          ${control("role", "Rolle", ["Alle", "Kunde", "Lieferant", "Privat"])}
          ${control("scope", "Bereich", ["Alle", "Privat", "Gewerbe"])}
          ${control("code", "Codewort", codes)}
          ${field("Ab Betrag (€)", `<input type="number" inputmode="decimal" step="0.01" data-key="min" value="${esc(draft.min)}" min="0" placeholder="0">`)}
          ${spendingMode ? "" : control("group", "Gruppieren nach", groupOptions)}
          ${spendingMode ? "" : control("measure", "Kennzahl", metricOptions)}
        </div>
      </details>
      ${result(preview, t)}
      ${widgetMode ? `<div id="previewBars">${draft.chart === "Balken" ? bars(groupValues(draft)) : ""}</div>` : ""}
      `,
      "query-form",
    ) +
    `<div class="query-actions" role="group" aria-label="Filteraktionen">
        ${B("clear", "Zurücksetzen", "link")}
        ${widgetMode ? B("save", edit >= 0 ? "Speichern" : "Widget speichern", "primary") : B("apply", applyLabel(t), "primary")}
      </div>`
  );
}
function configure(base, index = -1) {
  advanced = [
    "scope",
    "party",
    "role",
    "contact",
    "code",
    "min",
    "group",
    "measure",
  ].some((k) => base[k] && base[k] !== empty[k]);
  edit = index;
  draft = { chart: "Balken", size: "Halb", period: "Fixieren", ...base };
  if (page !== "filter") previous = page;
  page = "filter";
}
function analysis() {
  const list = mode === "Buchungen";
  const t = totals(query);
  const tabs = ["Grafik", "Buchungen"]
    .map(
      (s) =>
        `<button type="button" data-go="mode:${s}" aria-pressed="${mode === s}" class="${mode === s ? "active" : ""}">${s}</button>`,
    )
    .join("");
  return (
    tools(list ? "Buchungen" : "Analyse") +
    block(
      `<div class="analysis-top">
      <div class="pillset" role="group" aria-label="Ansicht">${tabs}</div>
      <div class="row">
        ${B("chat-filter", icon("chat") + "Im Chat öffnen", "link")}
        ${B("configure", icon("add") + "Als Widget speichern", "link")}
      </div>
    </div>
    <div class="spread wrap analysis-value">
      <div>${kpi(t.metric, t.rows.length ? eur(t.amount) : "–", t.rows.length.toLocaleString("de-DE") + (t.rows.length === 1 ? " Buchung" : " Buchungen"))}</div>
      ${list ? "" : field("Gruppieren nach", options("group", groupOptions, query.group, "Gruppierung"))}
    </div>
    ${list ? rows(query) : bars(groupValues(query))}`,
      list ? "analysis-panel analysis-ledger" : "analysis-panel analysis-chart",
    )
  );
}
