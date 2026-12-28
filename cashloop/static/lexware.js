let lexYear = "",
  lexMonth = "";
function lexTotals(lines) {
  const totals = { revenue: 0, other: 0, cost: 0, asset: 0, review: 0 };
  for (const line of lines) totals[line.kind] += line.amount;
  return { ...totals, result: totals.revenue + totals.other - totals.cost };
}
function lexMonths(lines, year) {
  const values = months.map((label, i) => {
    const mm = String(i + 1).padStart(2, "0");
    return {
      label,
      mm,
      ...lexTotals(lines.filter((x) => x.day.startsWith(year + "-" + mm))),
    };
  });
  const max = Math.max(
    1,
    ...values.flatMap((v) => [Math.abs(v.revenue), Math.abs(v.cost)]),
  );
  const bar = (n, cls) =>
    '<i class="' +
    cls +
    '" style="height:' +
    (100 * Math.max(0, n)) / max +
    '%"></i>';
  return (
    '<div class="lex-chart" aria-label="Umsatz und Kosten je Monat">' +
    values
      .map((x) => {
        const title =
          x.label +
          " · Umsatz " +
          flowMoney(x.revenue) +
          " · Kosten " +
          flowMoney(x.cost);
        return (
          '<button type="button" data-lex-month="' +
          x.mm +
          '" title="' +
          title +
          '" aria-label="' +
          title +
          '" aria-pressed="' +
          (x.mm === lexMonth) +
          '"><span>' +
          bar(x.revenue, "revenue") +
          bar(x.cost, "cost") +
          "</span><small>" +
          x.label +
          "</small></button>"
        );
      })
      .join("") +
    "</div>"
  );
}
function lexCosts(lines) {
  const accounts = new Map();
  for (const x of lines.filter((l) => l.kind === "cost")) {
    if (!accounts.has(x.account))
      accounts.set(x.account, { name: x.name, rows: [], total: 0 });
    const group = accounts.get(x.account);
    group.rows.push(x);
    group.total += x.amount;
  }
  return (
    [...accounts.entries()]
      .sort((a, b) => b[1].total - a[1].total)
      .map(
        ([code, x]) =>
          "<details><summary>" +
          pair(esc(code + " · " + x.name), flowMoney(x.total)) +
          "</summary>" +
          x.rows
            .map((r) =>
              pair(
                contactDay(r.day) + " · " + esc(r.number),
                flowMoney(r.amount),
              ),
            )
            .join("") +
          "</details>",
      )
      .join("") || noted("Keine Kosten gebucht.")
  );
}
function lexPanel(sections, bills) {
  const years = [...new Set(sections.map((s) => s.year))].sort().reverse();
  if (!years.length) return "";
  if (!years.includes(lexYear)) {
    lexYear = years[0];
    lexMonth = "";
  }
  const period = lexYear + (lexMonth ? "-" + lexMonth : "");
  const byDate = (x) => x.day.startsWith(period);
  const ledger = sections.find(
    (s) => s.year === lexYear && s.kind === "konten",
  );
  const incoming = sections.find((s) => s.year === lexYear && s.kind === "re");
  const all = ledger?.ledger || [],
    lines = all.filter(byDate),
    t = lexTotals(lines);
  const expenses = (incoming?.expenses || []).filter(byDate);
  const review = expenses.filter(
    (e) => e.category.toLowerCase() === "zu prüfen",
  );
  const out = bills.filter((b) => b.customer && byDate(b));
  const amount = (rows, fn) => flowMoney(sum(rows.map(fn)));
  const gross = (x) => x.gross,
    net = (x) => x.gross - x.tax;
  const picker = (id, label, pairs, selected) =>
    '<select id="' +
    id +
    '" aria-label="' +
    label +
    '">' +
    pairs
      .map(
        ([value, name]) =>
          '<option value="' +
          esc(value) +
          '" ' +
          (value === selected ? "selected" : "") +
          ">" +
          esc(name) +
          "</option>",
      )
      .join("") +
    "</select>";
  const header =
    '<div class="spread lex-head"><h2>Lexware Office</h2><div>' +
    picker(
      "lex-year",
      "Geschäftsjahr",
      years.map((y) => [y, y]),
      lexYear,
    ) +
    picker(
      "lex-month",
      "Berichtsmonat",
      [
        ["", "Gesamtjahr"],
        ...months.map((m, i) => [String(i + 1).padStart(2, "0"), m]),
      ],
      lexMonth,
    ) +
    "</div></div>";
  const metric = (label, v) =>
    "<div><small>" +
    label +
    "</small><strong>" +
    flowMoney(v) +
    "</strong></div>";
  const result = ledger
    ? '<div class="lex-metrics">' +
      metric("Nettoumsatz", t.revenue) +
      metric("Betriebliche Kosten", t.cost) +
      metric("Betriebsergebnis", t.result) +
      "</div>" +
      '<div class="lex-legend"><span>Umsatz</span><span>Kosten</span><small>Monat auswählen</small></div>' +
      lexMonths(all, lexYear) +
      noted(
        "SKR04 · Buchungsdatum · Umsatz plus " +
          flowMoney(t.other) +
          " sonstige Erträge abzüglich Kosten. Vorläufiger Stand laut Export. Keine Steuerberechnung.",
      ) +
      (t.review || review.length
        ? '<div class="lex-alert"><b>' +
          flowMoney(t.review) +
          " auf Konto 1370</b> · Durchlaufende Posten sind im Ergebnis nicht enthalten." +
          (review.length
            ? " " + review.length + " Belege zur Prüfung unten."
            : "") +
          "</div>"
        : "") +
      "<details><summary>Kosten nach Konto</summary>" +
      lexCosts(lines) +
      "</details>" +
      "<details><summary>Ergebnis nachvollziehen</summary>" +
      pair("Umsatz", flowMoney(t.revenue)) +
      pair("Sonstige Erträge", flowMoney(t.other)) +
      pair("Kosten", flowMoney(-t.cost)) +
      pair("Betriebsergebnis", flowMoney(t.result)) +
      pair("Separat · Anlagekonten", flowMoney(t.asset)) +
      pair("Separat · Durchlaufende Posten", flowMoney(t.review)) +
      noted(
        "Kosten aus Kontenklassen 5 und 6. Anlagen und ungeklärte Posten zählen separat. Die Beleglisten und Bankumsätze werden nicht nochmals addiert.",
      ) +
      "</details>"
    : noted(
        "Für Umsatz und Kosten fehlt der Jahreskontenexport für " +
          lexYear +
          ".",
      );
  const rows = (entries) =>
    entries
      .slice()
      .sort((a, b) => b.day.localeCompare(a.day))
      .map((x) =>
        pair(
          esc(x.party) +
            "<small>" +
            contactDay(x.day) +
            " · " +
            esc(x.number) +
            " · " +
            esc(x.category) +
            (x.paidOn ? "" : " · Bezahldatum fehlt") +
            "</small>",
          flowMoney(net(x)),
        ),
      )
      .join("");
  const detail =
    (review.length
      ? "<details><summary>Zu prüfen · " +
        review.length +
        " Eingangsbelege · " +
        amount(review, net) +
        " netto</summary>" +
        rows(review) +
        "</details>"
      : "") +
    (incoming
      ? "<details><summary>Eingangsbelege · " +
        expenses.length +
        "</summary>" +
        pair("Brutto", amount(expenses, gross)) +
        pair(
          "Steuer laut Belegen",
          amount(expenses, (x) => x.tax),
        ) +
        pair("Netto inkl. Anlagen und Prüffällen", amount(expenses, net)) +
        noted(
          "Einzelbeträge netto nach Belegdatum, einschließlich Gutschriften.",
        ) +
        rows(expenses) +
        "</details>"
      : "") +
    (out.length
      ? "<details><summary>Ausgangsrechnungen · " +
        out.length +
        "</summary>" +
        pair("Brutto", amount(out, gross)) +
        (out.every((x) => x.tax != null)
          ? pair(
              "Steuer laut Belegen",
              amount(out, (x) => x.tax),
            ) + pair("Netto nach Rechnungsdatum", amount(out, net))
          : "") +
        pair(
          "Ohne Bezahldatum · brutto",
          amount(
            out.filter((x) => !x.paidOn),
            gross,
          ),
        ) +
        out
          .map((x) =>
            pair(
              esc(x.party) +
                "<small>" +
                contactDay(x.day) +
                " · " +
                esc(x.number) +
                "</small>",
              flowMoney(x.gross),
            ),
          )
          .join("") +
        "</details>"
      : "");
  return block(header + result + detail, "lex-panel");
}
async function mountLexReport() {
  const root = document.getElementById("lex-report");
  if (!root) return;
  try {
    const result = await api("lexware");
    if (!root.isConnected || result.uid !== state.uid) return;
    const draw = () =>
      (root.innerHTML = lexPanel(result.sections, u.invoices || []));
    root.addEventListener("change", (e) => {
      if (e.target.id === "lex-year") {
        lexYear = e.target.value;
        lexMonth = "";
      } else if (e.target.id === "lex-month") lexMonth = e.target.value;
      else return;
      draw();
      document.getElementById(e.target.id)?.focus({ preventScroll: true });
    });
    root.addEventListener("click", (e) => {
      const button = e.target.closest("[data-lex-month]");
      if (!button) return;
      const value = button.dataset.lexMonth;
      lexMonth = value === lexMonth ? "" : value;
      draw();
      root
        .querySelector('[data-lex-month="' + value + '"]')
        ?.focus({ preventScroll: true });
    });
    draw();
  } catch (e) {
    if (root.isConnected)
      root.textContent = "Lexware-Auswertung nicht verfügbar. " + e.message;
  }
}
