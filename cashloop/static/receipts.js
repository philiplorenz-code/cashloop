function inbox() {
  const rules = state.rules
    .map((r) =>
      pair(
        esc([r.source + " → " + r.party, r.category, r.role].join(" · ")),
        B("removeRule:" + r.id, "Entfernen", "link"),
      ),
    )
    .join("");
  const history = state.imports
    .map((r) => pair(esc(r.stamp) + " UTC", r.added + " neu von " + r.count))
    .join("");
  const tasks = inboxTasks();
  return (
    head("Eingang", B("phone", "Import am iPhone", "link")) +
    block(
      "<h2>Was ist zu prüfen?</h2>" +
        tasks.map(inboxTaskRow).join("") +
        '<div id="inbox-paper-task" aria-live="polite"></div>' +
        (!tasks.length && !state.connections.paper
          ? noted(
              "Hier erscheinen ungeprüfte Bons, Rechnungen ohne Bankabgleich und unklare Umbuchungen.",
            )
          : ""),
      "inbox-queue",
    ) +
    grid(
      block(
        `<form id="upload"><h2>Datei importieren</h2>
      <div class="upload-area" data-upload-drop>
        <span class="upload-icon">${icon("inbox")}</span>
        <label class="upload-picker">
          <span>Datei auswählen</span>
          <input type="file" id="file" name="upload" required accept=".xlsx,image/jpeg,image/png,image/webp,image/heic,image/heif" aria-describedby="upload-note upload-filename">
        </label>
        <small id="upload-filename" role="status">Keine Datei gewählt</small>
        <small id="upload-note">Finanzguru-XLSX in EUR oder Bonfoto · bis 16 MB</small>
      </div>
      ${actions(save("Import starten"))}</form>`,
        "inbox-upload",
      ),
      receipts(),
    ) +
    '<div class="grid gap">' +
    inboxSources() +
    block(
      '<h2>Automatisierungen</h2><div id="automation-runs"></div>',
      "inbox-automation",
    ) +
    "</div>" +
    (history || rules
      ? block(
          (history
            ? `<details><summary>Importverlauf (${state.imports.length})</summary>${history}${noted("Reimporte löschen keine Buchungen.")}</details>`
            : "") +
            (rules
              ? `<details><summary>Regeln für neue Buchungen (${state.rules.length})</summary>${rules}</details>`
              : ""),
          "gap import-log",
        )
      : "")
  );
}

function inboxInvoiceTasks(bills, ledger, today) {
  if (!bills.length) return { overdue: 0, review: 0 };
  const credits = new Map(
    ledger.filter((x) => x.amount > 0).map((x) => [x.id, x]),
  );
  let overdue = 0,
    review = 0;
  for (const invoice of bills) {
    const status = invoiceProgress(invoice, credits, today);
    if (status.overdue) overdue++;
    else if (status.rest) review++;
  }
  return { overdue, review };
}

function inboxTasks() {
  const { overdue, review } = inboxInvoiceTasks(
    u.invoices || [],
    data,
    state.today,
  );
  const receipts = state.receipts.filter((r) => !r.reviewed);
  // The queue follows the data, even when the last active view used an older filter.
  const day = inboxLatestBooking();
  const period = day.slice(0, 7);
  const unmatched = period ? netModel(period, "calendar").unmatched.length : 0;
  return [
    {
      count: overdue,
      title: "Fällige Rechnungen prüfen",
      detail: "Fälligkeit überschritten und Bankabgleich offen",
      go: "invoices",
      level: "urgent",
    },
    {
      count: receipts.length,
      title: "Kassenzettel prüfen",
      detail: "Texterkennung und Beträge kontrollieren",
      go: receipts.length ? "receipt:" + esc(receipts[0].id) : "",
    },
    {
      count: review,
      title: "Rechnungen abgleichen",
      detail: "Bankzahlungen fehlen oder decken einen Teilbetrag",
      go: "invoices",
    },
    {
      count: unmatched,
      title: "Umbuchungen zuordnen",
      detail: (period ? label(period) : "") + " · ohne eindeutiges Gegenkonto",
      go: "inbox-transfer:" + period,
    },
  ].filter((task) => task.count);
}

function inboxTaskRow({ count, title, detail, go, level }) {
  return B(
    go,
    `<span><strong>${esc(title)}</strong><small>${esc(detail)}</small></span><b>${count}</b>`,
    "inbox-task" + (level === "urgent" ? " inbox-urgent" : ""),
  );
}

function inboxLatestBooking() {
  return state.bookings.reduce(
    (day, row) => (row.day > day && row.day <= state.today ? row.day : day),
    "",
  );
}

function inboxHomeTasks() {
  const tasks = inboxTasks();
  return block(
    `<div class="dashboard-card-heading"><h2>Offene Aufgaben</h2>${B("inbox", "Zum Eingang" + icon("forward"), "link")}</div>` +
      (tasks.length ? tasks.map(inboxTaskRow).join("") : noted("Keine offenen Prüfungen.")),
    "dashboard-tasks",
  );
}

function inboxSource(name, status, action, id = "") {
  return `<div class="inbox-source"><div><strong>${name}</strong><small${id ? ' id="' + id + '"' : ""}>${esc(status)}</small></div>${action || ""}</div>`;
}

function inboxSources() {
  const latest = state.imports[0]?.stamp;
  const bookDay = inboxLatestBooking();
  const trades = u.portfolio?.trades?.length || 0;
  const invoiceCount = u.invoices?.length || 0;
  return block(
    "<h2>Datenquellen</h2>" +
      inboxSource(
        "Finanzguru",
        latest
          ? "Letzter Import am " + contactDay(latest.slice(0, 10))
          : "Kein Finanzguru-Import",
        bookDay ? B("accounts", "Konten öffnen", "link") : "",
      ) +
      inboxSource(
        "bunq",
        "Verbindung wird geprüft …",
        B("bunq", "Bankzugang", "link"),
        "inbox-bunq-status",
      ) +
      inboxSource(
        "Paperless-ngx",
        state.connections.paper ? "Verbunden" : "Noch nicht verbunden",
        B(
          state.connections.paper ? "docs" : "profile",
          state.connections.paper ? "Dokumente öffnen" : "Einrichten",
          "link",
        ),
        "inbox-paper-status",
      ) +
      inboxSource(
        "Rechnungs-CSV",
        invoiceCount
          ? invoiceCount + " Rechnungen erfasst"
          : "Keine Rechnungen erfasst",
        B("invoices", "Bankabgleich", "link"),
      ) +
      inboxSource(
        "Trade Republic",
        trades ? trades + " Vorgänge erfasst" : "Kein Depotimport",
        B("invest", "Depot öffnen", "link"),
      ),
    "inbox-sources",
  );
}

const inboxSourcesCache = new WeakMap();
function mountInbox() {
  const paperTask = document.getElementById("inbox-paper-task");
  const paperStatus = document.getElementById("inbox-paper-status");
  const bunqStatus = document.getElementById("inbox-bunq-status");
  if (!paperTask || !paperStatus || !bunqStatus) return;
  const snapshot = state;
  let cache = inboxSourcesCache.get(snapshot);
  if (!cache || Date.now() >= cache.expires) {
    // Reuse reads during back-to-back renders, but allow a later visit to refresh status.
    cache = { expires: Date.now() + 60_000 };
    inboxSourcesCache.set(snapshot, cache);
  }
  cache.bunq ??= api("bunq", undefined, AbortSignal.timeout(10000));
  cache.bunq
    .then((result) => {
      if (snapshot !== state || !bunqStatus.isConnected) return;
      bunqStatus.textContent = result.lastError
        ? "Letzter Abruf fehlgeschlagen"
        : result.last
          ? "Letzter Abruf am " + contactDay(result.last.slice(0, 10))
          : result.connected
            ? "Verbunden · noch kein Abruf"
            : "Noch nicht verbunden";
    })
    .catch(() => {
      delete cache.bunq;
      if (snapshot === state && bunqStatus.isConnected)
        bunqStatus.textContent = "Status konnte nicht geladen werden";
    });
  if (!snapshot.connections.paper) return;
  paperStatus.textContent = "Freigegebene Dokumente werden geladen …";
  cache.paper ??= api("documents", undefined, AbortSignal.timeout(45000));
  cache.paper
    .then((documents) => {
      if (snapshot !== state || !paperStatus.isConnected) return;
      documentsList = documents;
      const valid = new Set(data.map((x) => x.id));
      const links = u.links || {};
      const linkedDocs = new Set(
        (u.invoices || [])
          .filter((b) => (b.links || []).some((id) => valid.has(id)))
          .map(invoicePaperLink),
      );
      const unlinked = documents.filter(
        (d) =>
          /gutschrift|credit note|ausgangsrechnung/i.test(d.type) &&
          !valid.has(links[d.id]) &&
          !linkedDocs.has(d.id),
      );
      paperStatus.textContent =
        documents.length + " freigegebene Dokumente geladen";
      if (unlinked.length)
        paperTask.innerHTML = inboxTaskRow({
          count: unlinked.length,
          title: "Paperless-Belege abgleichen",
          detail: "Ausgangsbelege aus der Dokumentenliste ohne Buchung",
          go: "docs",
        });
      else if (!paperTask.parentElement.querySelector(".inbox-task"))
        paperTask.innerHTML = noted(
          "Die geladenen Daten enthalten keine offenen Aufgaben.",
        );
    })
    .catch(() => {
      delete cache.paper;
      if (snapshot === state && paperStatus.isConnected)
        paperStatus.textContent = "Dokumente konnten nicht geladen werden";
    });
}

function receipts() {
  const pending = state.receipts.filter((r) => !r.reviewed);
  const reviewed = state.receipts.filter((r) => r.reviewed);
  const row = (r) =>
    B(
      "receipt:" + esc(r.id),
      `<span>${esc(r.party || "Kassenzettel")}<small>${esc(r.day ? contactDay(r.day) : "Datum fehlt")} · ${[!r.reviewed && "Bon prüfen", r.booking ? (r.matchMode === "auto" ? "Automatisch zugeordnet" : "Zugeordnet") : matches(r).length ? "Treffer prüfen" : "Ohne Zuordnung"].filter(Boolean).join(" · ")}</small></span><strong>${r.total == null ? "–" : eur(r.total / 100)}</strong>`,
      "ledger-line",
    );
  const recent = state.receipts
    .filter((r) => r.matchMode === "auto" && r.booking && r.matchedAt)
    .sort((a, b) => b.matchedAt.localeCompare(a.matchedAt))
    .slice(0, 6);
  return block(
    `<div class="spread wrap"><h2>Kassenzettel</h2>${B("shopping", "Einkäufe auswerten", "link")}</div>` +
      (recent.length
        ? '<details class="gap"><summary>Zuletzt automatisch zugeordnet</summary>' +
          recent.map(row).join("") +
          "</details>"
        : "") +
      (state.receipts.length
        ? pending.map(row).join("") +
          (reviewed.length
            ? `<details ${pending.length ? "" : "open"}><summary>Geprüfte Bons (${reviewed.length})</summary>${reviewed.map(row).join("")}</details>`
            : "")
        : noted(
            "Importiere ein Bonfoto und prüfe die Artikel. Die Ausgaben stammen weiterhin aus deinen Bankbuchungen.",
          )),
    "receipt-queue",
  );
}
function matches(r) {
  const available = data.filter(
    (x) =>
      x.t === "Ausgabe" &&
      Math.round(x.n * 100) === r.total &&
      Math.abs(Date.parse(x.day) - Date.parse(r.day)) <= 3 * 86400000 &&
      !state.receipts.some((b) => b.id !== r.id && b.booking === x.id),
  );
  if (available.length < 2) return available;
  const key = (name) =>
    String(name || "")
      .normalize("NFC")
      .trim()
      .toLocaleLowerCase("de");
  const dates = (x) => Math.abs(Date.parse(x.day) - Date.parse(r.day));
  const names = new Map(state.bookings.map((b) => [b.id, b.party]));
  const learned = new Set(
    state.receipts
      .filter(
        (b) =>
          b.id !== r.id &&
          b.reviewed &&
          b.booking &&
          b.matchMode === "manual" &&
          key(b.party) === key(r.party),
      )
      .map((b) => key(names.get(b.booking)))
      .filter(Boolean),
  );
  const rank = (x) =>
    learned.has(key(x.party))
      ? 2
      : key(r.party) && key(r.party) === key(x.party)
        ? 1
        : 0;
  return available.sort((a, b) => rank(b) - rank(a) || dates(a) - dates(b));
}
function lineRow(item = {}) {
  const row = (k, label, v, type = "text") =>
    field(
      label,
      `<input type="${type}" data-field="${k}" value="${esc(v)}" ${type === "number" ? 'step="0.001"' : ""} required>`,
    );
  return `<div class="lineedit">${row("name", "Artikel", item.name || "")}${row("qty", "Menge", item.quantity ?? 1, "number")}${row("unit", "Einheit", item.unit || "Stück")}${row("price", "Summe €", item.price == null ? "" : item.price / 100, "number")}<button type="button" aria-label="Position entfernen" data-go="dropline">×</button></div>`;
}
function matchOptions(candidates, selected, linked) {
  const title = (x) =>
    [contactDay(x.day), x.p, accountLabel(x)].filter(Boolean).join(" · ");
  const assigned = candidates.find((x) => x.id === linked);
  const option = (value, label) =>
    `<option value="${esc(value)}" ${value === selected ? "selected" : ""}>${esc(label)}</option>`;
  return (
    option(
      "@auto",
      assigned ? "Automatisch · " + title(assigned) : "Automatisch zuordnen",
    ) +
    option("", "Ohne Zuordnung") +
    candidates.map((x) => option(x.id, title(x))).join("")
  );
}
function matchHint(count) {
  if (count === 0)
    return "Keine passende Buchung für diesen Betrag im Zeitraum von ±3 Tagen.";
  if (count === 1)
    return "Bei einem eindeutigen Treffer speichert Cashloop die Zuordnung automatisch.";
  return (
    count +
    " passende Buchungen im Zeitraum von ±3 Tagen. Wähle die Buchung manuell aus."
  );
}
function receiptMatchDetails(candidates, day) {
  if (candidates.length < 2) return "";
  return (
    '<details class="receipt-candidates"><summary>Treffer nach Händler und Datum vergleichen</summary>' +
    candidates
      .map((x) => {
        const distance =
          Math.abs(Date.parse(x.day) - Date.parse(day)) / 86400000;
        return pair(
          esc(x.p || x.party) +
            "<small>" +
            esc(accountLabel(x)) +
            " · " +
            contactDay(x.day) +
            "</small>",
          distance === 0
            ? "Gleicher Tag"
            : distance === 1
              ? "1 Tag Abstand"
              : distance + " Tage Abstand",
        );
      })
      .join("") +
    "</details>"
  );
}
function refreshMatches() {
  const day = document.getElementById("day").value;
  const total = Math.round(
    document.getElementById("total").valueAsNumber * 100,
  );
  const candidates = matches({
    id: selected,
    day,
    total,
    party: document.getElementById("party").value,
  });
  const select = document.getElementById("match");
  const existing = state.receipts.find((r) => r.id === selected);
  const value = select.value;
  select.innerHTML = matchOptions(
    candidates,
    value,
    existing?.matchMode === "auto" ? existing.booking : "",
  );
  document.getElementById("match-hint").textContent = matchHint(
    candidates.length,
  );
  document.getElementById("receipt-candidates").innerHTML = receiptMatchDetails(
    candidates,
    day,
  );
}
function receipt() {
  const r = state.receipts.find((r) => r.id === selected);
  const candidates = matches(r);
  const automatic = r.matchMode === "auto";
  const choice =
    automatic || (!r.booking && r.matchMode !== "none")
      ? "@auto"
      : r.booking || "";
  return (
    head("Kassenzettel", B("inbox", "Zum Eingang", "link")) +
    block(
      `<form id="slip">${grid(`<img src="/api/receipt/${r.id}" alt="Belegbild">`, `<div>${input("party", "Händler", r.party)}${field("Datum", `<input type="date" id="day" required value="${r.day}">`)}${numeric("total", "Gesamtbetrag in €", r.total === null ? "" : r.total / 100, 1000000, 0.01)}${noted("Texterkennung prüfen. Für Preisvergleiche Menge und Einheit je Position anpassen.")}${field("Passende Kontobuchung", `<select id="match">${matchOptions(candidates, choice, automatic ? r.booking : "")}</select>`)}<p class="hint gap" role="status" id="match-hint">${matchHint(candidates.length)}</p><div id="receipt-candidates">${receiptMatchDetails(candidates, r.day)}</div></div>`)}<div id="lines">${r.items.map(lineRow).join("")}</div>${actions(B("addline", "+ Position"), save("Prüfen und speichern"), r.reviewed ? B("shopping", "Einkäufe auswerten", "link") : "")}</form>${r.reviewed ? pair("Differenz zur Bonsumme", eur((r.total - sum(r.items.map((i) => i.price))) / 100)) : ""}`,
    )
  );
}
// Fixed prior quantities isolate price movement from changes to the shopping list.
function basketAnalysis(receipts, codes, period, today) {
  const annual = period.length === 4;
  const previous = annual ? String(+period - 1) : shift(period, -1);
  const groups = new Map(),
    products = new Set();
  const units = new Map([
    ["g", ["kg", 0.001]],
    ["kg", ["kg", 1]],
    ["ml", ["l", 0.001]],
    ["l", ["l", 1]],
    ["liter", ["l", 1]],
  ]);
  for (const receipt of receipts) {
    if (!receipt.reviewed || !receipt.day || receipt.day > today) continue;
    const when = receipt.day.slice(0, period.length);
    for (const item of receipt.items) {
      products.add(item.name);
      if (when > period) continue;
      const name =
        (Object.hasOwn(codes, item.name) && codes[item.name]) || item.name;
      const [unit, factor] = units.get(item.unit.trim().toLowerCase()) || [
        item.unit,
        1,
      ];
      const key = JSON.stringify([name, unit]);
      if (!groups.has(key)) groups.set(key, { name, unit, history: new Map() });
      const { history } = groups.get(key);
      if (!history.has(when))
        history.set(when, { qty: 0, cost: 0, shops: new Map(), valid: true });
      const bucket = history.get(when),
        qty = item.quantity * factor;
      bucket.cost += item.price;
      bucket.qty += qty;
      if (item.price <= 0 || !(qty > 0)) {
        bucket.valid = false;
        continue;
      }
      const shop = receipt.party?.trim();
      if (!shop) continue;
      if (!bucket.shops.has(shop))
        bucket.shops.set(shop, { shop, qty: 0, cost: 0, lines: 0 });
      const entry = bucket.shops.get(shop);
      entry.qty += qty;
      entry.cost += item.price;
      entry.lines++;
    }
  }
  let base = 0,
    repriced = 0,
    comparable = 0;
  const rows = [];
  for (const { name, unit, history } of groups.values()) {
    const current = history.get(period),
      prior = history.get(previous);
    if (!current) continue;
    const row = { name, unit, current, shops: [], history: [] };
    rows.push(row);
    if (!current.valid) continue;
    row.shops = [...current.shops.values()].sort(
      (a, b) => a.cost / a.qty - b.cost / b.qty,
    );
    row.history = [...history]
      .filter(([, v]) => v.valid)
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, 6);
    if (!prior?.valid) continue;
    comparable++;
    base += prior.cost;
    repriced += (prior.qty * current.cost) / current.qty;
    row.delta = current.cost / current.qty / (prior.cost / prior.qty) - 1;
    row.volume = Math.round(
      ((current.qty - prior.qty) * prior.cost) / prior.qty,
    );
    row.price = current.cost - prior.cost - row.volume;
    if (unit === "kg" || unit === "l") {
      for (const shop of row.shops) {
        const old = prior.shops.get(shop.shop);
        if (
          old?.lines === 1 &&
          shop.lines === 1 &&
          old.cost === shop.cost &&
          old.qty > shop.qty + 1e-8
        ) {
          row.less = { shop: shop.shop, from: old.qty, to: shop.qty };
          break;
        }
      }
    }
  }
  return {
    products,
    rows: rows.sort((a, b) => b.current.cost - a.current.cost),
    comparable,
    previous,
    change: base ? repriced / base - 1 : null,
  };
}
function basketView({ rows, comparable, change, previous }, period) {
  if (!rows.length)
    return noted(
      "Keine geprüften Artikel für diesen Zeitraum. Wähle einen anderen Zeitraum.",
    );
  const quantity = (n) =>
    n.toLocaleString("de-DE", { maximumFractionDigits: 6 });
  const signed = (n) => (n > 0 ? "+" : "") + pct(n * 100);
  const unitPrice = (v) => eur(v.cost / v.qty / 100);
  const comparison =
    change === null
      ? noted(
          "Für den Preisvergleich fehlen gemeinsame Artikel mit " +
            label(previous) +
            ".",
        )
      : kpi(
          "Preisänderung seit " + label(previous),
          signed(change),
          comparable +
            " von " +
            rows.length +
            " Artikelgruppen mit Vergleichspreis",
        ) +
        noted(
          "Was die gleichen Mengen wie im Vergleichszeitraum heute kosten würden. Grundlage sind deine geprüften Bons mit gleichem Namen oder Codewort und gleicher Einheit. Händlerwechsel und Angebote wirken mit.",
        );
  const line = ({
    name,
    unit,
    current,
    delta,
    price,
    volume,
    shops,
    history,
    less,
  }) => {
    const info = [quantity(current.qty) + " " + esc(unit)];
    if (current.valid) info.push(unitPrice(current) + " / " + esc(unit));
    if (delta !== undefined) info.push(signed(delta));
    const details = [];
    if (delta !== undefined)
      details.push(
        noted(
          "Zur Vorperiode · Menge " +
            eur(volume / 100) +
            " · Preis " +
            eur(price / 100),
        ),
      );
    if (less)
      details.push(
        noted(
          esc(less.shop) +
            " · Gleicher Betrag für " +
            quantity(less.to) +
            " statt " +
            quantity(less.from) +
            " " +
            esc(unit) +
            ". Prüfe, ob die Packung kleiner geworden ist oder du weniger gekauft hast.",
        ),
      );
    if (shops.length > 1)
      details.push(
        "<h4>Preis je " +
          esc(unit) +
          " im Zeitraum</h4>" +
          shops
            .map((v) =>
              pair(
                esc(v.shop) +
                  " · " +
                  v.lines +
                  " Bonposition" +
                  (v.lines === 1 ? "" : "en"),
                unitPrice(v),
              ),
            )
            .join(""),
      );
    if (history.length > 1)
      details.push(
        "<h4>Preis je " +
          esc(unit) +
          " im Verlauf</h4>" +
          history.map(([key, v]) => pair(label(key), unitPrice(v))).join(""),
      );
    const title = esc(name) + "<br><small>" + info.join(" · ") + "</small>";
    return pair(
      details.length
        ? '<details><summary style="min-height:44px;cursor:pointer">' +
            title +
            "</summary>" +
            details.join("") +
            "</details>"
        : title,
      eur(current.cost / 100),
    );
  };
  return (
    comparison +
    "<h3 class='gap'>Artikel · " +
    label(period) +
    "</h3>" +
    noted(
      "Öffne einen Artikel für Verlauf und Händlerpreise. Positionen mit Rabatt oder Erstattung zählen nur zur Ausgabensumme.",
    ) +
    rows.slice(0, 8).map(line).join("") +
    (rows.length > 8
      ? '<details><summary style="min-height:44px;cursor:pointer">Weitere Artikel (' +
        (rows.length - 8) +
        ")</summary>" +
        rows.slice(8).map(line).join("") +
        "</details>"
      : "")
  );
}
function shopping() {
  const header =
    head(
      "Einkäufe",
      `<div class="row">${periods(query)}${B("inbox", "Zu den Bons", "link")}</div>`,
    ) + foodView();
  const reviewed = state.receipts.filter(
    (r) => r.reviewed && r.day <= state.today,
  );
  if (!reviewed.length)
    return (
      header +
      block(
        "<h3>Dein Warenkorb</h3>" +
          noted(
            "Prüfe deine Bonpositionen für Preisvergleiche und Codewörter.",
          ) +
          B(
            "inbox",
            state.receipts.length ? "Bons prüfen" : "Ersten Bon hochladen",
            "primary",
          ),
        "gap",
      )
    );
  const basket = basketAnalysis(reviewed, u.codes, query.time, state.today);
  const { products } = basket;
  return (
    header +
    grid(
      block("<h2>Dein Warenkorb</h2>" + basketView(basket, query.time)),
      block(
        `<h3>Codewörter</h3>${products.size ? `<form id="aliasForm">${field("Bontext", options("article", [...products].sort(), null))}${field("Eigenes Wort", `<input maxlength="50" id="alias" placeholder="Leer lassen zum Löschen">`)}${actions(save("Zuordnen"))}</form>` : ""}${Object.entries(
          u.codes,
        )
          .map(([name, value]) =>
            pair(
              "<details><summary>Original</summary>" + esc(name) + "</details>",
              esc(value),
            ),
          )
          .join(
            "",
          )}${noted("Gilt rückwirkend für identische Bontexte. Im Originalbild und Editor bleibt der Klartext sichtbar.")}`,
        "mini",
      ),
    )
  );
}
let documentsList = null;
function documents() {
  if (!state.connections.paper)
    return (
      head("Dokumente") +
      block(
        "<h2>Paperless-ngx</h2>" +
          noted(
            "Verbinde Paperless-ngx und markiere die Belege, die in Cashloop erscheinen sollen, mit dem Tag „cashloop“.",
          ) +
          B("profile", "Zur Einrichtung →", "link"),
      )
    );
  const candidatesFor = contactDocumentIndex(data);
  return (
    head(
      "Dokumente",
      actions(B("contacts", "Kontakte", "link"), B("docs", "Aktualisieren")),
    ) +
    block(
      '<details class="paperless-tags"><summary>Belege in Paperless kennzeichnen</summary>' +
        noted(
          "Der Tag „cashloop“ gibt einen Beleg für die Anzeige frei. Wähle „Ausgangsrechnung“ oder „Gutschrift“ als Dokumenttyp, den Geschäftspartner als Korrespondenten und das Rechnungsdatum als Dokumentdatum. Das Textfeld „Rechnungsnummer“ liefert den besten Vorschlag für den Rechnungsabgleich.",
        ) +
        noted(
          "Optionale Tags wie „gewerbe“ oder „steuer-2026“ helfen dir beim Filtern und Archivieren in Paperless.",
        ) +
        "</details>" +
        noted(
          "Vorschläge nach Kontakt und Buchungstag. Über Kontakte kannst du auch nach Rechnungsnummer und Betrag suchen.",
        ) +
        (!documentsList?.length
          ? noted(
              "Keine freigegebenen Dokumente mit dem Tag „cashloop“ gefunden.",
            )
          : "") +
        (documentsList || [])
          .map((d) => {
            const candidates = candidatesFor(d);
            const linked = data.find((x) => x.id === u.links[d.id]);
            if (linked && !candidates.includes(linked))
              candidates.unshift(linked);
            return `<div class="item"><a target="_blank" rel="noopener" href="${esc(d.url)}">${esc(d.title)} ↗</a>${!linked && /gutschrift|credit note|ausgangsrechnung/i.test(d.type) ? noted("Zahlungseingang prüfen · keine Buchung zugeordnet.") : ""}${noted(esc([d.day, d.party, d.type, ...d.tags].filter(Boolean).join(" · ")))}<select aria-label="Buchung zuordnen" data-doc="${d.id}"><option value="">Offen</option>${candidates.map((x) => `<option value="${x.id}" ${linked?.id === x.id ? "selected" : ""}>${esc(x.day + " · " + x.p + " · " + eur(x.amount / 100))}</option>`).join("")}</select></div>`;
          })
          .join(""),
    )
  );
}

// Drag and drop uses the same input and validation as the file picker.
if (typeof app !== "undefined") {
  function uploadZone(e) {
    return e.target.closest?.("[data-upload-drop]");
  }
  function showUploadFilename(input, message) {
    document.getElementById("upload-filename").textContent =
      message || input.files[0]?.name || "Keine Datei gewählt";
  }
  app.addEventListener("change", (e) => {
    if (e.target.id === "file") showUploadFilename(e.target);
  });
  app.addEventListener("dragover", (e) => {
    const zone = uploadZone(e);
    if (!zone || !Array.from(e.dataTransfer?.types || []).includes("Files"))
      return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    zone.classList.add("file-over");
  });
  app.addEventListener("dragleave", (e) => {
    const zone = uploadZone(e);
    if (zone && !zone.contains(e.relatedTarget))
      zone.classList.remove("file-over");
  });
  app.addEventListener("drop", (e) => {
    const zone = uploadZone(e);
    if (!zone) return;
    e.preventDefault();
    zone.classList.remove("file-over");
    const file = e.dataTransfer?.files[0];
    const input = zone.querySelector('input[type="file"]');
    if (!file || !input) return;
    if (e.dataTransfer.files.length !== 1) {
      showUploadFilename(input, "Wähle jeweils eine Datei aus.");
      return;
    }
    input.files = e.dataTransfer.files;
    showUploadFilename(input);
    input.focus({ preventScroll: true });
  });
}
