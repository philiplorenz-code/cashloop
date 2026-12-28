const sum = (a) => a.reduce((s, n) => s + n, 0),
  money = (n) => Math.round(n * 100) / 100;
const empty = {
  time: "",
  role: "Alle",
  party: "Alle",
  contact: "Alle",
  type: "Alle",
  scope: "Alle",
  category: "Alle",
  bank: "Alle",
  account: "Alle",
  accountTag: "Alle",
  code: "Alle",
  min: "",
  group: "Kategorie",
  measure: "Automatisch",
};
let state,
  u,
  query,
  draft,
  chatQuery,
  data = [],
  times = [],
  page = "home",
  previous,
  edit = -1,
  organize = false,
  mode = "Grafik",
  slide = 0,
  annual = false,
  details = false,
  wish = -1,
  cautious = false,
  toast = "",
  selected,
  limit = 60;
const month = (d) => d.slice(0, 7);
const shift = (m, delta) =>
  new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + delta, 1))
    .toISOString()
    .slice(0, 7);
const label = (m) =>
  m.length === 4 ? m : months[+m.slice(5) - 1] + " " + m.slice(0, 4);
const accountIndex = new Map();
function indexAccounts() {
  accountIndex.clear();
  for (const x of [...state.bookings, ...(state.snapshots || [])]) {
    x.importedBank ??= x.bank || "";
    x.bank = u.bankNames[x.acct] || x.importedBank || "Bank unbekannt";
    if (!accountIndex.has(x.acct) || accountIndex.get(x.acct).day <= x.day) accountIndex.set(x.acct, x);
  }
  const seen = new Set(),
    duplicate = new Set();
  for (const x of accountIndex.values()) {
    const name = x.account + " · " + x.bank;
    if (seen.has(name)) duplicate.add(name);
    seen.add(name);
    x.displayAccount = name;
  }
  for (const x of accountIndex.values()) {
    const suffix = duplicate.has(x.displayAccount)
      ? " · " + x.acct.slice(0, 5)
      : "";
    x.displayAccount += suffix;
    x.bankAccountLabel = x.account + suffix;
  }
}
function accountLabel(x) {
  return accountIndex.get(x.acct)?.displayAccount || x.account;
}
const tagKey = (name) => name.normalize("NFC").toLocaleLowerCase("de");
function accountMeta(acct) {
  const all = u?.accountMeta;
  const entry = all && Object.hasOwn(all, acct) && all[acct];
  return {
    tags: Array.isArray(entry?.tags)
      ? entry.tags.filter((tag) => typeof tag === "string")
      : [],
    favorite: entry?.favorite === true,
  };
}
function accountHasTag(acct, tag) {
  return (
    !tag ||
    tag === "Alle" ||
    accountMeta(acct).tags.some((name) => tagKey(name) === tagKey(tag))
  );
}
function accountTags(selected = "Alle") {
  const options = new Map(
    [...accountIndex.keys()].flatMap((key) =>
      accountMeta(key).tags.map((tag) => [tagKey(tag), tag]),
    ),
  );
  if (selected !== "Alle") options.set(tagKey(selected), selected);
  return [...options.values()].sort((a, b) => a.localeCompare(b, "de"));
}
function accountTagFilter(q) {
  const tags = accountTags(q.accountTag || "Alle");
  if (!tags.length) return "";
  return control("accountTag", "Kontogruppe", ["Alle", ...tags], q);
}
function saveAccountMeta(form) {
  const fields = new FormData(form);
  const acct = fields.get("acct");
  if (!accountIndex.has(acct)) throw Error("Dieses Konto fehlt.");
  const tags = new Map();
  for (const value of String(fields.get("tags") || "").split(",")) {
    const tag = value.trim().replace(/\s+/gu, " ").normalize("NFC");
    if (!tag) continue;
    if (tag.length > 32 || tagKey(tag) === "alle")
      throw Error(
        "Nutze Gruppennamen mit maximal 32 Zeichen. „Alle“ ist reserviert.",
      );
    if (!tags.has(tagKey(tag))) tags.set(tagKey(tag), tag);
  }
  if (tags.size > 8) throw Error("Pro Konto sind bis zu acht Gruppen möglich.");
  const favorite = fields.has("favorite");
  const next = {
    ...u.accountMeta,
    [acct]: { tags: [...tags.values()], favorite },
  };
  if (!tags.size && !favorite) delete next[acct];
  const bps = Math.round(Number(fields.get("share") ?? 100) * 100);
  if (!Number.isInteger(bps) || bps < 0 || bps > 10000) throw Error("Anteil zwischen 0 und 100 % angeben.");
  const rules = { ...u.ownership };
  if (bps === 10000) delete rules[acct];
  else rules[acct] = { bps, purpose: String(fields.get("purpose") || "").trim() };
  u.ownership = rules;
  u.accountMeta = next;
  toast = "Konto gespeichert.";
}
function accountMatches(q, x) {
  // Widgets saved before the account picker used the original display name.
  return (
    (!q.bank || q.bank === "Alle" || q.bank === x.bank) &&
    accountHasTag(x.acct, q.accountTag) &&
    (!q.account ||
      q.account === "Alle" ||
      q.account === x.acct ||
      q.account === x.account)
  );
}
function bankOptions(q) {
  const banks = new Set([...accountIndex.values()].map((x) => x.bank));
  if (q.bank && q.bank !== "Alle") banks.add(q.bank);
  return ["Alle", ...[...banks].sort((a, b) => a.localeCompare(b, "de"))];
}
async function saveBank() {
  const key = val("bankAccount"),
    name = val("bankName");
  if (!accountIndex.has(key) || name === "Alle")
    throw Error("Bitte Konto und Banknamen prüfen.");
  const bankNames = { ...u.bankNames };
  if (name) bankNames[key] = name;
  else delete bankNames[key];
  const prefs = { ...u, bankNames };
  const { rev } = await api("prefs", { prefs, rev: state.rev });
  hydrate({ ...state, prefs, rev });
  query.bank = "Alle";
  toast = name ? "Bank zugeordnet." : "Automatische Zuordnung aktiv.";
}
function accountPicker(q, editBank = false) {
  const filter = { ...q, account: "Alle" };
  const items = [...accountIndex.values()]
    .filter((x) => accountMatches(filter, x) || x.acct === q.account)
    .sort(
      (a, b) =>
        Number(accountMeta(b.acct).favorite) -
          Number(accountMeta(a.acct).favorite) ||
        accountLabel(a).localeCompare(accountLabel(b), "de"),
    );
  const selected = q.account || "Alle";
  const first = editBank
    ? '<option value="">Konto auswählen</option>'
    : "<option>Alle</option>";
  const legacy =
    selected !== "Alle" && !accountIndex.has(selected)
      ? `<option selected>${esc(selected)}</option>`
      : "";
  const choices = items
    .map(
      (x) =>
        `<option value="${esc(x.acct)}" ${selected === x.acct ? "selected" : ""}>${accountMeta(x.acct).favorite ? "★ " : ""}${esc(accountLabel(x))}</option>`,
    )
    .join("");
  return field(
    "Konto",
    `<select ${editBank ? 'id="bankAccount" required' : 'data-key="account"'}>${first}${legacy}${choices}</select>`,
  );
}
function hydrate(s) {
  insightCache.clear();
  state = s;
  u = {
    widgets: [],
    hidden: [],
    codes: {},
    wishes: [],
    assets: [],
    buffer: 0,
    liquid: null,
    rate: 0,
    held: 0,
    mail: { clock: "08:00" },
    links: {},
    bankNames: {},
    accountMeta: {},
    ...s.prefs,
  };
  indexAccounts();
  const blocked = new Set(
    s.bookings.filter((x) => x.transfer).map((x) => x.id),
  );
  data = s.bookings
    .filter(
      (x) =>
        !x.original &&
        !x.transfer &&
        !blocked.has(x.parent) &&
        x.day <= s.today,
    )
    .map((x) => ({
      ...x,
      budgetMonth: x.budgetMonth || month(x.day),
      p: x.party,
      r: x.role,
      c: x.category,
      t: x.amount < 0 ? "Ausgabe" : "Einnahme",
      scope: x.role === "Privat" ? "Privat" : "Gewerbe",
      n: Math.abs(x.amount) / 100,
    }));
  const periods = new Set([
    month(s.today),
    ...data.map((x) => x.budgetMonth),
    ...s.bookings.filter((x) => x.day <= s.today).map((x) => month(x.day)),
    ...(s.snapshots || []).map(x => month(x.day)),
    ...u.assets.map((x) => month(x.day)),
    ...s.receipts.map((x) => month(x.day)),
  ]);
  times = [
    ...new Set([...periods, ...Array.from(periods, (m) => m.slice(0, 4))]),
  ]
    .sort()
    .reverse();
  const current = month(s.today);
  empty.time =
    data.reduce((latest, x) => {
      const period = x.budgetMonth > current ? month(x.day) : x.budgetMonth;
      return period > latest ? period : latest;
    }, "") || current;
  query ??= { ...empty };
  if (!times.includes(query.time)) query.time = empty.time;
}
function totals(q) {
  const match = (k, v) => q[k] === "Alle" || q[k] === v;
  const contact =
    q.contact && q.contact !== "Alle" ? contactKey(q.contact) : "";
  const rows = data.filter(
    (x) =>
      x.budgetMonth.startsWith(q.time) &&
      match("scope", x.scope) &&
      match("role", x.r) &&
      match("category", x.c) &&
      match("type", x.t) &&
      match("party", x.p) &&
      (!contact ||
        contactKey(contactName(x.party, u.contactNames)) === contact) &&
      accountMatches(q, x),
  );
  const filtered = (
    q.code === "Alle"
      ? rows
      : rows.flatMap((x) => {
          const receipt = state.receipts.find(
            (b) => b.booking === x.id && b.reviewed,
          );
          const n = sum(
            (receipt?.items || [])
              .filter((i) => u.codes[i.name] === q.code)
              .map((i) => i.price),
          );
          return n
            ? [
                {
                  ...x,
                  n: Math.abs(n) / 100,
                  t: n < 0 ? "Einnahme" : "Ausgabe",
                },
              ]
            : [];
        })
  ).filter((x) => x.n >= Number(q.min));
  const value = (t) =>
    sum(filtered.filter((x) => x.t === t).map((x) => Math.round(x.n * 100))) /
    100;
  const inc = value("Einnahme"),
    out = value("Ausgabe"),
    net = money(inc - out);
  const metric =
    q.measure === "Automatisch"
      ? inc && out
        ? "Überschuss"
        : inc
          ? "Einnahmen"
          : "Ausgaben"
      : q.measure;
  return {
    rows: filtered,
    inc,
    out,
    net,
    rate: inc ? pct((net / inc) * 100) : "–",
    metric,
    amount: metric === "Überschuss" ? net : metric === "Einnahmen" ? inc : out,
  };
}
function rows(q) {
  const all = totals(q).rows.slice().reverse();
  return (
    all
      .slice(0, limit)
      .map((x) =>
        B(
          "booking:" + esc(x.id),
          `<span>${esc(x.p)}<small>${esc(bookingDate(x) + " · " + x.c)}</small></span><strong>${x.t === "Ausgabe" ? "−" : "+"}${eur(x.n)}</strong>`,
          "ledger-line",
        ),
      )
      .join("") +
      (all.length > limit ? B("more", "Weitere anzeigen", "link") : "") ||
    noted("Keine passenden Buchungen.")
  );
}
function ownership(acct) {
  return u.ownership?.[acct] ?? { bps: 10000, purpose: "" };
}
function ownBalance(x) {
  const bps = ownership(x.acct).bps;
  if (bps === 10000) return x.balance;
  const amount = Math.abs(x.balance);
  return Math.sign(x.balance) * (Math.floor(amount / 10000) * bps + Math.round((amount % 10000) * bps / 10000));
}
function observeBalance(observed, x) {
  const prev = observed.get(x.acct);
  if (!prev || (x.balance != null && (prev.balance == null || prev.day <= x.day))) observed.set(x.acct, x);
}
function balances(period, filter = empty) {
  const observed = new Map(), assets = new Map();
  for (const rows of [state.bookings, state.snapshots || []])
    for (const x of rows) {
      if (x.day > state.today || x.day.slice(0, period.length) > period || x.parent || !accountMatches(filter, x)) continue;
      observeBalance(observed, x);
    }
  collectAssets(period, filter, assets);
  return balanceSummary(observed, assets);
}
function collectAssets(period, filter, assets) {
  for (const v of (!filter.bank || filter.bank === "Alle") &&
  (!filter.accountTag || filter.accountTag === "Alle") &&
  filter.account === "Alle"
    ? u.assets
    : [])
    if (
      v.day <= state.today &&
      v.day.slice(0, period.length) <= period &&
      (!assets.has(v.name) || assets.get(v.name).day <= v.day)
    )
      assets.set(v.name, v);
}
function balanceSummary(observed, assets) {
  const list = [...observed.values()], valid = list.filter(x => x.balance != null);
  const known = valid.length || assets.size;
  const manual = sum([...assets.values()].map(x => Math.round(x.value * 100)));
  const total = sum(valid.map(x => x.balance)) + manual;
  const own = sum(valid.map(ownBalance)) + manual;
  return { list, assets: [...assets.values()], value: known ? own / 100 : null,
    gross: known ? total / 100 : null, foreign: known ? (total - own) / 100 : null };
}
function periodAccounts() {
  const active = new Set();
  for (const x of state.bookings)
    if (x.day <= state.today && x.day.startsWith(query.time))
      active.add(x.acct);
  return active;
}
const accountDirectoryFilter = { search: "", recent: false, favorites: false };
function accountEditor(x, meta, name) {
  const account = esc(name);
  return `<details class="account-editor">
    <summary aria-label="${account} organisieren"><span aria-hidden="true">Bearbeiten</span></summary>
    <form name="accountMeta" data-account-meta>
      <input type="hidden" name="acct" value="${esc(x.acct)}">
      <label>Kontogruppen
        <input name="tags" type="text" maxlength="270" autocomplete="off" placeholder="z. B. Haushalt, Rücklagen" value="${esc(meta.tags.join(", "))}">
        <small>Mehrere Gruppen mit Komma trennen</small>
      </label>
      <label class="row"><input type="checkbox" name="favorite" ${meta.favorite ? "checked" : ""}>Als Favorit markieren</label>
      <label>Mein Anteil am Saldo (%)
        <input name="share" type="number" inputmode="decimal" min="0" max="100" step="0.01" value="${ownership(x.acct).bps / 100}" required>
        <small>0 % für Fremdgeld, 50 % für ein geteiltes Konto. Gilt rückwirkend für das Vermögen. Buchungen bleiben unverändert.</small>
      </label>
      <label>Fremdanteil für
        <input name="purpose" maxlength="80" placeholder="z. B. Finanzamt" value="${esc(ownership(x.acct).purpose || "")}">
      </label>
      ${save("Konto speichern")}
    </form>
  </details>`;
}
function accountDirectory(
  list,
  active,
  search = "",
  recentOnly = false,
  favoritesOnly = false,
) {
  const keys = search
    .trim()
    .toLocaleLowerCase("de")
    .split(/\s+/)
    .filter(Boolean);
  const banks = new Map();
  const favorites = [];
  let count = 0;
  for (const x of list) {
    if (recentOnly && !active.has(x.acct)) continue;
    const meta = accountMeta(x.acct);
    if (favoritesOnly && !meta.favorite) continue;
    const key = [accountLabel(x), ...meta.tags]
      .join(" ")
      .toLocaleLowerCase("de");
    if (!keys.every((k) => key.includes(k))) continue;
    const bank = accountIndex.get(x.acct)?.bank || x.bank;
    if (!banks.has(bank)) banks.set(bank, []);
    banks.get(bank).push(x);
    if (meta.favorite) favorites.push(x);
    count++;
  }
  if (!count)
    return noted(
      keys.length || recentOnly || favoritesOnly
        ? "Kein Konto gefunden. Prüfe die Filter und den Zeitraum."
        : "Für die Auswahl liegt noch kein Kontostand vor.",
    );
  const number = (n) => (n === 1 ? "1 Konto" : n + " Konten");
  const sumBalances = (items) => {
    const known = items.filter((x) => x.balance != null);
    return known.length ? eur(sum(known.map((x) => x.balance)) / 100) : "–";
  };
  const bankTotals = [...banks].sort(([a], [b]) => a.localeCompare(b, "de"));
  const heading =
    keys.length || recentOnly || favoritesOnly
      ? pair(
          number(count) + " gefunden · bekannte Salden",
          sumBalances(bankTotals.flatMap(([, items]) => items)),
        )
      : "";
  const rows = bankTotals
    .map(([bank, items]) => {
      const known = items.filter((x) => x.balance != null);
      const total = sumBalances(items);
      const sub =
        number(items.length) +
        " · " +
        items.filter((x) => active.has(x.acct)).length +
        " mit Buchungen" +
        (known.length < items.length
          ? " · " + (items.length - known.length) + " ohne Saldo"
          : "");
      const open = keys.length || recentOnly || count <= 12 || banks.size === 1;
      return `<details class="bank-group" ${open || favoritesOnly ? "open" : ""}>
      <summary><span>${esc(bank)}<small>${sub}</small></span><strong>${total}</strong></summary>
      ${items
        .sort(
          (a, b) =>
            Number(active.has(b.acct)) - Number(active.has(a.acct)) ||
            (b.balance ?? -Infinity) - (a.balance ?? -Infinity) ||
            accountLabel(a).localeCompare(accountLabel(b), "de"),
        )
        .map((x) => {
          const name = accountIndex.get(x.acct)?.bankAccountLabel || x.account;
          const older = !x.day.startsWith(query.time);
          const status =
            x.balance == null
              ? "Saldo fehlt"
              : (older ? "Älterer Stand · " : "Stand · ") + contactDay(x.day);
          const meta = accountMeta(x.acct);
          const pin = meta.favorite
            ? '<span class="account-star" aria-label="Favorit">★</span> '
            : "";
          const rule = ownership(x.acct);
          const share = rule.bps < 10000 ? `<small>Mein Anteil ${pct(rule.bps/100)}${x.balance == null ? "" : " · " + flowMoney(ownBalance(x))}${rule.purpose ? " · Rest für " + esc(rule.purpose) : ""}</small>` : "";
          const tags = meta.tags
            .map((tag) => `<small class="account-tag">${esc(tag)}</small>`)
            .join("");
          const row = B(
            "network-acct:" + encodeURIComponent(x.acct),
            `<span>${pin}${esc(name)}<small${older || x.balance == null ? ' class="bank-old"' : ""}>${esc(status)}</small>${share}${tags ? `<span class="account-tags">${tags}</span>` : ""}</span><span class="bank-value${x.balance < 0 ? " bank-debt" : ""}">${x.balance == null ? "–" : eur(x.balance / 100)}<small>Kontenflüsse</small></span>`,
            "bank-row",
          );
          return `<div class="bank-entry">${row}${accountEditor(x, meta, name)}</div>`;
        })
        .join("")}
    </details>`;
    })
    .join("");
  const shortcuts =
    favorites.length && !favoritesOnly && !keys.length && !recentOnly
      ? `<section class="account-favorites" aria-label="Favoriten"><h3>Favoriten</h3><div>${favorites
          .sort((a, b) => accountLabel(a).localeCompare(accountLabel(b), "de"))
          .map((x) =>
            B(
              "network-acct:" + encodeURIComponent(x.acct),
              esc(accountLabel(x)),
            ),
          )
          .join("")}</div></section>`
      : "";
  return heading + shortcuts + rows;
}

// Text search only narrows the directory and keeps the global filters untouched.
if (typeof app !== "undefined") {
  function syncBankToggle() {
    const button = document.getElementById("bankToggle");
    if (!button) return;
    const groups = document.querySelectorAll("#accountDirectory .bank-group");
    button.hidden = groups.length < 2;
    button.textContent = [...groups].some((d) => !d.open)
      ? "Alle öffnen"
      : "Alle schließen";
  }
  app.addEventListener(
    "toggle",
    (e) => {
      if (e.target.matches(".bank-group")) syncBankToggle();
    },
    true,
  );
  app.addEventListener("input", (e) => {
    if (
      !["accountSearch", "accountRecent", "accountFavorites"].includes(
        e.target.id,
      )
    )
      return;
    accountDirectoryFilter.search =
      document.getElementById("accountSearch").value;
    accountDirectoryFilter.recent =
      document.getElementById("accountRecent").checked;
    accountDirectoryFilter.favorites =
      document.getElementById("accountFavorites").checked;
    document.getElementById("accountDirectory").innerHTML = accountDirectory(
      balances(query.time, query).list,
      periodAccounts(),
      accountDirectoryFilter.search,
      accountDirectoryFilter.recent,
      accountDirectoryFilter.favorites,
    );
    syncBankToggle();
  });
  app.addEventListener("click", (e) => {
    const toggle = e.target.closest("#bankToggle");
    if (!toggle) return;
    const groups = [
      ...document.querySelectorAll("#accountDirectory .bank-group"),
    ];
    const open = groups.some((d) => !d.open);
    for (const d of groups) d.open = open;
    syncBankToggle();
  });
}
function bankBalanceChart(accounts) {
  const amounts = new Map();
  for (const account of accounts)
    amounts.set(account.bank, (amounts.get(account.bank) || 0) + account.balance);
  if (amounts.size < 2) return "";
  const groups = [...amounts].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  const peak = Math.abs(groups[0][1]) || 1;
  const entry = ([bank, value]) => amountBar(
    "account-bank:" + encodeURIComponent(bank), bank, value, peak,
  );
  const otherBanks = groups.slice(4);
  return `<div class="bank-chart"><h2>Salden nach Bank</h2><div class="ranking">
    ${groups.slice(0, 4).map(entry).join("")}
    ${otherBanks.length ? `<details><summary>Weitere Banken (${otherBanks.length})</summary>${otherBanks.map(entry).join("")}</details>` : ""}
    </div></div>`;
}

function accounts() {
  const b = balances(query.time, query);
  const pending = state.bookings
    .filter(
      (x) =>
        !x.original &&
        (x.transfer || x.day > state.today) &&
        accountMatches(query, x),
    )
    .reverse();
  const active = periodAccounts();
  const known = b.list.filter((x) => x.balance != null);
  const older = known.filter((x) => !x.day.startsWith(query.time));
  const banks = new Set(
    b.list.map((x) => accountIndex.get(x.acct)?.bank || x.bank),
  );
  const notes = [
    b.list.length === 1
      ? known.length
        ? "1 Konto mit Saldo"
        : "1 Konto ohne Saldo"
      : known.length + " von " + b.list.length + " Konten mit Saldo",
  ];
  if (older.length)
    notes.push(
      older.length + (older.length === 1 ? " älterer Stand" : " ältere Stände"),
    );
  if (b.assets.length) notes.push(b.assets.length + " manuell erfasst");
  const accountAction =
    query.account && accountIndex.has(query.account)
      ? "network-acct:" + encodeURIComponent(query.account)
      : query.accountTag && query.accountTag !== "Alle"
        ? "network-tag"
        : query.bank && query.bank !== "Alle"
          ? "network-bank:" + encodeURIComponent(query.bank)
          : "network";
  const scope = [
    query.accountTag !== "Alle" ? query.accountTag : "",
    query.bank !== "Alle" ? query.bank : "",
    accountIndex.has(query.account) ? accountLabel(accountIndex.get(query.account)) : "",
  ].filter(Boolean);
  const filtersOpen = scope.length || document.getElementById("account-scope")?.open;
  return (
    head("Konten", periods(query)) +
    block(
      `<div class="bank-summary"><div class="bank-total">${kpi("Eigenes Vermögen · " + label(query.time), b.value === null ? "–" : eur(b.value), notes.join(" · "))}
      ${b.foreign ? pair("Gesamtwert", eur(b.gross)) + pair("Fremdanteile", eur(b.foreign)) : ""}
      ${B("wealth", "Vermögensverlauf", "link")}
      ${accountAction === "network" ? "" : B(accountAction, icon("network") + "Flüsse der Auswahl", "link")}</div>
      ${bankBalanceChart(known)}</div>`,
      "bank-overview",
    ) +
    block(
      `<div class="spread wrap"><h2>Nach Bank</h2>${banks.size > 1 ? `<button type="button" class="link" id="bankToggle">${b.list.length <= 12 ? "Alle schließen" : "Alle öffnen"}</button>` : ""}</div>
    <div class="account-directory-tools">
      ${accountIndex.size ? `<input type="search" id="accountSearch" aria-label="Bank, Konto oder Gruppe suchen" placeholder="Konten durchsuchen" autocomplete="off" value="${esc(accountDirectoryFilter.search)}">` : ""}
      <details id="account-scope" ${filtersOpen ? "open" : ""}>
        <summary><span>Konten filtern</span>${scope.length ? `<small>${esc(scope.join(" · "))}</small>` : ""}</summary>
        <div class="bank-filters">${accountTagFilter(query)}${control("bank", "Bank", bankOptions(query), query)}${accountPicker(query)}</div>
      </details>
    </div>
    ${accountIndex.size ? `<div class="account-directory-switches"><label class="row"><input type="checkbox" id="accountRecent" ${accountDirectoryFilter.recent ? "checked" : ""}>Mit Buchungen im Zeitraum</label><label class="row"><input type="checkbox" id="accountFavorites" ${accountDirectoryFilter.favorites ? "checked" : ""}>Nur Favoriten</label></div>` : ""}
    <div id="accountDirectory" aria-live="polite">${accountDirectory(b.list, active, accountDirectoryFilter.search, accountDirectoryFilter.recent, accountDirectoryFilter.favorites)}</div>
    ${noted("Letzter bekannter Saldo bis zum gewählten Zeitraum. Bei gleichem Tag zählt die Reihenfolge im Export. Fehlende Salden sind in den Summen nicht enthalten.")}
    ${b.assets.length ? '<h3 class="gap">Manuelle Werte</h3>' + b.assets.map((v) => pair(esc(v.name) + "<small>" + contactDay(v.day) + "</small>", eur(v.value))).join("") : ""}`,
      "bank-directory gap",
    ) +
    actions(
      B("allocation", "Gehaltsplan"),
      B("invest", "Depot & Rechner"),
      B("bunq", "bunq"),
    ) +
    block(
      (accountIndex.size
        ? `<details><summary>Bank zuordnen</summary><form id="banks">${accountPicker(empty, true)}${field("Bankname", '<input id="bankName" maxlength="80" placeholder="Leer lassen für automatische Zuordnung">')}${actions(save("Zuordnung speichern"))}</form></details>`
        : "") +
        `<details ${!accountIndex.size ? "open" : ""}><summary>Manuelle Werte & Schulden</summary>
      <form id="asset"><h3>Wertstand ergänzen</h3>${noted("Gleicher Name aktualisiert den Wert ab dem gewählten Datum. Schulden negativ eintragen. Im Gesamtwert enthalten, wenn alle Banken und Konten ausgewählt sind.")}<div class="form">${input("assetName", "Name", "")}${field("Stichtag", `<input type="date" id="day" required value="${state.today}" max="${state.today}">`)}${numeric("value", "Wert in €", 0, 1e9, 0.01, -1e9)}</div>${actions(save("Speichern"))}</form>
      ${u.assets.map((v, i) => pair(esc(v.name) + " · " + contactDay(v.day), eur(v.value) + " " + B("dropasset:" + i, "Löschen", "link"))).join("")}</details>
      <details ${limit > 60 ? "open" : ""}><summary>Umbuchungen und ausstehende Zahlungen (${pending.length})</summary><small>Alle Zeiträume · neueste zuerst</small>
      ${pending
        .slice(0, limit)
        .map((x) =>
          pair(
            B(
              "booking:" + esc(x.id),
              esc(x.party) + " · " + contactDay(x.day),
              "link",
            ) +
              "<br><small>" +
              esc(accountLabel(x)) +
              "</small>",
            eur(x.amount / 100),
          ),
        )
        .join("")}
      ${pending.length > limit ? B("more", "Weitere anzeigen", "link") : ""}</details>`,
      "bank-settings gap",
    )
  );
}
function bookingDate(x) {
  const day = contactDay(x.day);
  return x.budgetMonth && x.budgetMonth !== month(x.day)
    ? day + " · für " + label(x.budgetMonth)
    : day;
}
function booking() {
  const x = state.bookings.find((x) => x.id === selected);
  return (
    head(
      "Buchung",
      `<div class="row wrap">${B("cancel", icon("return") + "Zurück", "link")}${contactLink(x)}</div>`,
    ) +
    block(
      `<form id="booking">${kpi(esc(accountLabel(x)) + " · " + bookingDate(x), eur(x.amount / 100))}${x.purpose ? noted(esc(x.purpose)) : ""}<div class="form">${input("party", "Gegenpartei", x.party)}${input("category", "Kategorie", x.category)}${field("Rolle", options("roleEdit", ["Privat", "Kunde", "Lieferant"], x.role))}</div><label class="row"><input type="checkbox" id="transfer" ${x.transfer ? "checked" : ""}>Eigene Umbuchung</label><label class="row"><input type="checkbox" id="bulk">Auf alle bisherigen Buchungen mit gleichem ursprünglichen Namen anwenden</label>${check("future", "Auch bei künftigen Buchungen dieses ursprünglichen Namens anwenden")}${save("Korrektur speichern")}</form>`,
    )
  );
}
function endMonth() {
  return query.time.length === 4
    ? times.find((t) => t.startsWith(query.time) && t.length === 7)
    : query.time;
}
