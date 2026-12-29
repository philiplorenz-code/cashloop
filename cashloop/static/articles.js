let articleList;
function articleStatus(item, bills, credits, today) {
  const stage = item.Status === "Veröffentlicht" ? "" : item.Status || "Status unklar";
  const matches = bills.filter((b) => item.Number && b.number === item.Number);
  if (matches.length !== 1)
    return { status: stage || (!item.Number ? "Rechnung fehlt" : "Zuordnung prüfen") };
  const bill = matches[0];
  const p = invoiceProgress(bill, credits, today);
  return { status: stage || p.status, bill, p };
}
function articleTimeline(item, record, bill, credits, today) {
  const links = [...new Set(bill?.links || [])].map(id => credits.get(id));
  const settled = links.length && links.every(x => x?.day && x.day <= today && x.amount > 0)
    && sum(links.map(x => x.amount)) === bill.gross;
  const paid = settled ? links.map(x => x.day).sort().at(-1) : "";
  const published = item.Status === "Veröffentlicht" && item.Published <= today ? item.Published : "";
  const dates = [record.Commissioned, record.Submitted, published, paid];
  const elapsed = (a,b) => a && b ? (Date.parse(b) - Date.parse(a)) / 86400000 : null;
  return {dates, gaps: dates.slice(1).map((day,i) => elapsed(dates[i],day)),
    total: elapsed(dates[0], paid)};
}

function articleHistory(item, record, bill, credits, today) {
  const {dates, gaps, total} = articleTimeline(item, record, bill, credits, today);
  const duration = n => Math.abs(n) + (Math.abs(n) === 1 ? " Tag" : " Tage");
  const labels = ["Beauftragt", "Abgegeben", "Veröffentlicht", "Geldeingang · Bank"];
  return dates.map((day,i) => {
    const gap = gaps[i-1];
    const span = gap == null ? "" : gap < 0
      ? (i === 3 ? " · " + duration(gap) + " vor Veröffentlichung" : " · Reihenfolge prüfen")
      : " · +" + duration(gap);
    return pair(labels[i], day ? esc(contactDay(day) + span) : "–");
  }).join("") + (bill?.paidOn && !dates[3] ? pair("Bezahlt laut Lexware", esc(contactDay(bill.paidOn))) : "")
    + (total == null ? "" : pair("Auftrag bis Geldeingang", total < 0 ? "Zuordnung prüfen" : duration(total)));
}

function articles() {
  const top = head("Artikelabrechnung", B("invoices", "Rechnungen"));
  if (!articleList) return top + noted("Artikel werden geladen …");
  const list = articleList,
    rows = (list.Rows || []).map((item, index) => {
      const record = list.Records?.[item.ID] || {};
      return {...item, index, record, Number: item.Number || record.Invoice || ""};
    }),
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
 ${articleHistory(item, item.record, bill, credits, state.today)}
 ${bill ? (counts.get(item.Number) > 1 ? noted("Sammelrechnung · Beträge gelten für die gesamte Rechnung.") : "") + pair("Brutto", flowMoney(bill.gross)) + pair("Bankabgleich", flowMoney(p.paid)) + p.links.map((id) => (credits.has(id) ? pair(contactDay(credits.get(id).day), flowMoney(credits.get(id).amount)) : noted("Zahlung prüfen"))).join("") : noted(item.Number ? "Rechnungsnummer und Exportzeitraum prüfen." : "Rechnungsnummer in Notion oder hier ergänzen.")}
 <form data-record="${item.index}">
 ${taxField("Commissioned", "Auftrag angenommen", item.record.Commissioned, 'type="date"')}
 ${taxField("Submitted", "Manuskript versandt", item.record.Submitted, 'type="date"')}
 ${list.Rows[item.index].Number ? noted("Rechnungsnummer aus Notion hat Vorrang.") : taxField("Invoice","Rechnungsnummer",item.record.Invoice,'maxlength="90"')}
 ${save("In Cashloop speichern")}</form>
 ${B("article-hide:" + item.index, list.Hidden?.[item.ID] ? "Wieder einblenden" : "Ohne Honorar oder geprüft · ausblenden", "link")}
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
 ${list.Source ? actions(B("article-sync", "Jetzt aktualisieren", "primary"), B("article-clear", "Verbindung und Artikeldaten löschen", "link")) : ""}
 ${content || noted("Keine Artikel geladen.")}`),
      block(`<h2>Central Intelligence</h2>
 ${noted("Nur Lesezugriff auf Notion-IDs, Verlag, Termine und Zahlungsstatus sichtbarer Artikel. Keine Beträge, Rechnungsnummern oder Buchungstexte. Bei aktiver Freigabe aktualisiert Cashloop Notion alle sechs Stunden lesend.")}
 ${list.Source ? actions(B("article-grant", list.Central ? "Leseschlüssel ersetzen" : "Leseschlüssel erstellen", "primary"), list.Central ? B("article-revoke", "Zugriff sperren", "link") : "") : noted("Zuerst Notion verbinden.")}
 ${list.ReadKey ? `<div class="copy-field"><button type="button" class="copy-value" data-copy="central-read">Leseschlüssel kopieren</button>
 <details><summary>Einmalig anzeigen</summary><code id="central-read">${esc(list.ReadKey)}</code></details><p role="status" id="copy-status"></p></div>` : ""}
 <h2>Notion verbinden</h2>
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
    !confirm("Notion-Verbindung, Artikel und alle lokal erfassten Termine und Rechnungsnummern für dieses Profil löschen?")
  )
    return;
  if (op === "grant" && !confirm("Central Intelligence Lesezugriff erlauben? Ein bisheriger Leseschlüssel wird ungültig.")) return;
  const uid = state.uid;
  const result = await api("articles/" + op, {
    Rev: articleList.Rev,
    Page: articleList.Rows?.[index]?.ID,
    ...(op === "record" ? articleList.Records?.[articleList.Rows[index].ID] : {}),
    ...(form ? Object.fromEntries(new FormData(form)) : {}),
  });
  if (page === "articles" && state.uid === uid) articleList = result;
}
