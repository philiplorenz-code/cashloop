const navAreas = [
  { key: "home", name: "Überblick" },
  { key: "calendar", name: "Kalender" },
  {
    key: "accounts",
    name: "Konten",
    links: [
      ["accounts", "Kontenliste"], ["wealth", "Vermögen"], ["network", "Kontenflüsse"], ["bookings", "Buchungen"],
    ],
    more: [
      ["leisure", "Freizeitkonto"], ["standing", "Daueraufträge"],
      ["salary", "Gehaltsentwicklung"], ["allocation", "Gehaltsplan"], ["contacts", "Kontakte"],
    ],
  },
  {
    key: "spending",
    name: "Ausgaben",
    links: [
      ["spending", "Kategorien"], ["insights", "Spartipps"], ["shopping", "Einkäufe"],
    ],
    more: [
      ["analysis", "Eigene Analyse"], ["lab", "Weitere Auswertungen"],
      ["all-spend", "Ausgabenbuchungen"],
    ],
  },
  {
    key: "inbox",
    name: "Eingang",
    links: [
      ["inbox", "Importe"], ["docs", "Dokumente"], ["invoices", "Rechnungen"],
    ],
    more: [
      ["phone", "Import am iPhone"], ["automations", "Automatisierungen"],
    ],
  },
  {
    key: "wishes",
    name: "Wünsche",
  },
  {
    key: "plan",
    name: "Planung",
    links: [
      ["health", "Finanzcheck"], ["plan", "Prognose"], ["invest", "Depot"],
      ["policies", "Vorsorge"], ["taxes", "Steuern"], ["business", "Gewerbe"], ["review", "Rückblick"],
    ],
  },
];
const navPages = {
  articles: "invoices", digital: "lab", wallet: "lab", experiments: "lab", mobility: "lab",
  cleanup: "lab", bunq: "profile", receipt: "inbox", wish: "wishes", mail: "review",
};

function navLocation(screen) {
  if (screen === "analysis" && mode === "Buchungen")
    return query.type === "Ausgabe" ? "all-spend" : "bookings";
  if (screen === "booking")
    return query.type === "Ausgabe" ? "spending" : "bookings";
  return navPages[screen] || screen;
}

function navArea(location) {
  return navAreas.find(({ key, links = [], more = [] }) =>
    key === location || [...links, ...more].some(([id]) => id === location),
  );
}
Object.assign(paths, {
  salary: "M3 19h18M5 15l4-5 4 3 6-8M14 5h5v5",
  health: "M3 12h5l3-8 4 16 3-8h3",
  wealth: "M3 3v18h18M6 16l5-6 4 3 6-8",
  taxes: "M5 3h14v18H5zM8 7h8M8 12h2m4 0h2M8 16h2m4 0h2",
  articles: "M4 4h16v16H4zM8 8h8M8 12h8M8 16h5",
  calendar: "M5 6h14a2 2 0 0 1 2 2v12H3V8a2 2 0 0 1 2-2m2-3v6m10-6v6M3 11h18m-13 5h2m4 0h2",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
  automations: "M13 2 4 14h7l-1 8 10-12h-7z",
  allocation: "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M12 3v9h9",
  lab: "M10 3a9 9 0 1 0 11 11H10zM14 2v8h8a9 9 0 0 0-8-8",
  policies: "M12 2 3 6v5c0 5 4 9 9 11 5-2 9-6 9-11V6zM8 12l3 3 5-6",
  invest: "M3 3v18h18M6 15l5-6 4 3 6-8m-6 0h6v6",
  contacts:
    "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M22 21v-2a4 4 0 0 0-3-3.9M16 3a4 4 0 0 1 0 8",
  standing:
    "m16 2 4 4-4 4M20 6H8a5 5 0 0 0-5 5m5 11-4-4 4-4M4 18h12a5 5 0 0 0 5-5",
  leisure:
    "M3 9h15v6a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6zM18 10h1a3 3 0 0 1 0 6h-1M6 3v2m4-3v3m4-2v2",
  home: "M3 10 12 3l9 7v10H15v-7H9v7H3z",
  shortcuts: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  push: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0",
  invoices: "M5 3h10l4 4v14H5zM14 3v5h5m-10 4h6m-6 4h6",
  spending: "M3 8h18v12H3zM3 12h18M7 16h4M7 5h10",
  wishes: "M7 11 12 16l5-5a3.5 3.5 0 0 0-5-5 3.5 3.5 0 0 0-5 5ZM4 20h16",
  analysis: "M4 20V10m8 10V4m8 16v-7",
  chat: "M9 19H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-2l-5 3v-3H9Zm-1-9h8m-8 4h5",
  inbox: "M12 3v11m-4-4 4 4 4-4M3 14v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4",
  menu: "M5 11a1 1 0 1 0 0 2 1 1 0 1 0 0-2m7 0a1 1 0 1 0 0 2 1 1 0 1 0 0-2m7 0a1 1 0 1 0 0 2 1 1 0 1 0 0-2",
  bookings: "M4 6h16M4 12h16M4 18h16",
  accounts: "M3 9h18v11H3zM3 9V6l14-3v6m4 4h-5v3h5",
  shopping: "M4 8h16l1 13H3zM9 11V6a3 3 0 0 1 6 0v5",
  business: "M3 7h18v13H3zM9 7V4h6v3M3 12l9 2 9-2M12 12v4",
  plan: "M3 18l6-6 4 4 8-10m-6 0h6v6",
  docs: "M5 3h9l5 5v13H5zM14 3v5h5m-10 5h6m-6 4h4",
  review: "M4 10a8 8 0 1 1 1 7M4 5v5h5m2-1 5 3-5 3z",
  profile: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0",
  return: "M20 12H4m7-7-7 7 7 7",
  forward: "M4 12h16m-7-7 7 7-7 7",
  send: "M12 20V4m-7 7 7-7 7 7",
  compose:
    "M13 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M17 4l3 3m-11 8 1-4L19 2l3 3-9 9z",
});
function searchLauncher() {
  return `<button type="button" class="search-launcher" data-search-open aria-label="Suche öffnen" aria-keyshortcuts="Meta+K Control+K" title="Suche öffnen">${icon("search")}</button>`;
}

function navButton([key, name], current, iconName = key) {
  const active = current === key ? ' aria-current="page" class="active"' : "";
  return `<button type="button" data-go="${key}"${active}>${iconName ? icon(iconName) : ""}<span>${name}</span></button>`;
}

function navigation() {
  const location = navLocation(page === "filter" ? previous : page);
  const area = navArea(location);
  const primary = navAreas
    .filter(({ key }) => !["home", "plan"].includes(key))
    .map(({ key, name }) => navButton([key, name], area?.key));
  const moreActive = area?.key === "plan" || ["profile", "push", "shortcuts"].includes(location);
  return `<header class="app-header"><div class="header-inner">
  <a class="skip" href="#page-title">Zum Inhalt</a>
  <button type="button" class="brand" data-go="home" aria-label="Cashloop – Überblick" title="Überblick"${location === "home" ? ' aria-current="page"' : ""}>${logo}</button>
  <nav class="main-nav" aria-label="Hauptnavigation">${primary.join("")}</nav>
  <div class="header-utilities">
    ${searchLauncher()}
    ${navButton(["chat", "Chat"], location)}
    <details class="header-menu">
      <summary aria-label="Weitere Bereiche"${moreActive ? ' class="active"' : ""}>${icon("menu")}</summary>
      <nav aria-label="Weitere Bereiche">
        ${navButton(["shortcuts", "Schnellzugriff"], location)}
        ${navButton(["plan", "Planung"], area?.key)}
        ${navButton(["profile", "Einstellungen"], location)}
      </nav>
    </details>
  </div>
 </div></header>`;
}

document.addEventListener("click", (event) => {
  const menu = app.querySelector(".header-menu[open]");
  if (menu && !menu.contains(event.target)) menu.open = false;
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  const menu = app.querySelector(".header-menu[open]");
  if (!menu || !menu.contains(document.activeElement)) return;
  menu.open = false;
  menu.querySelector("summary").focus();
});

function areaNavigation() {
  if (["filter", "booking", "receipt", "wish", "phone", "mail"].includes(page)) return "";
  const current = navLocation(page);
  const area = navArea(current);
  if (!area?.links) return "";
  const activeExtra = area.more?.find(([key]) => key === current);
  const more = area.more?.filter(([key]) => key !== current);
  return `<nav class="area-nav" aria-label="${area.name}">
    ${area.links.map((item) => navButton(item, current, "")).join("")}
    ${activeExtra ? navButton(activeExtra, current, "") : ""}
    ${more?.length ? `<details class="area-more"><summary>${
      { accounts: "Kontowerkzeuge", spending: "Analysen", inbox: "Importoptionen" }[area.key]
    }</summary><div>${more.map((item) => navButton(item, current, "")).join("")}</div></details>` : ""}
  </nav>`;
}

// Only the view path is public. Filters, IDs and questions stay in this tab.
history.scrollRestoration = "manual";
const visits = [];
function rememberPosition() {
  const current = visits[cursor];
  if (!current) return;
  current.y = scrollY;
  if (current.page === "leisure" && document.getElementById("lp")) {
    current.simulation = {
      acct: document.getElementById("lp").dataset.account,
      opening: document.getElementById("lp-start").value,
      keep: [...document.querySelectorAll("#lp input:checked")].map(
        (x) => x.value,
      ),
      day: document.getElementById("lp-day")?.value,
    };
  }
  if (current.page === "network" && current.networkView) {
    current.networkView.search =
      document.getElementById("net-find")?.value || "";
  }
  if (current.page === "accounts") {
    current.accountSearch = document.getElementById("accountSearch")?.value;
    current.accountRecent = document.getElementById("accountRecent")?.checked;
    current.accountFavorites =
      document.getElementById("accountFavorites")?.checked;
  }
  if (current.page === "filter") {
    current.formY = app.querySelector(".query-form")?.scrollTop;
    current.draft = { ...draft };
  }
  current.open = [...app.querySelectorAll("details")].map(
    (d) => d.id !== "net-lookup" && d.open,
  );
  current.focus = document.activeElement?.dataset.go;
}
function restorePosition(view) {
  const saved = view.simulation;
  if (saved && document.getElementById("lp")?.dataset.account === saved.acct) {
    document
      .querySelectorAll('#lp input[type="checkbox"]')
      .forEach((x) => (x.checked = saved.keep.includes(x.value)));
    const input = document.getElementById("lp-start");
    input.value = saved.opening;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const day = document.getElementById("lp-day");
    if (day && saved.day != null) {
      day.value = saved.day;
      day.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
  const search = document.getElementById("accountSearch");
  if (search && view.accountSearch !== undefined) {
    search.value = view.accountSearch || "";
    document.getElementById("accountRecent").checked = !!view.accountRecent;
    const favorites = document.getElementById("accountFavorites");
    if (favorites) favorites.checked = !!view.accountFavorites;
    search.dispatchEvent(new Event("input", { bubbles: true }));
  }
  app.querySelectorAll("details").forEach((el, i) => {
    if (view.open?.[i] !== undefined) el.open = view.open[i];
  });
  const form = app.querySelector(".query-form");
  if (form && view.formY) form.scrollTop = view.formY;
  window.scrollTo(0, view.y || 0);
  if (view.focus)
    app
      .querySelector(`[data-go="${CSS.escape(view.focus)}"]`)
      ?.focus({ preventScroll: true });
}
let cursor = -1;
const sessionMarker = performance.timeOrigin;
function recordView() {
  if (page === "login") return;
  const view = {
    page,
    networkView: page === "network" ? { ...net } : null,
    calendarView: page === "calendar" ? { ...calendarState } : null,
    query: { ...query },
    mode,
    selected,
    draft: { ...draft },
    previous,
    edit,
    wish,
    slide,
    annual,
    limit,
    advanced,
    editedItem:
      page === "wish"
        ? u.wishes[wish]
        : page === "filter"
          ? u.widgets[edit]
          : undefined,
  };
  const last = visits[cursor];
  if (
    (page === "network" &&
      last?.networkView &&
      (last.networkView.bank !== net.bank ||
        last.networkView.tag !== net.tag ||
        last.networkView.focus !== net.focus ||
        last.networkView.route !== net.route)) ||
    (page === "leisure" &&
      last?.page === page &&
      last.query.time !== query.time) ||
    last?.page !== page ||
    (page === "booking" && last.selected !== selected) ||
    (page === "analysis" && last.mode !== mode)
  ) {
    rememberPosition();
    const initial = cursor < 0;
    cursor++;
    visits.length = cursor;
    history[initial ? "replaceState" : "pushState"](
      { sessionMarker, cursor },
      "",
      viewPath(page),
    );
    window.scrollTo(0, 0);
  }
  visits[cursor] = view;
}
let returnMessage = "";
function returnToParent(message = "") {
  returnMessage = message;
  if (cursor > 0) history.back();
  else {
    toast = message;
    returnMessage = "";
    page = "home";
    render();
  }
}
window.addEventListener("popstate", ({ state: entry }) => {
  if (!state || page === "login") return;
  if (entry?.sessionMarker !== sessionMarker || !visits[entry.cursor]) {
    location.replace(location.pathname);
    return;
  }
  rememberPosition();
  cursor = entry.cursor;
  const destination = visits[cursor];
  ({
    page,
    query,
    mode,
    selected,
    draft,
    previous,
    edit,
    wish,
    slide,
    annual,
    limit,
    advanced,
  } = visits[cursor]);
  if (destination.networkView) net = { ...destination.networkView };
  if (destination.calendarView) calendarState = { ...destination.calendarView };
  query = { ...query };
  draft = { ...draft };
  // Never let an old editor overwrite a different item after removal or reordering.
  const item = visits[cursor].editedItem;
  if (page === "wish" && wish >= 0 && u.wishes[wish] !== item) page = "wishes";
  if (page === "filter" && edit >= 0 && u.widgets[edit] !== item) page = "home";
  visits[cursor].page = page;
  profileKey = "";
  toast = returnMessage;
  returnMessage = "";
  render();
  restorePosition(destination);
});
