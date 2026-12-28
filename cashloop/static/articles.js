let articleList;
function articleStatus(item, bills, credits, today) {
  if (item.Status !== "Veröffentlicht")
    return { status: item.Status || "Status unklar" };
  const matches = bills.filter((b) => item.Number && b.number === item.Number);
  if (matches.length !== 1)
    return { status: !item.Number ? "Rechnung fehlt" : "Zuordnung prüfen" };
  const bill = matches[0];
  const p = invoiceProgress(bill, credits, today);
  return { status: p.status, bill, p };
}
function articles() {
  const top = head("Artikelabrechnung", B("invoices", "Rechnungen"));
  if (!articleList) return top + noted("Artikel werden geladen …");
  const list = articleList,
    rows = list.Rows || [],
    bills = u.invoices || [];
  const credits = new Map(
    data.filter((b) => b.amount > 0).map((b) => [b.id, b]),
  );
  const counts = new Map();
  for (const row of rows)
    counts.set(row.Number, (counts.get(row.Number) || 0) + 1);
  const items = rows.map((item) => ({
    item,
    ...articleStatus(item, bills, credits, state.today),
  }));
  const billDates = bills.map((b) => b.day).sort();
  const range = billDates.length
    ? contactDay(billDates[0]) + " bis " + contactDay(billDates.at(-1))
    : "Noch keine Rechnungen";
  const renderItem = ({
    item,
    status,
    bill,
    p,
  }) => `<details class="item"><summary>${esc(item.Title || "Ohne Titel")} · <b>${esc(status)}</b></summary>
 ${pair("Notion", esc(item.Status || "–"))}${pair("Rechnung", esc(item.Number || "–"))}
 ${bill ? (counts.get(item.Number) > 1 ? noted("Sammelrechnung · Beträge gelten für die gesamte Rechnung.") : "") + pair("Brutto", flowMoney(bill.gross)) + pair("Bankabgleich", flowMoney(p.paid)) + p.links.map((id) => (credits.has(id) ? pair(contactDay(credits.get(id).day), flowMoney(credits.get(id).amount)) : noted("Zahlung prüfen"))).join("") : noted(item.Number ? "Rechnungsnummer und Exportzeitraum prüfen." : "Rechnungsnummer in Notion ergänzen.")}
 ${B("article-hide:" + rows.indexOf(item), list.Hidden?.[item.ID] ? "Wieder einblenden" : "Ohne Honorar oder geprüft · ausblenden", "link")}
 </details>`;
  const active = items.filter((x) => !list.Hidden?.[x.item.ID]);
  const hidden = items.filter((x) => list.Hidden?.[x.item.ID]);
  const content =
    active.map(renderItem).join("") +
    (hidden.length
      ? `<details><summary>Ausgeblendet · ${hidden.length}</summary>${hidden.map(renderItem).join("")}</details>`
      : "");
  return (
    top +
    `<div class="tax-panel">` +
    grid(
      block(`<h2>Veröffentlichungen</h2>${noted("Abgleich über die exakte Rechnungsnummer, Stand " + (list.Updated ? contactDay(list.Updated) : "noch kein Abruf") + ". Die Bankzahlungen stammen aus bestätigten Zuordnungen.")}
 ${noted("Rechnungsdaten in Cashloop · " + range)}
 ${list.Source ? actions(B("article-sync", "Jetzt aktualisieren", "primary"), B("article-clear", "Verbindung und Artikel löschen", "link")) : ""}
 ${content || noted("Keine Artikel geladen.")}`),
      block(`<h2>Notion verbinden</h2>
 ${noted("Eine interne Integration mit Leserechten nur für die Artikeldatenbank freigeben. Der Status „Veröffentlicht“ startet die Prüfung.")}
 <form data-articles autocomplete="off">
 ${taxField("Source", "Datenquellen-ID", list.Source, "required")}
 ${taxField("StatusField", "Status- oder Auswahlspalte", list.StatusField || "Status", "required")}
 ${taxField("NumberField", "Textspalte", list.NumberField || "Rechnungsnummer", "required")}
 ${taxField("Key", "Notion-Token", "", "required type=password autocomplete=new-password")}
 ${save("Verbinden und Artikel abrufen")}</form>`),
    ) +
    "</div>"
  );
}
async function mountArticles() {
  if (articleList) return;
  const uid = state.uid;
  try {
    const result = await api("articles/load", {});
    if (page === "articles" && state.uid === uid) {
      articleList = result;
      render();
    }
  } catch (e) {
    if (page === "articles")
      app.insertAdjacentHTML("beforeend", noted(esc(e.message)));
  }
}
async function articleUpdate(op, form, index) {
  if (
    op === "clear" &&
    !confirm("Notion-Verbindung und lokale Artikel für dieses Profil löschen?")
  )
    return;
  articleList = await api("articles/" + op, {
    Rev: articleList.Rev,
    Page: articleList.Rows?.[index]?.ID,
    ...(form ? Object.fromEntries(new FormData(form)) : {}),
  });
}
