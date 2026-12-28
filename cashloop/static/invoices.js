let reopenInvoice = null;
let invoiceDraft;
const billFields = [
  [
    "number",
    "Rechnungsnummer",
    /^(rechnungs|beleg|vorgangs|rg-)?(nummer|nr\.?)$/i,
  ],
  [
    "party",
    "Kunde",
    /^(kunde|kundenname|kontakt|name|firma|firmenname|empfänger|kunde.*lieferant)$/i,
  ],
  ["day", "Rechnungsdatum", /^(beleg|rechnungs|rg-)?datum$/i],
  [
    "gross",
    "Brutto (€)",
    /^(brutto(betrag)?|betrag|gesamtbetrag|summe)( in eur| €)?$/i,
  ],
  ["due", "Fällig am", /^fällig/i],
  ["open", "Offen laut Export (€)", /^(offen|restbetrag)/i],
  ["currency", "Währung", /^(währung|currency)$/i],
];
function billCSV(text) {
  const raw = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/^sep=.\n/i, "")
    .trim();
  const sep = raw.split("\n")[0].includes(";") ? ";" : ",";
  let quote = false,
    row = [],
    v = "",
    rows = [];
  for (let i = 0; i <= raw.length; i++) {
    const c = raw[i] ?? "\n";
    if (c === '"') {
      if (quote && raw[i + 1] === '"') {
        v += c;
        i++;
      } else quote = !quote;
    } else if (!quote && (c === sep || c === "\n")) {
      row.push(v.trim());
      v = "";
      if (c === "\n") {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else v += c;
  }
  if (
    quote ||
    rows.length < 2 ||
    rows[0].length < 4 ||
    rows[0].length > 100 ||
    rows.some((r) => r.length !== rows[0].length)
  )
    throw Error(
      "CSV mit Kopfzeile und gleich vielen Spalten pro Zeile erforderlich.",
    );
  return rows;
}
function billDate(v) {
  const d = v.replace(/^(\d\d?)\.(\d\d?)\.(\d{4})$/, (_, a, b, c) =>
    [c, b.padStart(2, "0"), a.padStart(2, "0")].join("-"),
  );
  if (
    !/^\d{4}-\d\d-\d\d$/.test(d) ||
    !Number.isFinite(Date.parse(d)) ||
    new Date(d).toISOString().slice(0, 10) !== d
  )
    throw Error("Datum prüfen.");
  return d;
}
function billCents(v) {
  const n = v.replace(/\s/g, "").replace(/(€|EUR)$/i, "");
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$|^\d+\.\d{1,2}$/.test(n))
    throw Error("Eurobetrag prüfen.");
  const cents = Math.round(
    Number(
      n.includes(",") || /\.\d{3}$/.test(n)
        ? n.replaceAll(".", "").replace(",", ".")
        : n,
    ) * 100,
  );
  if (!Number.isSafeInteger(cents)) throw Error("Betrag zu groß.");
  return cents;
}
function billParse(rows, map) {
  const seen = new Set();
  return rows.slice(1).map((r, i) => {
    try {
      const get = (k) => r[map[k]] || "";
      const number = get("number"),
        party = get("party"),
        day = billDate(get("day")),
        gross = billCents(get("gross")),
        due = get("due") ? billDate(get("due")) : "",
        open = get("open") ? billCents(get("open")) : null;
      if (
        !number ||
        number.length > 90 ||
        !party ||
        party.length > 200 ||
        seen.has(number) ||
        !gross ||
        open > gross ||
        !/^EUR$|^€$|^$/i.test(get("currency"))
      )
        throw Error(
          "Nummer, Kunde und positive EUR-Ausgangsrechnung prüfen. Jede Nummer darf nur einmal vorkommen.",
        );
      seen.add(number);
      return { number, party, day, gross, due, open };
    } catch (e) {
      throw Error("Zeile " + (i + 2) + " · " + e.message);
    }
  });
}
function lexArchive(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(Error("ZIP nicht lesbar."));
    reader.readAsDataURL(file);
  });
}
async function importInvoices(form) {
  if (form.id === "invoiceFile") {
    const files = [...form.querySelector("input").files];
    const file = files[0];
    if (files.length > 1 || /\.zip$/i.test(file.name)) {
      if (
        files.length > 16 ||
        files.reduce((total, file) => total + file.size, 0) > 16 << 20 ||
        files.some((f) => !/\.zip$/i.test(f.name) || f.size > 16 << 20)
      )
        throw Error(
          "Eine CSV oder bis zu 16 ZIP-Dateien mit zusammen höchstens 16 MB auswählen.",
        );
      const sections = [],
        items = [],
        keys = [],
        refs = new Set(),
        unique = new Set();
      for (const f of files) {
        const part = await api("lexware", f);
        for (const section of part.sections || []) {
          if (
            sections.some(
              (s) => s.year === section.year && s.kind === section.kind,
            )
          )
            throw Error("Pro Jahr nur eine Datei je Exportart auswählen.");
          sections.push(section);
        }
        for (const ref of part.refs || []) refs.add(ref);
        for (const b of part.items || []) {
          const key = invoiceLinkKey(b);
          if (unique.has(key))
            throw Error(
              "Dieselbe Rechnung ist mehrfach enthalten. Bitte nur einen Export pro Zeitraum auswählen.",
            );
          unique.add(key);
          items.push(b);
        }
        keys.push(...(part.keys || []));
      }
      if (!items.length && !sections.length)
        throw Error("Bitte den Jahreskontenexport oder Belege auswählen.");
      const count = items.filter((b) => !b.paidOn).length;
      const check = refs.size
        ? " · " +
          keys.filter((key) => refs.has(key)).length +
          " Treffer nach Nummer, Kunde und Datum im Kontenexport"
        : "";
      const incoming = sum(
        sections.filter((s) => s.kind === "re").map((s) => s.count),
      );
      const years = sections
        .filter((s) => s.kind === "konten")
        .map((s) => s.year)
        .sort();
      const info = [
        items.length ? count + " ohne Bezahldatum" + check : "",
        incoming ? incoming + " Eingangsbelege" : "",
        years.length ? "Konten " + years.join(", ") : "",
        sections.length
          ? "Ersetzt die gewählten Jahresstände für Konten bzw. Eingangsbelege."
          : "Nur Ausgangsrechnungen im gewählten Zeitraum.",
      ]
        .filter(Boolean)
        .join(" · ");
      invoiceDraft = { items, info, files, rev: state.rev };
      return;
    }
    if (file.size > 5e6) throw Error("Maximal 5 MB.");
    const buf = await file.arrayBuffer();
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    } catch {
      text = new TextDecoder("windows-1252").decode(buf);
    }
    invoiceDraft = { rows: billCSV(text) };
  } else if (form.id === "invoiceMap") {
    const map = Object.fromEntries(new FormData(form));
    const keys = Object.values(map).filter(Boolean);
    if (new Set(keys).size !== keys.length)
      throw Error("Jede Spalte nur einmal auswählen.");
    invoiceDraft.items = billParse(invoiceDraft.rows, map);
  } else {
    const result = await api("workflows/invoices", {
      rev: invoiceDraft.rev ?? state.rev,
      ...(invoiceDraft.files
        ? { archives: await Promise.all(invoiceDraft.files.map(lexArchive)) }
        : { items: invoiceDraft.items }),
    });
    await refresh();
    invoiceDraft = null;
    toast =
      result.changed || result.reports
        ? "Export übernommen."
        : "Die Rechnungen waren bereits auf demselben Stand.";
  }
}
function billUpload() {
  const cancel = B("invoice-reset", "Abbrechen", "link");
  if (!invoiceDraft)
    return (
      `<form id="invoiceFile">${field("Lexware-Import · EUR", '<input required type="file" multiple accept=".csv,text/csv,.zip,application/zip">')}${save("Export öffnen")}</form>` +
      noted(
        "Für Umsatz und Kosten die Jahres-ZIPs „Konten“ (SKR04) und „Belege“ zusammen auswählen. Bei kürzeren Zeiträumen oder einer einzelnen CSV werden nur Ausgangsrechnungen importiert.",
      )
    );
  const { rows, items } = invoiceDraft;
  if (items)
    return `<form id="invoiceConfirm">${noted("Bestehende Einträge werden aktualisiert. Bei Lexware-ZIPs zählen Nummer, Kunde und Jahr.")}${invoiceDraft.info ? noted(esc(invoiceDraft.info)) : ""}${items
      .slice(0, 5)
      .map((b) =>
        pair(
          esc(b.number + " · " + b.party) + " · " + contactDay(b.day),
          flowMoney(b.gross),
        ),
      )
      .join(
        "",
      )}${actions(save(items.length ? items.length + " Rechnungen übernehmen" : "Jahresdaten übernehmen"), cancel)}</form>`;
  return `<form id="invoiceMap"><div class="form">${billFields.map(([key, title, re], i) => field(title + (i >= 4 ? " · optional" : ""), `<select name="${key}" ${i < 4 ? "required" : ""}><option value="">–</option>${rows[0].map((h, j) => `<option value="${j}" ${re.test(h) ? "selected" : ""}>${esc(h)}</option>`).join("")}</select>`)).join("")}</div>${actions(save("Vorschau"), cancel)}</form>`;
}
function linkInvoice(form) {
  const b = u.invoices[Number(form.dataset.invoice)];
  const ids = new FormData(form).getAll("payment");
  if (ids.some((id) => u.invoices.some((x) => x !== b && x.links.includes(id))))
    throw Error("Zahlung bereits zugeordnet.");
  b.links = ids;
  toast = "Zuordnung gespeichert.";
}
function invoiceProgress(b, credits, today) {
  const links = [...new Set(b.links || [])];
  const paid = sum(links.map((id) => credits.get(id)?.amount || 0));
  const balance = b.gross - paid;
  const rest = Math.max(0, balance);
  const overdue = rest > 0 && !!b.due && b.due < today && b.open !== 0;
  let status = "Ohne Zuordnung";
  if (balance < 0) status = "Überzahlung";
  else if (!rest) status = "Bezahlt";
  else if (b.open === 0) status = "Laut Export bezahlt · Bankabgleich offen";
  else if (b.customer && !b.paidOn && !paid)
    status = overdue ? "Überfällig · kein Bezahldatum" : "Bezahldatum fehlt";
  else if (overdue) status = "Fälligkeit überschritten";
  else if (paid) status = "Teilzahlung";
  return { links, paid, rest, overdue, status };
}

function invoiceLinkKey(b) {
  return b.customer && !b.legacyLink
    ? JSON.stringify([b.number, b.customer, b.day.slice(0, 4)])
    : b.number;
}
function invoicePaperLink(b) {
  const links = u.invoiceDocumentLinks || {};
  return Object.hasOwn(links, invoiceLinkKey(b)) &&
    links[invoiceLinkKey(b)]?.host === state.connections.paperHost
    ? links[invoiceLinkKey(b)].id
    : null;
}

function invoicePaperControls(b, index, docs) {
  const saved = invoicePaperLink(b);
  const equal = (a, v) =>
    String(a || "")
      .normalize("NFC")
      .trim()
      .toLocaleLowerCase("de") ===
    String(v || "")
      .normalize("NFC")
      .trim()
      .toLocaleLowerCase("de");
  const contains = (doc) =>
    String(doc.title || "")
      .split(/[^\p{L}\p{N}/-]+/u)
      .some((part) => equal(part, b.number));
  const chosen = docs.find((doc) => doc.id === saved);
  const candidates = docs.filter(
    (doc) =>
      doc.id === saved ||
      equal(doc.invoice, b.number) ||
      contains(doc) ||
      (b.party && equal(doc.party, b.party) && doc.day === b.day),
  );
  const selection = chosen
    ? '<a href="' +
      esc(chosen.url) +
      '" target="_blank" rel="noopener">' +
      esc(chosen.title) +
      " ↗</a>"
    : "";
  return (
    "<h4>Paperless-Beleg</h4>" +
    selection +
    (saved && !chosen
      ? noted(
          "Der verknüpfte Beleg ist in Paperless nicht freigegeben oder wurde entfernt.",
        )
      : "") +
    '<form data-invoice-paper="' +
    index +
    '">' +
    field(
      "Dokument",
      '<select name="document"><option value="">Ohne Beleg</option><optgroup label="Passende Belege">' +
        candidates.map((doc) => invoicePaperOption(doc, saved)).join("") +
        '</optgroup><optgroup label="Sonstige freigegebene Belege">' +
        docs
          .filter((doc) => !candidates.includes(doc))
          .slice(0, 100)
          .map((doc) => invoicePaperOption(doc, saved))
          .join("") +
        "</optgroup></select>",
    ) +
    save("Dokument zuordnen") +
    "</form>"
  );
}

function invoicePaperOption(doc, saved) {
  return (
    '<option value="' +
    esc(doc.id) +
    '" ' +
    (doc.id === saved ? "selected" : "") +
    ">" +
    esc([doc.title, doc.invoice, doc.day].filter(Boolean).join(" · ")) +
    "</option>"
  );
}

const invoiceDocumentCache = new WeakMap();
function clearInvoiceDocumentCache() {
  invoiceDocumentCache.delete(state);
}
async function mountInvoiceDocs() {
  const slots = [
    ...app.querySelectorAll(
      "details[open] [data-invoice-docs]:not([data-ready])",
    ),
  ];
  if (!slots.length || !state.connections.paper) return;
  const snapshot = state;
  try {
    let entry = invoiceDocumentCache.get(snapshot);
    if (!entry || Date.now() - entry.at > 120000) {
      entry = {
        at: Date.now(),
        request: api("documents", undefined, AbortSignal.timeout(45000)),
      };
      invoiceDocumentCache.set(snapshot, entry);
    }
    const docs = await entry.request;
    if (state !== snapshot || !slots.some((el) => el.isConnected)) return;
    documentsList = docs;
    for (const slot of slots) {
      if (!slot.isConnected || slot.dataset.ready === "1") continue;
      const i = Number(slot.dataset.invoiceDocs);
      const b = u.invoices?.[i];
      if (!b) continue;
      slot.innerHTML = invoicePaperControls(b, i, docs);
      slot.dataset.ready = "1";
    }
  } catch {
    invoiceDocumentCache.delete(snapshot);
    for (const slot of slots)
      if (slot.isConnected)
        slot.innerHTML =
          noted("Paperless konnte nicht geladen werden.") +
          B(
            "invoice-paper-refresh:" + slot.dataset.invoiceDocs,
            "Erneut versuchen",
            "link",
          );
  }
}
if (typeof app !== "undefined")
  app.addEventListener(
    "toggle",
    (e) => {
      if (e.target.matches?.("details[data-invoice-kind][open]"))
        mountInvoiceDocs();
    },
    true,
  );

function linkInvoicePaper(form) {
  const bill = u.invoices?.[Number(form.dataset.invoicePaper)],
    id = Number(new FormData(form).get("document"));
  if (
    !bill ||
    (id &&
      (!state.connections.paper || !documentsList?.some((d) => d.id === id)))
  )
    throw Error("Der Beleg ist nicht verfügbar.");
  const links = { ...u.invoiceDocumentLinks };
  if (id)
    Object.defineProperty(links, invoiceLinkKey(bill), {
      value: { id, host: state.connections.paperHost },
      enumerable: true,
      configurable: true,
    });
  else delete links[invoiceLinkKey(bill)];
  u.invoiceDocumentLinks = links;
  toast = id ? "Beleg zugeordnet." : "Belegzuordnung entfernt.";
}

function invoiceReference(payment, number) {
  const purpose = String(payment.purpose || "").toLowerCase();
  const key = number.toLowerCase();
  return purpose
    .split(key)
    .some(
      (_, i, parts) =>
        i > 0 &&
        !/[a-z0-9]$/i.test(parts[i - 1]) &&
        !/^[a-z0-9]/i.test(parts[i]),
    );
}

function invoices() {
  const bills = u.invoices || [],
    used = new Set(bills.flatMap((b) => b.links || []));
  const payments = data.filter((x) => x.amount > 0);
  const index = new Map(payments.map((x) => [x.id, x]));
  const progress = bills.map((b) => invoiceProgress(b, index, state.today));
  const total = sum(progress.map((p) => p.rest)),
    late = sum(progress.filter((p) => p.overdue).map((p) => p.rest));
  const unchecked = bills.filter(
    (b, i) => b.customer && !b.paidOn && progress[i].rest,
  );
  const toReview = new Set(unchecked);
  const list = bills
    .map((b, i) => {
      const { paid, rest, links, status, overdue } = progress[i];
      const strong = (x) => x.amount === rest && invoiceReference(x, b.number);
      const score = (x) => Number(x.amount === rest) + 2 * Number(strong(x));
      const matches = payments
        .filter(
          (x) =>
            !used.has(x.id) &&
            x.day >= b.day &&
            (String(x.purpose || "")
              .toLowerCase()
              .includes(b.number.toLowerCase()) ||
              x.party.toLowerCase() === b.party.toLowerCase() ||
              x.amount === rest),
        )
        .sort((a, b) => score(b) - score(a));
      const hint = matches.find(strong);
      const confirmed = links.map((id) => index.get(id)).filter(Boolean);
      const candidates = [...confirmed, ...matches.slice(0, 30)];
      const incoming = confirmed
        .map((x) =>
          B(
            "booking:" + esc(x.id),
            "<span>" +
              esc(x.party) +
              "<small>" +
              contactDay(x.day) +
              " · " +
              esc(accountLabel(x)) +
              "</small></span><strong>" +
              flowMoney(x.amount) +
              "</strong>",
            "ledger-line",
          ),
        )
        .join("");
      return `<details class="invoice-row" data-check="${toReview.has(b)}" data-invoice-kind="${overdue ? "past" : rest ? "open" : "done"}">
      <summary><span class="invoice-identity"><strong>${esc(b.number + " · " + b.party)}</strong><small>${status}</small>${hint ? "<small>Betrag und Nummer passen · " + contactDay(hint.day) + "</small>" : ""}</span><b>${flowMoney(rest || Math.max(0, paid - b.gross))}</b></summary>
      <div class="invoice-details">
      <dl class="invoice-totals">
        <div><dt>Rechnungsbetrag</dt><dd>${flowMoney(b.gross)}</dd></div>
        <div><dt>Bankzahlungen</dt><dd>${flowMoney(paid)}</dd></div>
        <div><dt>Ohne Zahlungsnachweis</dt><dd>${flowMoney(rest)}</dd></div>
      </dl>
      <div class="invoice-context">${pair("Datum", contactDay(b.day) + (b.due ? " · fällig " + contactDay(b.due) : ""))}
        ${b.customer ? pair("Kundennummer", esc(b.customer)) : ""}
        ${b.paidOn ? pair("Bezahlt laut Lexware", contactDay(b.paidOn)) : ""}
        ${pair("Offen laut Export", b.open == null ? "Fehlt im Export" : flowMoney(b.open))}
      </div>
      <div class="invoice-columns"><div>
      ${incoming}
      <form data-invoice="${i}">${links.some((id) => !index.has(id)) ? noted("Verknüpfte Buchung fehlt. Erneutes Speichern entfernt die fehlende Zuordnung.") : ""}
      ${candidates.map((x) => `<label class="row"><input type="checkbox" name="payment" value="${esc(x.id)}" ${links.includes(x.id) ? "checked" : ""}><span>${contactDay(x.day)} · ${esc(x.party)} · ${flowMoney(x.amount)}<small>${esc(x.purpose || "")}</small></span></label>`).join("") || noted("Keine passenden Eingänge gefunden.")}
      ${actions(save("Zahlungen bestätigen"), B("invoice-delete:" + i, "Entfernen", "link"))}</form></div>
      ${state.connections.paper ? '<div class="invoice-paper" data-invoice-docs="' + i + '">' + noted("Paperless-Belege werden geladen …") + "</div>" : ""}
      </div></div></details>`;
    })
    .join("");
  return (
    labHead("Rechnungen", false) + actions(B("articles","Artikel abrechnen"), B("taxes","Steuercheck","link")) +
    '<div id="lex-report"></div>' +
    grid(
      block(
        kpi(
          "Bankabgleich offen · alle Jahre",
          flowMoney(total),
          bills.length + " Ausgangsrechnungen",
        ) +
          (bills.some((b) => b.customer)
            ? pair(
                "Ohne Bezahldatum und vollständigen Bankausgleich",
                String(unchecked.length),
              )
            : "") +
          pair("Davon über Fälligkeit", flowMoney(late)) +
          noted(
            "Auch in Lexware als bezahlt markierte Rechnungen sind hier enthalten, bis die Bankzahlung bestätigt ist.",
          ),
      ),
      block(billUpload()),
    ) +
    (list
      ? block(
          "<h2>Bankabgleich</h2>" +
            (unchecked.length
              ? '<label class="row"><input type="checkbox" id="invoice-unchecked">Nur ohne Bezahldatum und vollständigen Bankausgleich (' +
                unchecked.length +
                ")</label>"
              : "") +
            noted(
              "Vorschläge nach Betrag, Kunde oder Rechnungsnummer. Bestätige Teilzahlungen einzeln.",
            ) +
            list,
          "lab-card gap",
        )
      : "")
  );
}
