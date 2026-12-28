const foodCategories = ["Lieferservice", "Restaurants", "Lebensmittel"];
function foodSummary(rows, period) {
  return foodCategories.map((name) => {
    const matches = rows.filter(
      (x) => x.day.startsWith(period) && x.category === name && x.amount < 0,
    );
    return {
      name,
      count: matches.length,
      days: new Set(matches.map((x) => x.day)).size,
      total: -sum(matches.map((x) => x.amount)),
    };
  });
}
const dayMs = 86400000;
function weeklyFood(rows, through) {
  const last = new Date(through);
  const end = Date.parse(through) - (last.getUTCDay() % 7) * dayMs;
  const weeks = Array.from({ length: 12 }, () => ({
    days: new Set(),

    total: 0,
  }));
  for (const x of rows) {
    const i = Math.floor((end - Date.parse(x.day)) / (7 * dayMs));
    if (!weeks[i] || x.amount >= 0 || !foodCategories.includes(x.category))
      continue;
    const w = weeks[i];
    w.total -= x.amount;
    if (x.category === "Lebensmittel") {
      w.days.add(x.day);
    }
  }
  const observed = weeks.filter((w) => w.days.size);
  const group = (items) => ({
    n: items.length,
    days: [...new Set(items.map((w) => w.days.size))].sort().join(" / "),
    avg: items.length
      ? Math.round(sum(items.map((w) => w.total)) / items.length)
      : 0,
  });
  // Prefer one or two shopping days. If those are rare, split by observed
  // frequency only, never by the result of the cost comparison.
  const split =
    [2, 1, 3, 4, 5, 6].find(
      (n) =>
        observed.filter((w) => w.days.size <= n).length >= 3 &&
        observed.filter((w) => w.days.size > n).length >= 3,
    ) ?? 2;
  return {
    split,
    end: new Date(end).toISOString().slice(0, 10),
    few: group(observed.filter((w) => w.days.size <= split)),
    many: group(observed.filter((w) => w.days.size > split)),
    visits: sum(observed.map((w) => w.days.size - 1)),
    n: observed.length,
  };
}
function reorderIdeas(receipts, codes, through) {
  const groups = new Map();
  for (const r of receipts) {
    if (
      !r.reviewed ||
      !r.day ||
      r.day > through ||
      Date.parse(through) - Date.parse(r.day) > 365 * dayMs
    )
      continue;
    for (const i of r.items) {
      if (!(i.quantity > 0 && i.price > 0)) continue;
      const name = (Object.hasOwn(codes, i.name) && codes[i.name]) || i.name;
      const key = JSON.stringify([name, i.unit.trim().toLowerCase()]);
      if (!groups.has(key))
        groups.set(key, { name, unit: i.unit, dates: new Map() });
      const g = groups.get(key);
      g.dates.set(r.day, (g.dates.get(r.day) || 0) + i.quantity);
    }
  }
  const out = [];
  for (const g of groups.values()) {
    const days = [...g.dates.keys()].sort().slice(-7);
    if (days.length < 4) continue;
    const gaps = days
      .slice(1)
      .map((d, i) => (Date.parse(d) - Date.parse(days[i])) / dayMs)
      .sort((a, b) => a - b);
    const gap = gaps[Math.floor(gaps.length / 2)];
    if (gap < 3 || gaps.some((n) => Math.abs(n - gap) > Math.max(1, gap * 0.3)))
      continue;
    const last = days.at(-1);
    if (Date.parse(through) - Date.parse(last) > gap * 2 * dayMs) continue;
    const qty = days.map((d) => g.dates.get(d));
    if (Math.max(...qty) > 1.5 * Math.min(...qty)) continue;
    out.push({
      ...g,
      count: days.length,
      gap,
      qty: money(sum(qty) / qty.length),
      next: new Date(Date.parse(last) + gap * dayMs).toISOString().slice(0, 10),
    });
  }
  return out.sort((a, b) => a.next.localeCompare(b.next));
}
function foodView() {
  const period = query.time;
  const stats = foodSummary(data, period);
  const through = data.at(-1)?.day || state.today;
  const cutoff =
    period.length === 7
      ? new Date(Date.parse(shift(period, 1) + "-01") - dayMs)
          .toISOString()
          .slice(0, 10)
      : period + "-12-31";
  const w = weeklyFood(data, cutoff < through ? cutoff : through);
  const ideas = reorderIdeas(
    state.receipts,
    u.codes,
    cutoff < state.today ? cutoff : state.today,
  );
  const meals = stats.slice(0, 2).filter((s) => s.count);
  const comparison = w.few.n >= 3 && w.many.n >= 3;
  return (
    block(
      "<h2>Essen und Einkaufen</h2>" +
        B("experiments", "Experiment anlegen", "link") +
        noted(
          "Private und geschäftliche Ausgaben nach Buchungskategorie. Zahlungen sind keine eindeutigen Besuche. Bargeld und falsch zugeordnete Umsätze können das Bild verändern.",
        ) +
        stats
          .map((s, i) =>
            pair(
              (s.count ? B("food:" + i, s.name, "link") : s.name) +
                `<br><small>${s.count} Zahlungen an ${s.days} Tagen</small>`,
              flowMoney(s.total) +
                (s.count
                  ? `<br><small>Ø ${flowMoney(Math.round(s.total / s.count))}</small>`
                  : ""),
            ),
          )
          .join("") +
        (meals.length
          ? `<details class="period-review"><summary>Was spart eine selbst gekochte Mahlzeit?</summary><div id="food-plan" class="form">${field("Ersetzen", '<select id="meal-kind">' + meals.map((s) => `<option data-total="${s.total}" data-count="${s.count}">${s.name}</option>`).join("") + "</select>")}${numeric("meal-count", "Zahlungen ersetzen", 1, 10000, 1, 1)}${numeric("meal-price", "Zutaten je Ersatzmahlzeit (€)", 5, 10000, 0.01)}</div><p class="hint" id="meal-result" aria-live="polite">${mealResult(meals[0].total, meals[0].count, 1, 5)}</p>${noted("5 € sind eine Beispielannahme. Passe die Kosten für alle mitessenden Personen an.")}</details>`
          : ""),
      "gap",
    ) +
    grid(
      block(
        "<h3>Lohnt sich ein Wocheneinkauf?</h3>" +
          noted(
            "12 abgeschlossene Wochen bis " +
              contactDay(w.end) +
              " · alle drei Kategorien zusammen. Nur Wochen mit Lebensmitteleinkauf.",
          ) +
          [w.few, w.many]
            .map((g, i) =>
              pair(
                (g.n
                  ? g.days + " Einkaufstage"
                  : i
                    ? "Ab 3 Einkaufstagen"
                    : "1–2 Einkaufstage") +
                  " · " +
                  g.n +
                  " Wochen",
                g.n ? flowMoney(g.avg) + " / Woche" : "–",
              ),
            )
            .join("") +
          noted(
            comparison
              ? (w.split > 2
                  ? "Für einen Wocheneinkauf fehlt der direkte Vergleich. "
                  : "") +
                  (w.few.avg < w.many.avg
                    ? "In Wochen mit weniger Einkaufstagen lagen deine Ausgaben im Schnitt " +
                      flowMoney(w.many.avg - w.few.avg) +
                      " niedriger."
                    : "Wochen mit weniger Einkaufstagen waren im Schnitt nicht günstiger.") +
                  " Das zeigt einen Zusammenhang. Vorratskäufe, Gäste und Reisen können ihn erklären."
              : "Für den Vergleich braucht es mindestens drei Wochen je Gruppe.",
          ) +
          (w.n
            ? noted(
                "Bei einem einzigen Einkaufstag je Woche wären rechnerisch " +
                  w.visits +
                  " Einkaufstage in " +
                  w.n +
                  " Wochen entfallen. Bei angenommenen 15 Minuten je zusätzlichem Tag entspricht das " +
                  (w.visits / 4).toLocaleString("de-DE") +
                  " Stunden.",
              )
            : ""),
      ),
      block(
        "<h3>Regelmäßig nachkaufen</h3>" +
          noted(
            "Mindestens vier geprüfte Kauftage im letzten Jahr bis zum gewählten Zeitraum, mit ähnlicher Menge und stabilen Abständen.",
          ) +
          (ideas.length
            ? ideas
                .map((i) =>
                  pair(
                    esc(i.name) +
                      " · " +
                      i.count +
                      " Käufe<br><small>Ø " +
                      i.qty.toLocaleString("de-DE") +
                      " " +
                      esc(i.unit) +
                      "</small>",
                    "Alle " +
                      i.gap +
                      " Tage<br><small>Prüfen ab " +
                      contactDay(i.next) +
                      "</small>",
                  ),
                )
                .join("") +
              noted(
                "Prüfe Vorrat, Versandkosten und Stückpreis vor einer automatischen Bestellung.",
              )
            : noted(
                "Noch kein stabiles Muster. Prüfe weitere Bons im Eingang.",
              )),
      ),
    )
  );
}
function mealResult(total, count, n, price) {
  if (
    !Number.isInteger(n) ||
    n < 1 ||
    n > count ||
    !Number.isFinite(price) ||
    price < 0 ||
    price > 10000
  )
    return "Wähle 1 bis " + count + " Zahlungen und gültige Zutatenkosten.";
  const delta = Math.round((total * n) / count) - n * Math.round(price * 100);
  return (
    flowMoney(Math.abs(delta)) +
    (delta < 0 ? " Mehrkosten" : " mögliche Ersparnis") +
    " im gewählten Zeitraum bei durchschnittlichem Zahlungsbetrag."
  );
}
app.addEventListener("input", (e) => {
  if (!e.target.closest("#food-plan")) return;
  const { total, count } =
    document.getElementById("meal-kind").selectedOptions[0].dataset;
  document.getElementById("meal-result").textContent = mealResult(
    +total,
    +count,
    document.getElementById("meal-count").valueAsNumber,
    document.getElementById("meal-price").valueAsNumber,
  );
});
