// Only fixed view names belong in URLs. Filters, accounts and booking IDs stay in memory.
const quickRoutes = [
  ["shortcuts", "/schnellzugriff", "Schnellzugriff", ""],
  ["health", "/finanzcheck", "Finanzcheck", "Financial Health, Warnungen und Datenqualität"],
  ["salary", "/gehalt", "Gehalt & Privatentnahme", "Gehaltsentwicklung und monatliche Entnahme aus dem Nebengewerbe"],
  ["wealth", "/vermoegen", "Vermögen", "Eigenanteil und Entwicklung über die Zeit"],
  ["leisure", "/freizeitkonto", "Freizeitkonto", "Einzahlungen, Ausgaben und Simulation"],
  ["calendar", "/kalender", "Zahlungskalender", "Zahlungen, Buchungstage und Liquidität"],
  ["network", "/kontenfluesse", "Kontenflüsse", "Umbuchungen zwischen deinen Konten"],
  ["spending", "/ausgaben", "Ausgaben", "Kategorien und Monatsvergleich"],
  ["inbox", "/eingang", "Eingang", "Dateien importieren und Belege prüfen"],
  ["invoices", "/rechnungen", "Rechnungen", "Lexware Office und Zahlungseingänge abgleichen"],
  ["taxes", "/steuern", "Steuern", "Fristen, Quartalscheck und Kanzlei"],
  ["articles", "/artikel", "Artikelabrechnung", "Veröffentlichungen und Rechnungen"],
  ["policies", "/vorsorge", "Vorsorge", "Versicherungen, BU und Sparfonds"],
  ["wishes", "/wuensche", "Wunschliste", "Kaufideen und Finanzierung"],
  ["push", "/benachrichtigungen", "Benachrichtigungen", "Push auf diesem Gerät einrichten"],
];

const viewPath = (screen) => quickRoutes.find(([key]) => key === screen)?.[1] || "/";
const pathView = () => quickRoutes.find(([, path]) => path === location.pathname)?.[0] || "home";

function quickLink(view, label, cls = "") {
  const action = view === "leisure-sim" ? "leisure" : view;
  const fragment = view === "leisure-sim" ? "#simulation" : "";
  return `<a href="${viewPath(action) + fragment}" data-route="${view}" class="${cls}">${label}</a>`;
}

function shortcuts() {
  return head("Schnellzugriff") + block(
    '<ul class="shortcut-list">' + quickRoutes.slice(1).map(([key, , name, description]) =>
      `<li>${quickLink(key, `${icon(key)}<span><b>${name}</b><small>${description}</small></span>${icon("forward")}`)}</li>`,
    ).join("") + "</ul>",
  );
}

function focusLeisureSimulation() {
  requestAnimationFrame(() => {
    const heading = document.querySelector("#lp h2");
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: "start" });
  });
}
