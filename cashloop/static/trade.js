// Only keep fields needed for holdings and cash movements. Do not retain
// account numbers, counterparties, payment references or free-text notes.
let tradeDraft = null;
const tradeKinds = {
  BUY: "Kauf",
  SELL: "Verkauf",
  FREE_RECEIPT: "Depoteingang",
  MERGER: "Fusion",
  SPLIT: "Split",
  REVERSE_SPLIT: "Zusammenlegung",
  IPO_SUBSCRIPTION: "IPO-Verrechnung",
  DIVIDEND: "Ausschüttung",
  EARNINGS: "Fondsertrag / Vorabpauschale",
  INTEREST_PAYMENT: "Zinsen",
  CUSTOMER_INBOUND: "Einzahlung",
  CUSTOMER_INPAYMENT: "Einzahlung",
  CUSTOMER_INPAYMENT_REVERSAL: "Rückbuchung",
  TRANSFER_INSTANT_INBOUND: "Eingang",
  TRANSFER_INSTANT_OUTBOUND: "Ausgang",
  CARD_ORDERING_FEE: "Kartengebühr",
  GIFT: "Geschenk",
};
const tradeChanges = [
  "BUY",
  "SELL",
  "FREE_RECEIPT",
  "MERGER",
  "SPLIT",
  "REVERSE_SPLIT",
];
function tradeParse(text, previous = []) {
  const [header, ...lines] = billCSV(text);
  const columns = [
    "transaction_id",
    "date",
    "type",
    "symbol",
    "name",
    "asset_class",
    "shares",
    "amount",
    "tax",
    "fee",
    "currency",
    "price",
  ];
  if (
    columns.some((k) => !header.includes(k)) ||
    new Set(header).size !== header.length
  )
    throw Error(
      "Bitte den Trade-Republic-Transaktionsexport mit englischer Kopfzeile wählen.",
    );
  const journal = new Map(previous.map((x) => [x.id, x]));
  let duplicates = 0;
  for (const [i, row] of lines.entries()) {
    const get = (k) => row[header.indexOf(k)] || "";
    const fail = (msg) => {
      throw Error("Zeile " + (i + 2) + " · " + msg);
    };
    const number = (k) => {
      const raw = get(k);
      if (!raw) return 0;
      if (!/^[+-]?\d+([.,]\d{1,12})?$/.test(raw))
        fail("Ungültige Zahl in " + k);
      const n = Number(raw.replace(",", "."));
      if (Math.abs(n) > 1e10) fail("Wert zu groß.");
      return n;
    };
    const id = get("transaction_id"),
      kind = get("type"),
      symbol = get("symbol"),
      asset = get("asset_class"),
      name = symbol ? get("name") : "";
    if (!id || id.length > 120 || !Object.hasOwn(tradeKinds, kind))
      fail("Unbekannter Vorgang oder fehlende Transaktions-ID.");
    if (
      get("currency") !== "EUR" &&
      (get("currency") ||
        ["amount", "fee", "tax", "price"].some((k) => number(k) !== 0))
    )
      fail("Nur EUR-Buchungen werden unterstützt.");
    const units = number("shares"),
      price = number("price");
    if (
      symbol.length > 40 ||
      name.length > 200 ||
      asset.length > 40 ||
      price < 0
    )
      fail("Wertpapierdaten prüfen.");
    if (
      tradeChanges.includes(kind) &&
      (!symbol || !name || (kind !== "MERGER" && !units))
    )
      fail("Wertpapier oder Stückzahl fehlt.");
    if (
      (kind === "SELL" && units >= 0) ||
      (["BUY", "FREE_RECEIPT"].includes(kind) && units <= 0)
    )
      fail("Vorzeichen der Stückzahl prüfen.");
    const entry = {
      id,
      date: billDate(get("date")),
      kind,
      symbol,
      name,
      asset,
      units,
      price,
      amount: number("amount"),
      fee: number("fee"),
      tax: number("tax"),
    };
    if (journal.has(id)) {
      if (Object.keys(entry).some((k) => entry[k] !== journal.get(id)[k]))
        fail(
          "Abweichende Daten zur selben Transaktions-ID. Der bisherige Import bleibt erhalten.",
        );
      duplicates++;
    } else journal.set(id, entry);
  }
  return {
    rows: [...journal.values()].sort((a, b) => a.date.localeCompare(b.date)),
    duplicates,
    added: journal.size - previous.length,
  };
}
function tradeSummary(rows, quotes = []) {
  const holdings = new Map();
  for (const x of rows) {
    if (!tradeChanges.includes(x.kind) || !x.units) continue;
    const h = holdings.get(x.symbol) || {
      symbol: x.symbol,
      name: x.name,
      asset: x.asset,
      units: 0,
      basis: 0,
    };
    h.units = Number((h.units + x.units).toFixed(10));
    if (x.kind === "BUY" && x.amount < 0 && h.basis !== null)
      h.basis -= x.amount + x.fee;
    else if (x.kind !== "SPLIT" || x.units < 0) h.basis = null;
    if (!h.units) h.basis = 0;
    holdings.set(x.symbol, h);
  }
  const positions = [...holdings.values()]
    .filter((h) => h.units !== 0)
    .map((h) => {
      const quote = quotes.find((q) => q.symbol === h.symbol);
      return {
        ...h,
        price: quote?.price,
        asOf: quote?.date,
        cost: quote?.units === h.units ? (quote.cost ?? h.basis) : h.basis,
      };
    });
  const valued = positions.filter((h) => h.units > 0 && h.price != null);
  return {
    positions,
    valued,
    value: sum(valued.map((h) => h.price * h.units)),
    missing: positions.length - valued.length,
  };
}
const tradeQty = (n) =>
  n.toLocaleString("de-DE", { maximumFractionDigits: 10 });
function tradeCash(rows) {
  const net = (kind) =>
    sum(
      rows
        .filter((x) => kind.includes(x.kind))
        .map((x) => x.amount + x.tax + x.fee),
    );
  return (
    pair(
      "Käufe inkl. IPO-Verrechnung",
      eur(-net(["BUY", "IPO_SUBSCRIPTION"])),
    ) +
    pair("Verkäufe nach Abzügen", eur(net(["SELL"]))) +
    pair("Ausschüttungen netto", eur(net(["DIVIDEND"]))) +
    pair("Zinsen netto", eur(net(["INTEREST_PAYMENT"]))) +
    pair(
      "Ein- und Auszahlungen netto",
      eur(
        net([
          "CUSTOMER_INBOUND",
          "CUSTOMER_INPAYMENT",
          "CUSTOMER_INPAYMENT_REVERSAL",
          "TRANSFER_INSTANT_INBOUND",
          "TRANSFER_INSTANT_OUTBOUND",
        ]),
      ),
    ) +
    pair("Gebühren gesamt", eur(-sum(rows.map((x) => x.fee)))) +
    pair("Steuern gesamt", eur(-sum(rows.map((x) => x.tax))))
  );
}
function tradePanel(p) {
  const rows = p.trades || [],
    s = tradeSummary(rows, p.quotes);
  const draft = tradeDraft?.uid === state.uid ? tradeDraft : null;
  const form = draft
    ? `<form data-invest-form="tradeConfirm">${noted(draft.added + " neu · " + draft.duplicates + " bereits enthalten · " + draft.rows.length + " insgesamt")}${pair("Bestände nach Import", tradeSummary(draft.rows).positions.length)}${tradeCash(draft.rows)}${actions(draft.added ? save("Import bestätigen") : "", B("trade-cancel", "Abbrechen", "link"))}</form>`
    : `<details><summary>Transaktionen importieren</summary>${noted("CSV oder TXT mit transaction_id. Nach Bestätigung ruft Cashloop öffentliche Kurse über die Wertpapierkennungen ab. Gleiche IDs werden nur einmal gezählt. Der Import ergänzt das Depot und erzeugt keine Bankbuchungen. Bereits manuell erfasste Positionen und Ausschüttungen bitte auf Überschneidungen prüfen.")}<form data-invest-form="tradeFile">${field("Trade Republic · EUR", '<input required type="file" name="file" accept=".csv,.txt,text/csv,text/plain">')}${save("Vorschau")}</form></details>`;
  const title = "<h2>Trade Republic</h2>";
  if (!rows.length || draft) return block(title + form, "gap");
  const years = [...new Set(rows.map((x) => x.date.slice(0, 4)))]
    .sort()
    .reverse();
  const assets = s.positions
    .map((h) => {
      const value = h.price == null || h.units < 0 ? null : h.units * h.price;
      return `<details><summary>${pair(esc(h.name) + "<small>" + tradeQty(h.units) + " Stück</small>", value == null ? "–" : eur(value))}</summary>${noted(esc(h.symbol + " · " + h.asset) + (h.asOf ? " · Kurs vom " + contactDay(h.asOf) : ""))}${h.units < 0 ? noted("Bestand negativ. Bitte ältere Transaktionen ergänzen.") : pair("Einstand gesamt", h.cost == null ? "Unbekannt" : eur(h.cost)) + (value != null && h.cost != null ? pair("Wertänderung", eur(value - h.cost)) : "") + `<form data-invest-form="tradeQuote"><input type="hidden" name="symbol" value="${esc(h.symbol)}"><div class="form">${investNum("price", "Kurs je Stück (€)", h.price ?? "")}${field("Einstand gesamt (€) · optional", `<input type="number" step="any" min="0" max="10000000000" inputmode="decimal" name="cost" value="${h.cost == null ? "" : money(h.cost)}">`)}</div>${save("Bewertung speichern")}</form>`}</details>`;
    })
    .join("");
  return grid(
    block(
      title +
        noted(
          rows.length +
            " Vorgänge · " +
            contactDay(rows[0].date) +
            " – " +
            contactDay(rows.at(-1).date),
        ) +
        form +
        tradeCash(rows) +
        noted(
          "Gebühren und Steuern sind in den Nettowerten bereits berücksichtigt. Alle Vorgänge einschließlich Korrekturen.",
        ) +
        years
          .map((y) => {
            const subset = rows.filter((x) => x.date.startsWith(y));
            return `<details><summary>${y} · ${subset.length} Vorgänge</summary>${tradeCash(subset)}${subset
              .reverse()
              .map((x) =>
                pair(
                  esc(tradeKinds[x.kind] + (x.name ? " · " + x.name : "")) +
                    "<small>" +
                    contactDay(x.date) +
                    (x.units && tradeChanges.includes(x.kind)
                      ? " · " + tradeQty(x.units) + " Stück"
                      : "") +
                    (x.price ? " · " + eur(x.price) + " je Stück" : "") +
                    "</small>",
                  eur(x.amount + x.fee + x.tax),
                ),
              )
              .join("")}</details>`;
          })
          .join("") +
        actions(B("trade-clear", "Trade-Republic-Daten entfernen", "link")),
    ),
    block(
      kpi(
        "Trade Republic · bewertete Positionen",
        s.valued.length ? eur(s.value) : "–",
        s.valued.length + " von " + s.positions.length + " mit manuellem Kurs",
      ) +
        noted(
          "Bestand aus Stückbewegungen. Überträge, Verkäufe und ungeklärte Kapitalmaßnahmen können offene Einstandswerte hinterlassen. Nur bewertete Positionen fließen zusätzlich ins Startkapital ein. Laufende Produktkosten fehlen im Export. Bitte die Kostenannahme im Rechner prüfen.",
        ) +
        assets,
    ),
  );
}
async function tradeSubmit(kind, raw, p) {
  if (kind === "tradeFile") {
    if (raw.file.size > 5e6) throw Error("Maximal 5 MB.");
    tradeDraft = {
      uid: state.uid,
      ...tradeParse(await raw.file.text(), p.trades),
    };
  } else if (kind === "tradeConfirm") {
    if (!tradeDraft || tradeDraft.uid !== state.uid)
      throw Error("Bitte Datei erneut öffnen.");
    if (
      new Blob([
        JSON.stringify({ ...u, portfolio: { ...p, trades: tradeDraft.rows } }),
      ]).size > 480000
    )
      throw Error("Zu viele Daten für dieses Profil.");
    p.trades = tradeDraft.rows;
    marketState = null;
    marketTab = "entries";
    toast = tradeDraft.added + " Transaktionen importiert.";
    tradeDraft = null;
  } else if (kind === "tradeQuote") {
    const h = tradeSummary(p.trades).positions.find(
      (x) => x.symbol === raw.symbol,
    );
    p.quotes = (p.quotes || []).filter((q) => q.symbol !== h.symbol);
    p.quotes.push({
      symbol: h.symbol,
      units: h.units,
      date: state.today,
      price: Number(raw.price),
      cost: raw.cost === "" ? null : Number(raw.cost),
    });
    toast = "Bewertung gespeichert.";
  }
}
