let wealthRange = 12;
function wealthSeries(end, scope, count) {
  const start = shift(end, 1 - count);
  const points = new Map(),
    assets = new Map();
  const add = (rows) => {
    for (const x of rows) {
      const m = month(x.day);
      if (
        m > end ||
        x.day > state.today ||
        x.parent ||
        !accountMatches(scope, x)
      )
        continue;
      const bucket = m < start ? start : m;
      if (!points.has(bucket)) points.set(bucket, []);
      points.get(bucket).push(x);
    }
  };
  add(state.bookings);
  add(state.snapshots || []);
  const observed = new Map(),
    result = [];
  for (let i = 0; i < count; i++) {
    const period = shift(start, i);
    for (const x of points.get(period) || []) observeBalance(observed, x);
    collectAssets(period, scope, assets);
    const value = balanceSummary(observed, assets);
    if (value.value != null)
      result.push({
        period,
        own: value.value,
        gross: value.gross,
        foreign: value.foreign,
        older: value.list.filter(
          (x) => x.balance != null && month(x.day) < period,
        ).length,
        missing: value.list.filter((x) => x.balance == null).length,
      });
  }
  return result;
}
function wealth() {
  const end = month(state.today);
  const history = wealthSeries(end, empty, wealthRange),
    latest = history.at(-1),
    first = history[0];
  const buttons = [12, 36, 60, 120].map((n) =>
    B(
      "wealth-range:" + n,
      n === 12 ? "1 Jahr" : n / 12 + " Jahre",
      n === wealthRange ? "primary" : "",
    ),
  );
  const top = head(
    "Vermögensverlauf",
    B("accounts", "Konten bearbeiten", "link"),
  );
  if (!latest)
    return (
      top +
      block(
        "<h2>Es fehlen noch Wertstände</h2>" +
          noted(
            "Importiere Kontosalden oder ergänze unter Konten manuelle Werte und Schulden.",
          ),
      )
    );
  const growth = money(latest.own - first.own);
  const bal = balances(end);
  const foreign = bal.list.filter((x) => ownership(x.acct).bps < 10000);
  return (
    top +
    block(
      `<div class="spread wrap">${kpi("Eigenes Vermögen", eur(latest.own), contactDay(state.today))}${actions(...buttons)}</div>
 ${
   history.length > 1
     ? `<p><b>${growth > 0 ? "+" : ""}${eur(growth)}</b> seit ${label(first.period)}</p>` +
       trend(
         history.map((v) => v.own),
         history.map((v, i) =>
           history.length > 12 && i !== 0 && i !== history.length - 1
             ? ""
             : label(v.period),
         ),
         "Eigenes Vermögen und Gesamtwert",
         history.some((v) => v.foreign) ? history.map((v) => v.gross) : null,
       )
     : noted("Bisher ein Monat mit Wertständen.")
 }
 ${noted("Durchgezogen · eigenes Vermögen. Bei Fremdanteilen zeigt die gestrichelte Linie den Gesamtwert einschließlich manueller Werte und Schulden.")}
 ${pair("Gesamtwert", eur(latest.gross))}${pair("Davon Fremdanteile", eur(latest.foreign))}
 ${latest.older || latest.missing ? noted(latest.older + " ältere Stände · " + latest.missing + " Konten ohne bekannten Saldo") : ""}`,
      "wealth-detail",
    ) +
    grid(
      block(
        "<h2>Fremdanteile</h2>" +
          (foreign
            .map((x) => {
              const rule = ownership(x.acct);
              return pair(
                esc(accountLabel(x)) +
                  "<small>" +
                  esc(rule.purpose || "Fremdanteil") +
                  " · " +
                  pct((10000 - rule.bps) / 100) +
                  "</small>",
                x.balance == null
                  ? "offen"
                  : flowMoney(x.balance - ownBalance(x)),
              );
            })
            .join("") ||
            noted(
              "Aktuell zählen alle Konten vollständig zu deinem Vermögen.",
            )) +
          noted(
            "Unter Konten → Bearbeiten legst du deinen Anteil für den gesamten Verlauf fest. Einnahmen und Ausgaben bleiben vollständig erhalten.",
          ) +
          B("accounts", "Anteile festlegen", "link"),
      ),
      block(
        "<h2>Monatsstände</h2>" +
          noted(
            "Jeweils letzter bekannter Stand. Ältere Salden werden übernommen, unbekannte Salden nicht addiert. Änderungen können auch durch neu erfasste Konten entstehen.",
          ) +
          history
            .slice()
            .reverse()
            .map(
              (v) =>
                `<details><summary>${label(v.period)} · <b>${eur(v.own)}</b></summary>${pair("Gesamt", eur(v.gross))}${pair("Fremdanteile", eur(v.foreign))}${noted(v.older + " ältere Stände · " + v.missing + " ohne Saldo")}</details>`,
            )
            .join(""),
      ),
    )
  );
}
