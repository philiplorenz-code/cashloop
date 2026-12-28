// Contacts are an index of posted payments. Grouping a supplier does not
// change any booking's category, private/business status or original name.
function contactName(party, names) {
  const name = party.trim().replace(/\s+/g, " ");
  if (names && Object.hasOwn(names, party) && names[party]) return names[party];
  if (
    /^apple(?:\s+(?:services|store|distribution international|retail|online store|itunes)\b|[. ]com\s*\/\s*bill\b|$)/i.test(
      name,
    )
  )
    return "Apple";
  return name;
}

function contactKey(name) {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

function contactDay(day) {
  return day.split("-").reverse().join(".");
}

function contactIndex(rows, names) {
  const groups = new Map();
  for (const x of rows) {
    if (!x.party || x.party === "Ohne Name") continue;
    const name = contactName(x.party, names);
    const key = contactKey(name);
    if (!groups.has(key))
      groups.set(key, {
        name,
        key,
        rows: [],
        roles: new Set(),
        aliases: new Set(),
      });
    const g = groups.get(key);
    g.rows.push(x);
    g.aliases.add(x.party);
    // Refunds on a supplier account do not automatically make it a customer.
    if (x.role === "Lieferant" || x.role === "Kunde") g.roles.add(x.role);
    else if (x.amount < 0) g.roles.add("Lieferant");
  }
  for (const g of groups.values()) {
    if (!g.roles.size) g.roles.add("Zahlungseingang");
    g.rows.reverse();
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.rows[0].day.localeCompare(a.rows[0].day) ||
      a.name.localeCompare(b.name, "de"),
  );
}

function contactMatches(g, search) {
  if (!search) return g.rows;
  const terms = contactKey(search)
    .split(" ")
    .filter((t) => !g.key.includes(t));
  if (!terms.length) return g.rows;
  return g.rows.filter((x) => {
    const amount = (Math.abs(x.amount) / 100).toFixed(2);
    const haystack = [
      x.party,
      x.purpose,
      x.day,
      contactDay(x.day),
      x.account,
      x.bank,
      amount,
      amount.replace(".", ","),
    ]
      .join(" ")
      .toLowerCase();
    return terms.every((t) => haystack.includes(t));
  });
}

// Keep searches in the current tab only. A booking id also locates the
// selected contact after a correction or a manual change to the grouping.
let contactSearch = "",
  contactRole = "",
  contactOpen = "",
  contactLimit = 25,
  contactRowLimit = 15,
  contactDocument = "";

function contactLink(x) {
  if (x.party === "Ohne Name" || !data.some((row) => row.id === x.id))
    return "";
  return `<button class="link" type="button" data-contact-jump="${esc(x.id)}">Zum Kontakt →</button>`;
}

function contacts() {
  const roles = ["Lieferant", "Kunde", "Zahlungseingang"];
  return (
    head("Kontakte", B("docs", "Dokumente →", "link")) +
    block(
      `<div class="contact-tools">
      ${field("Kontakt oder Buchung suchen", `<input type="search" autocomplete="off" id="contact-search" placeholder="Name, Belegnr., Betrag, Datum" value="${esc(contactSearch)}">`)}
      ${field("Kontaktart", `<select id="contact-role"><option value="">Alle Kontakte</option>${roles.map((r) => `<option ${r === contactRole ? "selected" : ""}>${r}</option>`).join("")}</select>`)}
    </div>
    <div id="contact-results">${contactResults()}</div>`,
      "contacts-panel",
    )
  );
}

// A refresh creates a new ledger array. Reuse its index during live search.
const contactCache = new WeakMap();
function contactResults() {
  const cached = contactCache.get(data);
  if (!cached || cached.names !== u.contactNames) {
    contactCache.set(data, {
      names: u.contactNames,
      groups: contactIndex(data, u.contactNames),
    });
  }
  const matches = [];
  for (const g of contactCache.get(data).groups) {
    if (contactRole && !g.roles.has(contactRole)) continue;
    const rows = contactMatches(g, contactSearch);
    if (rows.length) matches.push({ g, rows });
  }
  if (!matches.length)
    return data.length
      ? noted("Keine passenden Kontakte oder Buchungen.") +
          '<button type="button" class="link" data-contact-reset>Suche zurücksetzen</button>'
      : noted(
          "Kontakte entstehen aus den Zahlungspartnern deiner gebuchten Ein- und Ausgänge.",
        ) + B("inbox", "Buchungen importieren →", "link");
  const open =
    contactOpen &&
    matches.find((m) => m.rows.some((x) => x.id === contactOpen));
  if (open) return contactDetail(open.g, open.rows);
  return (
    `<div class="contact-count" role="status">${matches.length} ${matches.length === 1 ? "Kontakt" : "Kontakte"} · Alle Zeiträume</div>` +
    matches
      .slice(0, contactLimit)
      .map(
        ({ g, rows }) =>
          `<button type="button" class="contact-entry" data-contact-open="${esc(rows[0].id)}">
        <span class="contact-initial" aria-hidden="true">${esc(Array.from(g.name)[0]?.toUpperCase() || "?")}</span>
        <span><strong title="${esc(g.name)}">${esc(g.name.length > 64 ? g.name.slice(0, 61) + "…" : g.name)}</strong><small>${[...g.roles].join(" · ")}</small></span>
        <span class="contact-right">${contactDay(rows[0].day)}<small>${rows.length} ${rows.length === 1 ? "Buchung" : "Buchungen"}</small></span>
        <span class="contact-chevron" aria-hidden="true"></span>
      </button>`,
      )
      .join("") +
    (matches.length > contactLimit
      ? '<button type="button" data-contact-more class="link">Weitere Kontakte</button>'
      : "") +
    noted(
      "Ausgehende Zahlungen markieren Kontakte als Lieferanten. Die Zuordnung zum Gewerbe bestimmst du in der Buchung.",
    )
  );
}

function contactDetail(g, rows) {
  const aliases = [...g.aliases].sort();
  const linked = new Map();
  for (const [docID, id] of Object.entries(u.links)) {
    if (!id) continue;
    if (!linked.has(id)) linked.set(id, []);
    linked.get(id).push(docID);
  }
  return (
    `<button type="button" data-contact-close class="link gap">← Alle Kontakte</button>
    <div class="spread wrap gap"><h2>${esc(g.name)}</h2>${badge([...g.roles].join(" · "))}</div>
    <details class="contact-alias"><summary>Namen zuordnen (${aliases.length})</summary>
      ${noted("Gib gleichen Anbietern denselben Kontaktnamen. Das gilt auch für künftige Buchungen mit genau diesem Namen. Leer lassen für die automatische Zuordnung.")}
      <div class="contact-tools">
        ${field("Name in der Buchung", `<select id="contact-source">${aliases.map((a) => `<option value="${esc(a)}">${esc(a)}</option>`).join("")}</select>`)}
        ${field("Kontaktname", `<input id="contact-name" list="contact-options" maxlength="240" value="${esc(g.name)}">`)}
        <datalist id="contact-options">${contactCache
          .get(data)
          .groups.map((entry) => `<option value="${esc(entry.name)}"></option>`)
          .join("")}</datalist>
        <button type="button" data-contact-save>Zuordnen</button>
      </div>
    </details>
    <div class="contact-count" role="status">${rows.length} ${rows.length === 1 ? "Buchung" : "Buchungen"} · Neueste zuerst</div>` +
    rows
      .slice(0, contactRowLimit)
      .map((x) => {
        const docs = linked.get(x.id) || [];
        return `<div class="contact-payment">
        <div>
          <strong>Buchungstag ${contactDay(x.day)}</strong>
          <small>${esc(x.party)} · ${esc(accountLabel(x))}</small>
          ${x.purpose ? `<p>${esc(x.purpose)}</p>` : ""}
          ${docs
            .map((id) => {
              const d = documentsList?.find((doc) => String(doc.id) === id);
              return d
                ? `<a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(d.title)} ↗</a>`
                : `<small>Dokument #${esc(id)}</small>`;
            })
            .join("")}
        </div>
        <div class="contact-right">
          <strong>${eur(x.amount / 100)}</strong>
          ${B("booking:" + esc(x.id), "Buchung öffnen", "link")}
          ${state.connections.paper ? `<button type="button" class="link" data-contact-doc="${esc(x.id)}">Rechnung zuordnen</button>` : ""}
        </div>
        ${contactDocument === x.id && state.connections.paper ? contactPicker(x) : ""}
      </div>`;
      })
      .join("") +
    (rows.length > contactRowLimit
      ? '<button type="button" data-contact-older class="link">Ältere Buchungen</button>'
      : "")
  );
}

function contactScore(x, doc) {
  const dayDiff = Math.abs(Date.parse(x.day) - Date.parse(doc.day)) / 86400000;
  const key = contactKey(contactName(x.party, u.contactNames));
  const party = doc.party && contactKey(contactName(doc.party, u.contactNames));
  const named =
    key === party || (key.length >= 4 && contactKey(doc.title).includes(key));
  return (named ? 2 : 0) + (Number.isFinite(dayDiff) ? 1 / (dayDiff + 1) : 0);
}

// Build once for the entire Paperless page, not once per invoice.
function contactDocumentIndex(rows) {
  const byDay = new Map(),
    byName = new Map();
  for (const x of rows) {
    const key = contactKey(contactName(x.party, u.contactNames));
    const day = Date.parse(x.day);
    if (!byName.has(key)) byName.set(key, []);
    if (!byDay.has(day)) byDay.set(day, []);
    byName.get(key).push(x);
    byDay.get(day).push(x);
  }
  return (doc) => {
    const key = doc.party && contactKey(contactName(doc.party, u.contactNames));
    const matches = new Set(byName.get(key));
    const day = Date.parse(doc.day);
    if (Number.isFinite(day)) {
      for (let offset = -7; offset <= 7; offset++) {
        for (const x of byDay.get(day + offset * 86400000) || [])
          matches.add(x);
      }
    }
    return [...matches]
      .map((x) => ({ x, score: contactScore(x, doc) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 40)
      .map((m) => m.x);
  };
}

function contactPicker(x) {
  if (!documentsList?.length)
    return noted(
      "Keine freigegebenen Dokumente mit dem Tag „cashloop“ gefunden.",
    );
  const ranked = documentsList
    .map((doc) => ({ doc, score: contactScore(x, doc) }))
    .sort((a, b) => b.score - a.score);
  return `<div class="contact-tools contact-picker">${field(
    "Paperless-Dokument",
    `<select id="contact-invoice"><option value="">Rechnung auswählen</option>${ranked
      .map(
        ({ doc }) =>
          `<option value="${esc(doc.id)}">${esc([doc.day, doc.title, doc.party, u.links[doc.id] ? "zugeordnet" : ""].filter(Boolean).join(" · "))}</option>`,
      )
      .join("")}</select>`,
  )}
    <button type="button" class="primary" data-contact-link disabled>Verknüpfen</button></div>`;
}

app.addEventListener("input", (e) => {
  if (e.target.id !== "contact-search") return;
  contactSearch = e.target.value;
  contactOpen = contactDocument = "";
  contactLimit = 25;
  document.getElementById("contact-results").innerHTML = contactResults();
});
app.addEventListener("change", (e) => {
  if (e.target.id === "contact-role") {
    contactRole = e.target.value;
    contactOpen = contactDocument = "";
    contactLimit = 25;
    document.getElementById("contact-results").innerHTML = contactResults();
  }
  if (e.target.id === "contact-invoice")
    app.querySelector("[data-contact-link]").disabled = !e.target.value;
});

app.addEventListener("click", (e) => {
  const button = e.target.closest("button");
  if (!button) return;
  const d = button.dataset;
  if (!Object.keys(d).some((k) => k.startsWith("contact"))) return;
  run(async () => {
    if (
      d.contactOpen ||
      d.contactJump ||
      "contactClose" in d ||
      "contactReset" in d
    ) {
      if (d.contactJump || "contactReset" in d)
        contactSearch = contactRole = "";
      contactOpen = d.contactOpen || d.contactJump || "";
      contactDocument = "";
      contactRowLimit = 15;
      page = "contacts";
      window.scrollTo(0, 0);
    } else if ("contactMore" in d) contactLimit += 25;
    else if ("contactOlder" in d) contactRowLimit += 15;
    else if ("contactSave" in d) {
      const source = document.getElementById("contact-source").value;
      const name = document.getElementById("contact-name").value.trim();
      u.contactNames = { ...u.contactNames, [source]: name };
      if (!name) delete u.contactNames[source];
      contactOpen = data.find((x) => x.party === source).id;
      contactSearch = contactRole = contactDocument = "";
      toast = "Kontakt aktualisiert.";
    } else if (d.contactDoc) {
      if (contactDocument === d.contactDoc) contactDocument = "";
      else {
        documentsList = await api("documents");
        contactDocument = d.contactDoc;
      }
    } else if ("contactLink" in d) {
      const id = document.getElementById("contact-invoice").value;
      if (!id) return;
      if (
        u.links[id] &&
        u.links[id] !== contactDocument &&
        !confirm("Die bisherige Buchungszuordnung dieser Rechnung ersetzen?")
      )
        return;
      u.links[id] = contactDocument;
      contactDocument = "";
      toast = "Rechnung zugeordnet.";
    }
  });
});
