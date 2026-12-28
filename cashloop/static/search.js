const searchGroups = [
  "Bereiche",
  "Konten",
  "Kontakte",
  "Kategorien",
  "Rechnungen & Belege",
  "Buchungen",
];

const searchNumber = new Intl.NumberFormat("de-DE", {
  maximumFractionDigits: 2,
});
const searchMoney = (cents) => searchNumber.format(cents / 100) + " €";

function searchText(value) {
  return String(value ?? "")
    .toLowerCase()
    .replaceAll("ß", "ss")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .trim();
}

function searchInput(value) {
  const clean = searchText(value);
  const comparison = clean.match(
    /^(.*?)\b(uber|ab|unter|bis)\s+(\d+(?:[.,]\d{1,2})?)\s*(?:€|eur)?\s*$/,
  );
  return {
    words: (comparison ? comparison[1] : clean)
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 12),
    operator: comparison?.[2],
    amount: comparison
      ? Math.round(Number(comparison[3].replace(",", ".")) * 100)
      : null,
  };
}

// The searchable content and the entered terms only live in this tab.
function createSearchIndex() {
  const results = [];
  const add = (
    group,
    title,
    detail,
    open,
    search = "",
    amount = null,
    after = null,
  ) =>
    results.push({
      group,
      title,
      detail,
      open,
      name: searchText(title),
      text: searchText([title, detail, search].join(" ")),
      amount,
      after,
    });
  for (const [action, title, terms = ""] of [
    ["home", "Überblick", "Startseite Dashboard"],
    ...navAreas.flatMap(({ key, name, links = [], more = [] }) => [
      ...(key === "home" ? [] : [[key, name]]),
      ...[...links, ...more].filter(([id]) => id !== key),
    ]),
    ["chat", "Chat", "Assistent KI"],
    ["profile", "Einstellungen", "Profil"],
    ["shortcuts", "Schnellzugriff", "Favoriten Link Lesezeichen"],
    ["push", "Benachrichtigungen", "Push iPhone"],
    ["bunq", "bunq", "Bank verbinden Synchronisation"],
  ]) {
    add("Bereiche", title, "", () => go(action), [
      terms,
      {
        insights: "Insights Hinweise Sparen",
        invoices: "Lexware Forderungen offene Posten",
        policies: "Versicherung BU Berufsunfähigkeit Rente Altersvorsorge Sparfonds",
        invest: "Portfolio ETF Rechner Investieren",
        shopping: "Kassenzettel Lebensmittel Essen Bons",
        plan: "Prognose Wünsche Finanzplanung",
        network: "Sankey Geldfluss Überweisungen Umbuchungen",
        calendar: "Termine Fälligkeiten Kalender Gehalt",
        review: "Wrapped Monatsrückblick Jahresrückblick",
      }[action],
    ].filter(Boolean).join(" "));
  }

  for (const account of accountIndex.values()) {
    const tags = accountMeta(account.acct).tags.join(" · ");
    add("Konten", accountLabel(account), tags, () => {
      Object.assign(accountDirectoryFilter, {
        search: "",
        recent: false,
        favorites: false,
      });
      const time =
        account.day &&
        !account.day.startsWith(query.time) &&
        account.day > query.time
          ? month(account.day)
          : query.time;
      query = { ...empty, time, account: account.acct };
      return go("accounts");
    });
  }

  const contacts = new Map(),
    categories = new Map();
  function addPeriod(map, key, name, row) {
    if (!map.has(key))
      map.set(key, {
        name,
        periods: new Set(),
        aliases: new Set(),
        latest: "",
      });
    const group = map.get(key);
    group.periods.add(row.budgetMonth);
    group.periods.add(row.budgetMonth.slice(0, 4));
    if (row.budgetMonth > group.latest) group.latest = row.budgetMonth;
    return group;
  }
  for (const row of data) {
    if (row.party && row.party !== "Ohne Name") {
      const name = contactName(row.party, u.contactNames);
      addPeriod(contacts, contactKey(name), name, row).aliases.add(row.party);
    }
    if (row.category) addPeriod(categories, row.category, row.category, row);
  }
  for (const { name, aliases, periods, latest } of contacts.values()) {
    add(
      "Kontakte",
      name,
      label(latest),
      () =>
        show({
          time: periods.has(query.time) ? query.time : latest,
          contact: name,
        }),
      [...aliases].join(" "),
    );
  }
  for (const { name, periods, latest } of categories.values()) {
    add("Kategorien", name, label(latest), () =>
      show({
        time: periods.has(query.time) ? query.time : latest,
        category: name,
      }),
    );
  }

  for (const row of [...state.bookings].reverse()) {
    if (row.original || row.day > state.today) continue;
    const detail = [
      contactDay(row.day),
      searchMoney(row.amount),
      accountLabel(row),
    ].join(" · ");
    const alias = row.party ? contactName(row.party, u.contactNames) : "";
    const amount = Math.abs(row.amount);
    add(
      "Buchungen",
      row.party || "Buchung",
      detail,
      () => {
        selected = row.id;
        page = "booking";
      },
      [
        row.day,
        alias,
        row.category,
        row.purpose,
        row.transfer ? "Überweisung Umbuchung" : row.kind,
        (amount / 100).toFixed(2),
        (amount / 100).toFixed(2).replace(".", ","),
      ].join(" "),
      amount,
    );
  }

  for (const receipt of state.receipts || []) {
    add(
      "Rechnungen & Belege",
      receipt.party || "Kassenzettel",
      receipt.day ? contactDay(receipt.day) : "Datum fehlt",
      () => {
        selected = receipt.id;
        page = "receipt";
      },
      "Beleg Kassenzettel",
    );
  }
  for (const doc of (state.connections.paper && documentsList) || []) {
    add(
      "Rechnungen & Belege",
      doc.title || "Dokument",
      [doc.type, doc.day && contactDay(doc.day)].filter(Boolean).join(" · "),
      () => go("docs"),
      doc.party,
      null,
      () => {
        if (page === "docs") {
          document
            .querySelector(`[data-doc="${CSS.escape(String(doc.id))}"]`)
            ?.focus();
        }
      },
    );
  }
  for (const invoice of u.invoices || []) {
    add(
      "Rechnungen & Belege",
      "Rechnung " + invoice.number,
      [invoice.party, contactDay(invoice.day), eur(invoice.gross / 100)].join(
        " · ",
      ),
      () => go("invoices"),
      "",
      null,
      () => {
        if (page !== "invoices") return;
        const i = (u.invoices || []).findIndex(
          (item) => invoiceLinkKey(item) === invoiceLinkKey(invoice),
        );
        const details = document
          .querySelector(`[data-invoice="${i}"]`)
          ?.closest("details");
        if (details) {
          details.open = true;
          details.querySelector("summary").focus();
        }
      },
    );
  }
  return results;
}

function quickSearch(index, value) {
  const { words, operator, amount } = searchInput(value);
  if (!words.length && !operator)
    return index.filter((item) => item.group === "Bereiche").slice(0, 8);
  const matches = new Map();
  const phrase = words.join(" ");
  for (const item of index) {
    if (operator) {
      if (item.amount == null) continue;
      if (
        (operator === "uber" && item.amount <= amount) ||
        (operator === "ab" && item.amount < amount) ||
        (operator === "unter" && item.amount >= amount) ||
        (operator === "bis" && item.amount > amount)
      )
        continue;
    }
    if (!words.every((word) => item.text.includes(word))) continue;
    const rank =
      item.name === phrase
        ? 0
        : item.name.startsWith(phrase)
          ? 1
          : item.name.includes(phrase)
            ? 2
            : 3;
    if (!matches.has(item.group)) matches.set(item.group, []);
    const group = matches.get(item.group);
    const position = group.findIndex((other) => other.rank > rank);
    const max = item.group === "Buchungen" ? 7 : 4;
    if (position === -1 && group.length >= max) continue;
    group.splice(position === -1 ? group.length : position, 0, { item, rank });
    if (group.length > max) group.pop();
  }
  return searchGroups.flatMap((group) =>
    (matches.get(group) || []).map(({ item }) => item),
  );
}

let searchDialog;

function openQuickSearch() {
  if (page === "login" || !state || searchDialog?.open) return;
  const dialog = document.createElement("dialog");
  dialog.className = "quick-search";
  dialog.setAttribute("aria-labelledby", "quick-search-title");
  dialog.innerHTML = `<header><h2 id="quick-search-title">Suche</h2><button class="link" type="button" data-search-close>Schließen</button></header>
    <input id="quick-search-text" type="search" aria-label="Cashloop durchsuchen" placeholder="Konto, Buchung oder Funktion …" maxlength="160" autocomplete="off" spellcheck="false" autofocus>
    <div class="search-results" role="region" aria-label="Treffer"></div>
    <p class="search-status" role="status"></p>`;
  document.body.append(dialog);
  searchDialog = dialog;
  const input = dialog.querySelector("input");
  const area = dialog.querySelector(".search-results");
  const status = dialog.querySelector(".search-status");
  const index = createSearchIndex();
  let current = [];
  let pending;
  function paint() {
    current = quickSearch(index, input.value);
    status.textContent = current.length
      ? input.value
        ? current.length + " angezeigte Treffer"
        : ""
      : "Keine Treffer. Prüfe den Suchbegriff oder suche nach einem Betrag wie „über 500 €“.";
    let lastGroup;
    area.innerHTML = current
      .map((item, i) => {
        const heading =
          item.group === lastGroup ? "" : `<h3>${item.group}</h3>`;
        lastGroup = item.group;
        return (
          heading +
          `<button type="button" data-result="${i}"><span>${esc(item.title)}${item.detail ? "<small>" + esc(item.detail) + "</small>" : ""}</span><span aria-hidden="true">↗</span></button>`
        );
      })
      .join("");
    area.scrollTop = 0;
  }
  function open(item) {
    if (!item) return;
    dialog.close();
    run(item.open).then(() => item.after?.());
  }
  dialog.addEventListener("input", () => {
    clearTimeout(pending);
    pending = setTimeout(paint, 80);
  });
  dialog.addEventListener("keydown", (event) => {
    if (
      event.key === "Escape" ||
      event.key === "ArrowLeft" ||
      event.key === "ArrowRight"
    )
      event.stopPropagation();
    if (event.key === "Enter" && event.target === input) {
      event.preventDefault();
      clearTimeout(pending);
      paint();
      open(current[0]);
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const buttons = [...area.querySelectorAll("button")];
    const position = buttons.indexOf(document.activeElement);
    if (event.target !== input && position === -1) return;
    event.preventDefault();
    if (event.key === "ArrowDown") buttons[position + 1]?.focus();
    else if (position <= 0) input.focus();
    else buttons[position - 1].focus();
  });
  dialog.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (event.target === dialog || button?.hasAttribute("data-search-close"))
      return dialog.close();
    if (button?.hasAttribute("data-result"))
      open(current[Number(button.dataset.result)]);
  });
  dialog.addEventListener(
    "close",
    () => {
      clearTimeout(pending);
      dialog.remove();
      if (searchDialog === dialog) searchDialog = null;
    },
    { once: true },
  );
  paint();
  dialog.showModal();
  input.focus();
}

app.addEventListener("click", (event) => {
  if (event.target.closest("[data-search-open]")) openQuickSearch();
});
document.addEventListener("keydown", (event) => {
  if (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    event.key.toLowerCase() === "k"
  ) {
    if (!state || page === "login") return;
    event.preventDefault();
    openQuickSearch();
  }
});
