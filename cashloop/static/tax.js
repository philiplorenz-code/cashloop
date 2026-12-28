let taxHint;
let taxDesk,
  taxBank,
  taxYear,
  taxTab = "tasks",
  taxFocus = "",
  taxText = "",
  taxSource = "";
const taxField = (name, title, value = "", attrs = "") =>
  field(title, `<input name="${name}" value="${esc(value ?? "")}" ${attrs}>`);
const taxPick = (name, title, choices, value) =>
  field(
    title,
    `<select name="${name}">${choices.map(([id, text]) => `<option value="${esc(id)}" ${id === value ? "selected" : ""}>${esc(text)}</option>`).join("")}</select>`,
  );
const taxToggle = (name, title, checked) =>
  `<label class="cal-option"><input type="checkbox" name="${name}" ${checked ? "checked" : ""}>${title}</label>`;
const taxMoney = (n) => (n == null ? "offen" : flowMoney(n));
const taxDateLabel = (d) => (d ? contactDay(d) : "Frist unklar");
function taxReminder() {
  const next = state.taxNext;
  return next
    ? `<div class="notice">${B("tax-open:" + next.ID, esc(next.Title) + " · " + taxDateLabel(next.Due), "link")}</div>`
    : "";
}
function taxPanel() {
  if (!taxDesk) return noted("Steuervorgänge werden geladen …");
  return `<div class="tax-panel">${actions(
    ...[
      ["tasks", "Aufgaben"],
      ["check", "Quartalscheck"],
      ["docs", "ADDISON & Belege"],
      ["office", "Kanzlei"],
    ].map(([key, title]) =>
      B("tax-tab:" + key, title, taxTab === key ? "primary" : ""),
    ),
  )}
 ${{ tasks: taxTasks, check: taxCheck, docs: taxDocuments, office: taxOffice }[taxTab]()}</div>`;
}
function taxes() {
  return head("Steuern") + taxPanel();
}
async function mountTaxes() {
  if (taxDesk) return;
  const uid = state.uid;
  try {
    const [desk, bank] = await Promise.all([api("tax/load", {}), api("bunq")]);
    if (page !== "taxes" || state.uid !== uid) return;
    taxDesk = desk;
    taxBank = bank;
    taxYear ??= Number(state.today.slice(0, 4));
    render();
  } catch (e) {
    if (page === "taxes")
      app.insertAdjacentHTML("beforeend", noted(esc(e.message)));
  }
}
const taxCases = () => taxDesk.Cases || [];
function taxTasks() {
  const v = taxCases().find((x) => x.ID === taxFocus) || taxHint || {};
  const items = taxCases()
    .slice()
    .sort((a, b) => (a.Due || "9999").localeCompare(b.Due || "9999"));
  const group = (x) =>
    x.Owner === "Erledigt" ? x.Owner : x.Due ? x.Owner : "Frist unklar";
  const list = ["Bei mir", "Bei der Kanzlei", "Frist unklar", "Erledigt"]
    .map((k) => {
      const rows = items.filter((x) => group(x) === k);
      return rows.length
        ? `<h2>${k} · ${rows.length}</h2>${rows.map((x) => `<div class="item"><div class="spread wrap">${B("tax-open:" + x.ID, esc(x.Title), "link")}<b>${taxDateLabel(x.Due)}</b></div><small>${x.Year} · ${x.Owner} · ${esc(x.Proof || "Nachweis offen")}</small></div>`).join("")}`
        : "";
    })
    .join("");
  return grid(
    block(
      list ||
        "<h2>Noch keine Aufgaben</h2>" +
          noted(
            "Lege einen Vorgang an oder öffne einen Bescheid. Die Frist bleibt auch bei Übergabe an die Kanzlei bestehen.",
          ),
    ),
    block(`<form data-tax="case"><div class="spread wrap"><h2>${v.ID ? "Vorgang bearbeiten" : "Neue Aufgabe"}</h2>${v.ID ? B("tax-open", "Neu", "link") : ""}</div>
 ${taxField("Title", "Nächster Schritt", v.Title, 'required maxlength="180" placeholder="Vorauszahlung prüfen"')}
 <div class="form">${taxField("Year", "Steuerjahr", v.Year || taxYear, 'type="number" min="2000" max="2199" required')}
 ${taxPick(
   "Owner",
   "Zuständig",
   ["Bei mir", "Bei der Kanzlei", "Erledigt"].map((k) => [k, k]),
   v.Owner,
 )}
 ${taxField("Due", "Frist", v.Due, 'type="date"')}
 ${taxField("Source", "Quelle und Seite", v.Source ?? taxSource, 'maxlength="500"')}</div>
 ${taxField("Proof", "Unterlagen und Zahlungsnachweis", v.Proof, 'placeholder="Was fehlt noch?" maxlength="1000"')}
 ${taxField("Question", "Rückfrage an die Kanzlei", v.Question, 'maxlength="1000"')}
 <h3>Push vor der Frist</h3>
 ${actions(...[14, 7, 2, 0].map((n) => taxToggle("day" + n, n ? n + " Tage" : "Am Termin", v.Days?.includes(n))))}
 ${noted("Auf allen aktivierten Geräten, ohne Beträge oder Aufgabentitel.")}
 ${actions(save("Aufgabe speichern"), B("push", "Push einrichten", "link"), v.ID && v.Owner !== "Erledigt" ? B("tax-office:" + v.ID, "Kanzlei anfragen", "link") : "")}</form>`),
  );
}
function taxDocuments() {
  return block(`<h2>Bescheid oder Abrechnung lesen</h2>
 ${noted("In ADDISON Direkt unter „Von meiner Kanzlei“ die Dokumente öffnen und das PDF herunterladen. Auch Lohnabrechnungen und EÜR kannst du hier prüfen.")}
 <form data-tax="read"><label>PDF, Foto oder Textdatei<input required type="file" name="file" accept=".pdf,.txt,image/*"></label>${save("Lokal auslesen")}</form>
 ${noted("Cashloop verarbeitet die Datei auf deinem Server. Nur bestätigte Angaben werden gespeichert. Die Texterkennung kann sich irren.")}
 ${taxText ? `<h3>${esc(taxSource)}</h3>${taxHintList()}<pre>${esc(taxText)}</pre>${actions(B("tax-open", "Aufgabe mit Quelle anlegen"), B("tax-tab:check", "Werte prüfen"), B("tax-clear", "Text verwerfen", "link"))}` : ""}`);
}
function taxCheck() {
  const v = taxDesk.Plans[taxYear] || {};
  const euro = (key, text) =>
    taxField(
      key,
      text,
      v[key] == null ? "" : v[key] / 100,
      'type="number" step="0.01" placeholder="Unbekannt"',
    );
  const accounts = (taxBank.accounts || [])
    .filter((a) => taxBank.selected?.includes(a.id))
    .map((a) => [a.id, a.name + " · " + a.iban + " · " + flowMoney(a.balance)]);
  const quarters = state.calendar.dates.filter((q) =>
    q.key.startsWith(taxYear + "-"),
  );
  const history = (taxDesk.Reports || [])
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => r.Input.Year === taxYear)
    .reverse();
  return (
    `<div class="spread wrap gap"><h2>Einkommensteuer</h2><select aria-label="Steuerjahr" id="tax-year">${[...new Set(state.calendar.dates.map((q) => q.key.slice(0, 4)))].map((y) => `<option ${Number(y) === taxYear ? "selected" : ""}>${y}</option>`).join("")}</select></div>` +
    grid(
      block(`<form data-tax="check"><h2>Jahresannahmen</h2>
 ${noted("Bestätigte Jahreswerte in Euro. Leer bedeutet unbekannt. Das zu versteuernde Einkommen ist weder Brutto- noch Nettogehalt.")}
 ${euro("Base", "Zu versteuerndes Einkommen ohne Nebentätigkeit")}
 ${euro("Profit", "EÜR-Gewinn oder Verlust")}
 ${euro("WageTax", "Anrechenbare Lohnsteuer")}
 ${taxToggle("Joint", "Zusammenveranlagung", v.Joint)}
 ${taxField("Source", "Fundstellen laut Bescheid und Abrechnung", v.Source || taxSource, 'maxlength="400"')}
 ${taxText ? `<details><summary>Erkannten Text prüfen</summary><pre>${esc(taxText)}</pre></details>` : ""}
 ${taxPick("Reserve", "bunq-Konto nur für dieses Jahr", [["", "Kein Konto"], ...accounts], v.Reserve)}
 <h3>Vorauszahlungen</h3>
 ${noted("Nur bestätigte Zahlungen ans Finanzamt auswählen. Bei abweichenden Beträgen die Zuordnung offenlassen.")}
 ${quarters
   .map((q, i) => {
     const choices = data.filter(
       (x) =>
         x.day.startsWith(taxYear + "-") &&
         x.amount < 0 &&
         -x.amount === q.cents,
     );
     return taxPick(
       "q" + i,
       q.key + " · " + contactDay(q.day) + " · " + taxMoney(q.cents),
       [
         ["", "Kein Nachweis"],
         ...choices.map((x) => [
           x.id,
           contactDay(x.day) + " · " + x.party + " · " + x.account,
         ]),
       ],
       v.Payments?.[i],
     );
   })
   .join("")}
 ${B("tax-calendar", "Beträge im Kalender pflegen", "link")}
 ${taxToggle("Quarterly", "Im Steuerjahr quartalsweise prüfen", v.Quarterly)}
 ${taxToggle("AI", "Beim Speichern und quartalsweise Summen und Prüfliste an ChatGPT senden", v.AI)}
 ${save("Prüfen und Stand speichern")}</form>`),
      stack(
        block(`<h2>Prüfbericht</h2>${noted("Szenario nach § 32a EStG 2026 ohne Soli, Kirchensteuer, Sondertarife und weitere Anrechnungen. Lexware und Gehalt dienen zum Vergleich. Keine Steuererklärung.")}
 ${history.length ? taxResult(history[0], history[1]) : noted("Noch kein Datenstand für dieses Jahr.")}`),
        history.length > 1
          ? block(
              "<h2>Frühere Prüfungen</h2>" +
                history
                  .slice(1)
                  .map(
                    (entry) =>
                      `<details><summary>${contactDay(entry.r.Day)} · Stand ${entry.i + 1}</summary>${taxResult(entry)}</details>`,
                  )
                  .join(""),
            )
          : "",
      ),
    )
  );
}
function taxResult({ r, i }, prior) {
  const delta =
    r.Balance != null && prior?.r.Balance != null
      ? r.Balance - prior.r.Balance
      : null;
  return `<p>${r.Period} · ${contactDay(r.Day)} · Stand ${i + 1}</p>
 ${kpi(r.Balance < 0 ? "Mögliche Erstattung" : "Mögliche Nachzahlung", taxMoney(r.Balance == null ? null : Math.abs(r.Balance)), "Nach allen erfassten Vorauszahlungen")}
 ${delta != null ? pair("Änderung des Saldos", taxMoney(delta)) : ""}
 ${[
   ["Tarifliche Jahressteuer", r.Annual],
   ["Davon Effekt der Nebentätigkeit", r.Extra],
   ["Lohnsteuer", r.Input.WageTax],
   ["Vorauszahlungen bestätigt", r.Paid],
   ["Noch ohne Nachweis", r.Pending],
   ["bunq-Rücklage", r.Reserve],
   ["Deckungslücke inkl. offener Termine", r.Gap],
 ]
   .map(([k, n]) => pair(k, taxMoney(n)))
   .join("")}
 <details><summary>Quellen und Rechenweg</summary>
 ${pair("Gehaltseingänge laut Bank", taxMoney(r.Salary))}${pair("Lexware · SKR04", taxMoney(r.Ledger))}
 ${pair("Basis ohne Nebentätigkeit", taxMoney(r.Input.Base))}${pair("EÜR", taxMoney(r.Input.Profit))}
 ${noted(esc(r.Input.Source || "Quelle offen") + " · " + (r.Input.Joint ? "Splitting" : "Einzeltarif") + " · bunq " + esc(r.BankDate || "offen"))}
 ${noted("Tarif auf Basis plus EÜR, abzüglich Lohnsteuer und Vorauszahlungen. Für die Lücke zählen positive Nachzahlung und offene Termine abzüglich verfügbarer Rücklage.")}
 ${r.Quarters.map((q) => pair(q.key + " · " + contactDay(q.day), taxMoney(q.cents))).join("")}
 <a href="https://www.gesetze-im-internet.de/estg/__32a.html" rel="noreferrer" target="_blank">§ 32a EStG</a></details>
 ${r.Missing?.length ? "<h3>Zu prüfen</h3><ul>" + r.Missing.map((x, j) => "<li>" + esc(x) + " " + B("tax-missing:" + i + "-" + j, "Als Aufgabe", "link") + "</li>").join("") + "</ul>" : ""}
 ${r.Review ? "<h3>KI-Hinweise</h3><pre>" + esc(r.Review) + "</pre>" : B("tax-review:" + i, "Mit ChatGPT prüfen")}
 ${r.Input.AI && !r.Review ? noted("Keine KI-Prüfung gespeichert. Verbindung prüfen und bei Bedarf manuell auslösen.") : ""}`;
}

function taxOffice() {
  const open = taxCases().filter(
    (x) => x.Owner !== "Erledigt" || x.Messages?.length,
  );
  const v = open.find((x) => x.ID === taxFocus) || open[0];
  if (!v)
    return block(
      "<h2>Kanzlei</h2>" +
        noted("Lege zuerst eine offene Aufgabe an.") +
        B("tax-open", "Aufgabe anlegen"),
    );
  const messages = v.Messages || [],
    last = messages.at(-1),
    sent = messages.findLast((m) => m.To);
  const reminder = !last?.Watch && last?.Follow && last.Follow <= state.today;
  const draft = reminder
    ? "ich möchte an meine Anfrage vom " +
      contactDay(last.Day) +
      " erinnern. Gibt es hierzu bereits einen aktuellen Stand?"
    : "ich habe zum Steuerjahr " +
      v.Year +
      " eine Rückfrage.\n\n" +
      (v.Question ||
        "Könnten Sie mir bitte den aktuellen Stand zu „" +
          v.Title +
          "“ mitteilen?");
  return grid(
    block(`<h2>Offene Vorgänge</h2>${open.map((x) => `<div class="item">${B("tax-office:" + x.ID, esc(x.Title), x === v ? "primary" : "link")}${x.Messages?.at(-1)?.Follow ? noted("Nachfassen ab " + taxDateLabel(x.Messages.at(-1).Follow)) : ""}</div>`).join("")}
 <h3>Verlauf · ${esc(v.Title)}</h3>
 ${messages.map((m) => `<details><summary>${contactDay(m.Day)} · ${esc(m.Status)}</summary><small>${esc(m.To + " " + m.Subject)}</small><pre>${esc(m.Text)}</pre></details>`).join("")}
 ${
   v.Owner === "Erledigt"
     ? ""
     : `<form data-tax="reply"><input type="hidden" name="ID" value="${v.ID}"><label>Antwort oder offene Teilfrage<textarea name="Text" required maxlength="8000"></textarea></label>
 ${save("Antwort zuordnen")}${noted("Beendet die Erinnerung zur Anfrage. Die Aufgabe bleibt offen.")}</form>`
 }`),
    v.Owner === "Erledigt"
      ? block(noted("Vorgang erledigt."))
      : block(`<form data-tax="message"><h2>${reminder ? "Erinnerungsentwurf" : "Kanzlei anschreiben"}</h2>
 <input type="hidden" name="ID" value="${v.ID}">
 ${taxField("To", "Empfänger", sent?.To || state.taxFirm, 'type="email" required')}
 ${taxField("Subject", "Betreff", reminder ? "Re: " + last.Subject : "Rückfrage zum Steuerjahr " + v.Year, 'required maxlength="180"')}
 <label>Nachricht<textarea name="Text" required rows="10" maxlength="8000">Guten Tag,

${esc(draft)}

Vielen Dank und freundliche Grüße
${esc(state.name)}</textarea></label>
 ${taxField("Follow", "Ohne erfasste Antwort ab diesem Tag erinnern", null, 'type="date"')}
 ${state.taxFirm ? taxToggle("Auto", "Antwortpostfach prüfen und bei ausbleibender Antwort einmal automatisch an " + esc(state.taxFirm) + " nachfassen", false) : ""}
 ${last?.Watch ? B("tax-stop:" + v.ID, "Automatisches Nachfassen stoppen", "link") : ""}
 ${noted("Ohne automatische Freigabe erhältst du einen Entwurf und bei aktiviertem Push eine Erinnerung. Prüfe vor dem Versand dein Postfach. Keine Anhänge.")}
 ${actions(state.admin && state.connections.smtp && state.connections.verified ? '<button value="send" class="primary">Versand prüfen</button>' : noted("Direktversand benötigt Verwaltung, SMTP und eine bestätigte eigene Adresse."), '<button value="sent">Externen Versand vermerken</button>')}
 </form>`),
  );
}
async function taxSubmit(form, button) {
  const f = new FormData(form),
    v = Object.fromEntries(f),
    op = form.dataset.tax;
  let action = op,
    body = { Rev: taxDesk.Rev };
  if (op === "read") {
    const result = await api("policies/read", v.file);
    taxText = result.pages
      .map((t, i) => "Seite " + (i + 1) + "\n" + t)
      .join("\n\n");
    taxSource = v.file.name.slice(0, 150);
    taxHint = null;
    return;
  }
  if (op === "case") {
    body.Case = {
      ...v,
      ID: taxFocus,
      Year: +v.Year,
      Days: [14, 7, 2, 0].filter((n) => v["day" + n]),
    };
  } else if (op === "check") {
    const amount = (k) => (v[k] === "" ? null : Math.round(Number(v[k]) * 100));
    if (v.AI && !state.connections.ai)
      throw Error("ChatGPT zuerst verbinden oder KI-Prüfung abwählen.");
    if (v.AI && !v.Quarterly)
      throw Error(
        "Für automatische KI-Prüfung auch Quartalsprüfung aktivieren.",
      );
    body.Plan = {
      Year: taxYear,
      Base: amount("Base"),
      Profit: amount("Profit"),
      WageTax: amount("WageTax"),
      Joint: !!v.Joint,
      Quarterly: !!v.Quarterly,
      AI: !!v.AI,
      Reserve: v.Reserve,
      Source: v.Source,
      Payments: [0, 1, 2, 3].map((i) => v["q" + i] || ""),
    };
  } else {
    body.Case = { ID: v.ID };
    body.Message = v;
    taxFocus = v.ID;
    if (op === "message") {
      action = button?.value;
      if (v.Auto) {
        if (action !== "send" || !v.Follow || v.To !== state.taxFirm)
          throw Error(
            "Für automatisches Nachfassen bitte Kanzleiadresse und Datum prüfen und direkt versenden.",
          );
        if (
          !confirm(
            "Antwortpostfach für diese Anfrage prüfen und am " +
              contactDay(v.Follow) +
              " bei fehlender Antwort einmal diese Nachricht an " +
              v.To +
              " senden?\n\n" +
              state.taxFollowText,
          )
        )
          throw Error("Nachfassen nicht freigegeben.");
        body.Auto = true;
      }
      if (!["send", "sent"].includes(action)) throw Error("Versandart wählen.");
      if (
        !confirm(
          (action === "send"
            ? "Jetzt per E-Mail senden? Antwort an " +
              state.connections.verified
            : "Bereits extern versandt?") +
            "\n\n" +
            v.To +
            "\n" +
            v.Subject +
            "\n\n" +
            v.Text,
        )
      )
        throw Error("Entwurf bleibt geöffnet.");
      body.Approve = true;
    }
  }
  taxDesk = await api("tax/" + action, body);
  if (op === "case") {
    taxFocus = "";
    taxHint = null;
  }
  await refresh();
  toast =
    action === "send"
      ? taxCases()
          .find((x) => x.ID === v.ID)
          .Messages.at(-1).Status
      : "Gespeichert.";
}
async function taxClick(k) {
  const [action, arg] = k.split(":");
  if (action === "tax-hint") {
    const { day, page, line } = taxDateHints()[Number(arg)];
    taxFocus = "";
    taxHint = {
      Due: day,
      Title: "Bescheid prüfen",
      Source: taxSource + " · Seite " + page,
      Proof: line,
    };
    taxTab = "tasks";
    return;
  }
  taxHint = null;
  if (action === "tax-missing") {
    const [i, j] = arg.split("-").map(Number);
    const report = taxDesk.Reports[i],
      title = report.Missing[j];
    const existing = taxCases().find(
      (x) =>
        x.Title === title &&
        x.Year === report.Input.Year &&
        x.Owner !== "Erledigt",
    );
    if (!existing) {
      taxDesk = await api("tax/case", {
        Rev: taxDesk.Rev,
        Case: {
          Title: title,
          Year: report.Input.Year,
          Owner: "Bei mir",
          Source: "Quartalscheck " + report.Period + " · " + report.Day,
        },
      });
      await refresh();
    }
    taxFocus = existing?.ID || taxCases().at(-1).ID;
    taxTab = "tasks";
    return;
  }
  if (action === "tax-stop") {
    taxDesk = await api("tax/stop", { Rev: taxDesk.Rev, Case: { ID: arg } });
    return;
  }
  if (action === "tax-review") {
    if (
      !confirm(
        "Steuerjahr, Summen, Stichtag und Prüfliste an ChatGPT senden? Dokumente, Kontonamen und Freitext bleiben hier.",
      )
    )
      return;
    taxDesk = await api("tax/review", {
      Rev: taxDesk.Rev,
      Index: +arg,
      Approve: true,
    });
    return;
  }
  if (action === "tax-calendar") {
    calendarState.tools = "tax";
    calendarState.year = String(taxYear);
    page = "calendar";
    return;
  }
  if (action === "tax-clear") {
    taxText = taxSource = "";
    return;
  }
  if (action === "tax-tab") {
    taxTab = arg;
    return;
  }
  taxFocus = arg || "";
  taxTab = action === "tax-office" ? "office" : "tasks";
  page = "taxes";
}
// Labelled dates are suggestions only. Keep the line and page beside each date.
function taxDateHints() {
  const hints = [];
  let page = 1;
  for (const line of taxText.split("\n")) {
    const marker = line.match(/^Seite (\d+)$/);
    if (marker) {
      page = Number(marker[1]);
      continue;
    }
    if (
      !/fällig|frist|zu zahlen|zahlbar|spätestens|bis zum|überweisen/i.test(
        line,
      )
    )
      continue;
    for (const [, d, m, y] of line.matchAll(
      /\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/g,
    )) {
      const day = [y, m.padStart(2, "0"), d.padStart(2, "0")].join("-");
      const dt = new Date(day + "T12:00:00Z");
      if (!Number.isNaN(dt.getTime()) && dt.toISOString().startsWith(day))
        hints.push({ day, page, line: line.slice(0, 320) });
      if (hints.length === 20) return hints;
    }
  }
  return hints;
}
function taxHintList() {
  const hints = taxDateHints();
  return hints.length
    ? "<h3>Terminvorschläge prüfen</h3>" +
        hints
          .map(
            ({ day, page, line }, i) =>
              `<div class="item"><small>Seite ${page} · ${esc(line)}</small>${B("tax-hint:" + i, contactDay(day) + " als Entwurf", "link")}</div>`,
          )
          .join("")
    : noted("Keine eindeutige Frist erkannt. Prüfe den Originalbescheid.");
}
