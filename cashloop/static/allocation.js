// Plan amounts are integer cents. Internal transfers only appear in the account check.
const allocationBuckets = [
  "Fixkosten",
  "Lebensmittel",
  "Freizeit",
  "Mobilität",
  "Urlaub",
  "Rücklagen",
  "Investments",
  "Übriges",
];
function allocationBucket(x) {
  const patterns = [
    /miete|wohn|strom|heiz|versicher|telefon|internet|abonnement|kreditrate/i,
    /lebensmittel|supermarkt|drogerie/i,
    /freizeit|restaurant|lieferdienst|ausgehen|gastronomie|unterhaltung|sport/i,
    /mobilität|auto|kraftstoff|tanken|verkehr|bahn/i,
    /urlaub|reise|flug|hotel/i,
    /rücklag|sparen|tagesgeld/i,
    /invest|wertpapier|aktien|etf|depot/i,
  ];
  const index = patterns.findIndex((p) => p.test(x.category));
  return allocationBuckets[index] || "Übriges";
}
function isPaycheck(x) {
  return x.role === "Privat" && x.amount > 0 &&
    /^(lohn\s*\/\s*gehalt|gehalt|lohn)$/i.test((x.category || "").trim());
}
function allocationMonth(rows, time) {
  const relevant = rows.filter(
    (x) => x.role === "Privat" && x.budgetMonth === time,
  );
  const expenses = relevant.filter((x) => x.amount < 0);
  const salary = flowAmount(relevant.filter(isPaycheck));
  const amounts = allocationBuckets.map((b) =>
    flowAmount(expenses.filter((x) => allocationBucket(x) === b)),
  );
  return { salary, amounts, expenses };
}
function allocationChart({ salary, amounts, expenses }, planned) {
  const total = sum(amounts);
  const balance = salary - total;
  const rows = [...amounts, Math.max(0, balance)]
    .map((amount, i) => ({
      acct: "source",
      amount,
      category: allocationBuckets[i] || "Frei",
    }))
    .filter((x) => x.amount);
  const groups = flowGroups(rows, (x) => x.category);
  return (
    `<div class="flow-stats">${flowKpi(balance < 0 ? "Fehlbetrag" : "Frei", flowMoney(Math.abs(balance)), planned ? "Im Monatsplan" : "Vom Gehalt")}${flowKpi("Gehalt", flowMoney(salary), "Netto")}${flowKpi(planned ? "Verteilt" : "Ausgaben", flowMoney(total), planned ? "Geplant" : "Gebucht")}</div>` +
    (rows.length
      ? standingDiagram(
          rows,
          new Map([
            [
              "source",
              {
                acct: "source",
                account: balance < 0 ? "Gesamtbedarf" : "Gehalt",
              },
            ],
          ]),
          groups,
        ) +
        groups
          .map((g, i) => {
            const items = expenses.filter(
              (x) => allocationBucket(x) === g.name,
            );
            return flowDisclosure(
              g.name,
              items.length ? items : g.rows,
              items.length
                ? flowList(items, (x) => x.category)
                : noted(
                    g.name === "Frei"
                      ? "Noch nicht verteilt."
                      : "Geplanter Monatsbetrag.",
                  ),
              "flow-group-" + i,
            );
          })
          .join("")
      : noted("Für diesen Monat fehlen Gehalt und Ausgaben."))
  );
}
function allocationAccounts(
  entries,
  time,
  pairs = networkTransfers(entries, new Set(entries.map((x) => x.acct))),
) {
  const first = shift(time, -2);
  const windowRows = entries.filter(
    (x) => month(x.day) >= first && month(x.day) <= time,
  );
  const results = [];
  for (const acct of new Set(windowRows.map((x) => x.acct))) {
    const rows = leisureEntries(windowRows, acct, pairs);
    const extras = rows.filter((x) => x.type === "extra");
    const regular = rows.filter((x) => x.type === "regular");
    const outgoing = rows.filter(
      (x) => x.type === "outgoing" || x.type === "spend",
    );
    const net = sum(rows.map((x) => x.amount));
    const repeated = new Set(extras.map((x) => month(x.day))).size >= 2;
    if (!repeated && !(regular.length && net > 0)) continue;
    const detail = repeated
      ? `${extras.length} Zugänge ohne erkannten Dauerauftrag über ${flowMoney(flowAmount(extras))}. Prüfe, ob dein Dauerauftrag zum Bedarf passt.`
      : `Die Zuflüsse übersteigen die Abgänge um ${flowMoney(net)}. Prüfe, ob du hier bewusst Geld ansparst.`;
    results.push({
      acct,
      name: accountLabel(rows[0]),
      repeated,
      detail,
      rows,
      extras,
      regular,
      outgoing,
      net,
    });
  }
  return results.sort(
    (a, b) =>
      Number(b.repeated) - Number(a.repeated) ||
      flowAmount(b.extras) - flowAmount(a.extras) ||
      b.net - a.net,
  );
}

function fundingComparison(rows, before) {
  const groups = new Map();
  for (const x of rows) {
    const time = month(x.day);
    if (time >= before) continue;
    if (!groups.has(time)) groups.set(time, []);
    groups.get(time).push(x);
  }
  const samples = [...groups.values()]
    .map((entries) => {
      const regular = flowAmount(entries.filter((x) => x.type === "regular"));
      const spending = flowAmount(entries.filter((x) => x.type === "spend"));
      const outgoing = flowAmount(entries.filter((x) => x.type === "outgoing"));
      const refunds = flowAmount(entries.filter((x) => x.type === "income"));
      return {
        regular,
        spending,
        need: Math.max(0, spending + outgoing - refunds),
      };
    })
    .filter((x) => x.regular > 0 && x.spending > 0);
  if (samples.length < 2) return null;
  const median = (n) => {
    n.sort((a, b) => a - b);
    const half = Math.floor(n.length / 2);
    return n.length % 2 ? n[half] : Math.round((n[half - 1] + n[half]) / 2);
  };
  const regular = median(samples.map((x) => x.regular));
  const typical = median(samples.map((x) => x.need));
  return {
    regular,
    typical,
    months: samples.length,
    short: samples.filter((x) => x.regular < x.need).length,
  };
}
function fundingComparisonView(rows, before) {
  const entry = fundingComparison(rows, before);
  if (!entry) return "";
  const difference = entry.typical - entry.regular;
  return `<div class="funding-comparison">
    <h4>Regelmäßige Einzahlungen im Vergleich</h4>
    ${pair("Typische monatliche Einzahlung", flowMoney(entry.regular))}
    ${pair("Typischer Bedarf aus Buchungen", flowMoney(entry.typical))}
    ${noted(`In ${entry.short} von ${entry.months} betrachteten Monaten lag der Bedarf über dem regelmäßigen Eingang. ${difference > 0 ? "Prüfe, ob " + flowMoney(difference) + " mehr pro Monat zu deinem Ziel passt. " : ""}Median aus vergangenen Monaten mit Ausgaben und regelmäßigem Eingang. Der Bedarf umfasst Ausgaben und ausgehende Umbuchungen abzüglich sonstiger Gutschriften. Der Saldo zu Monatsbeginn und der Zahlungstag bleiben unberücksichtigt.`)}
  </div>`;
}
// A common category only signals possible overlap, never duplicate payments.
function allocationOverlap(entries, time) {
  const first = shift(time, -2);
  const spend = entries.filter(
    (x) =>
      !x.transfer &&
      x.amount < 0 &&
      month(x.day) >= first &&
      month(x.day) <= time,
  );
  const dominant = [];
  for (const a of flowGroups(spend, (x) => x.acct)) {
    const top = flowGroups(a.rows, (x) => x.category)[0];
    if (
      !top.name ||
      /sonstige|unkategorisiert|ohne kategorie/i.test(top.name) ||
      top.rows.length < 3 ||
      top.amount < a.amount * 0.7
    )
      continue;
    dominant.push({
      name: accountLabel(a.rows[0]),
      category: top.name,
      amount: top.amount,
      share: Math.round((100 * top.amount) / a.amount),
    });
  }
  return flowGroups(dominant, (x) => x.category).filter(
    (g) => g.rows.length > 1,
  );
}
function allocationAccountView(time) {
  const { entries, pairs } = networkSnapshot(state.bookings, state.today);
  const accounts = allocationAccounts(entries, time, pairs);
  const similar = allocationOverlap(entries, time);
  return block(
    `<h2>Welche Konten brauchen Nachschub?</h2>${noted(`${label(shift(time, -2))} bis ${label(time)} · Alle Konten nach Buchungstag, inklusive Umbuchungen. Der letzte Monat kann unvollständig sein. Gezeigt werden zusätzliche Umbuchungen in mindestens zwei Monaten oder ein positiver Geldfluss bei regelmäßigem Eingang. Das ist kein Kontostand.`)}` +
      (accounts
        .map(
          (a) =>
            `<details class="flow-details"><summary><span>${esc(a.name)}<small>${a.repeated ? "Öfter aufgefüllt" : "Überschuss"}</small></span><strong>${flowMoney(a.repeated ? flowAmount(a.extras) : a.net)}</strong></summary>${noted(a.detail)}${flowDisclosure(
              "Regelmäßig eingegangen",
              a.regular,
              flowList(a.regular, (x) => x.kind),
            )}${flowDisclosure(
              "Zusätzlich eingegangen",
              a.extras,
              flowList(a.extras, (x) => x.kind),
            )}${flowDisclosure(
              "Abgänge inkl. Umbuchungen",
              a.outgoing,
              flowList(a.outgoing, (x) => x.category),
            )}${fundingComparisonView(a.rows, month(state.today))}${B(
              "network-acct:" + encodeURIComponent(a.acct),
              "Kontenflüsse öffnen",
              "link gap",
            )}</details>`,
        )
        .join("") || noted("Keine auffälligen Konten in diesem Zeitraum.")) +
      (similar.length
        ? "<h3>Konten mit ähnlichem Zweck</h3>" +
          noted(
            "Jeweils mindestens drei Ausgaben und 70 % des Ausgabevolumens in derselben Kategorie, ohne eigene Umbuchungen. Prüfe, ob die Trennung für dich sinnvoll bleibt.",
          ) +
          similar
            .map((g) =>
              flowDisclosure(
                g.name,
                g.rows,
                g.rows
                  .map((x) =>
                    pair(
                      esc(x.name) + " · " + x.share + " %",
                      flowMoney(x.amount),
                    ),
                  )
                  .join(""),
              ),
            )
            .join("")
        : ""),
  );
}
let allocationPlanned = false;
function allocation() {
  const time = endMonth();
  const actual = allocationMonth(data, time);
  const history = Array.from({ length: 6 }, (_, i) =>
    allocationMonth(data, shift(time, -1 - i)),
  ).filter((x) => x.expenses.length);
  const reference = history.length ? history : [actual];
  const average = (fn) => Math.round(sum(reference.map(fn)) / reference.length);
  const defaults = {
    salary: actual.salary || average((x) => x.salary),
    amounts: allocationBuckets.map((_, i) => average((x) => x.amounts[i])),
  };
  const plan = u.allocation || defaults;
  const model = allocationPlanned ? { ...plan, expenses: [] } : actual;
  return (
    head(
      "Gehaltsplan",
      `<select aria-label="Budgetmonat" data-key="time">${times
        .filter((t) => t.length === 7)
        .map(
          (t) =>
            `<option value="${t}" ${time === t ? "selected" : ""}>${label(t)}</option>`,
        )
        .join("")}</select>`,
    ) +
    B("salary", "Gehaltsentwicklung", "link") +
    B("network", icon("network") + "Tatsächliche Kontenflüsse", "link") +
    block(
      `<div class="row wrap gap"><h2>${label(time)}</h2><div class="pillset">${["Ist", "Plan"].map((name, i) => `<button type="button" data-allocation="${i}" aria-pressed="${allocationPlanned === !!i}" class="${allocationPlanned === !!i ? "active" : ""}">${name}</button>`).join("")}</div></div>${noted("Privates Gehalt im Budgetmonat gegen private Ausgaben nach Kategorie. Andere Einnahmen und eigene Umbuchungen bleiben außen vor. Ein Fehlbetrag zeigt den Bedarf über das Gehalt hinaus.")}${allocationChart(model, allocationPlanned)}`,
    ) +
    block(
      `<form id="allocation-form"><h2>Monatsplan in Euro</h2>${noted(u.allocation ? "Dein Plan gilt als Vergleich für alle Monate. Es werden keine Überweisungen ausgelöst." : `Startwerte aus dem Gehalt und ${history.length ? `den durchschnittlichen Ausgaben der letzten ${history.length} erfassten Vormonate` : "den Ausgaben des gewählten Monats"}. Prüfe die Beträge vor dem Speichern.`)}<div class="form">${["Nettogehalt", ...allocationBuckets].map((name, i) => numeric("alloc-" + i, name, [plan.salary, ...plan.amounts][i] / 100, 10000000, 0.01)).join("")}</div><output id="allocation-balance" aria-live="polite">${allocationBalance(plan)}</output>${actions(save("Speichern und Plan anzeigen"), u.allocation ? '<button type="button" class="link" data-allocation="reset">Plan auf Startwerte zurücksetzen</button>' : "")}</form>`,
    ) +
    (typeof fundingBacktest === "function" ? fundingBacktest() : "") +
    allocationAccountView(time)
  );
}
function allocationBalance(plan) {
  const free = plan.salary - sum(plan.amounts);
  return (free < 0 ? "Fehlbetrag " : "Frei ") + flowMoney(Math.abs(free));
}
function allocationRead(form) {
  const [salary, ...amounts] = Array.from(
    form.querySelectorAll("input"),
    (el) => Math.round(Number(el.value) * 100),
  );
  return { salary, amounts };
}
app.addEventListener("input", (e) => {
  const form = e.target.closest("#allocation-form");
  if (form)
    form.querySelector("output").textContent = allocationBalance(
      allocationRead(form),
    );
});
app.addEventListener(
  "submit",
  (e) => {
    if (e.target.id !== "allocation-form") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    run(() => {
      u.allocation = allocationRead(e.target);
      allocationPlanned = true;
      toast = "Monatsplan gespeichert.";
    });
  },
  true,
);

function cleanupGroups(rows, time, names) {
  const merchants = new Map();
  for (const x of rows) {
    if (x.amount >= 0) continue;
    const name = contactName(x.party, names);
    const key = JSON.stringify([contactKey(name), x.role]);
    if (!merchants.has(key))
      merchants.set(key, { name, role: x.role, unknown: [], known: [] });
    const group = merchants.get(key);
    if (
      /^(sonstige( ausgaben)?|unkategorisiert|ohne kategorie|nicht zugeordnet|)$/i.test(
        x.category.trim(),
      )
    ) {
      if (x.budgetMonth.startsWith(time)) group.unknown.push(x);
    } else group.known.push(x);
  }
  return [...merchants.values()]
    .filter((g) => g.unknown.length)
    .map((g) => {
      const best = flowGroups(g.known, (x) => x.category).sort(
        (a, b) => b.rows.length - a.rows.length,
      )[0];
      const suggestion =
        g.name &&
        g.name !== "Ohne Name" &&
        best &&
        best.rows.length >= 2 &&
        best.rows.length / g.known.length >= 0.8
          ? best.name
          : null;
      return {
        ...g,
        suggestion,
        count: best?.rows.length || 0,
        amount: flowAmount(g.unknown),
      };
    })
    .sort((a, b) => b.amount - a.amount);
}
function cleanup() {
  const groups = cleanupGroups(data, query.time, u.contactNames);
  const rows = groups.flatMap((g) => g.unknown);
  return (
    head("Kategorien prüfen", periods(query)) +
    block(
      `<div class="flow-stats">${flowKpi("Unklar", flowMoney(flowAmount(rows)), label(query.time))}${flowKpi("Buchungen", rows.length, "Ohne klare Kategorie")}${flowKpi("Mit Vorschlag", sum(groups.filter((g) => g.suggestion).map((g) => g.unknown.length)), "Buchungen")}</div>${noted("Vorschläge nutzen alle kategorisierten Ausgaben desselben Kontakts und derselben Rolle. Mindestens zwei Buchungen und 80 % müssen übereinstimmen. Änderungen gelten erst nach dem Speichern.")}${noted("Für eine Regel wähle in der Buchung „Auch bei künftigen Buchungen“. Sammeländerungen betreffen den ursprünglichen Namen über alle Monate und übernehmen auch Rolle und Umbuchungsstatus.")}${B("inbox", "Regeln verwalten", "link")}`,
    ) +
    (groups.length
      ? block(
          groups
            .map((g) =>
              flowDisclosure(
                g.name + " · " + g.role,
                g.unknown,
                (g.suggestion
                  ? noted(
                      `${g.count} von ${g.known.length} kategorisierten Ausgaben · ${esc(g.suggestion)}`,
                    ) +
                    `<button type="button" class="link" data-entry="${esc(g.unknown.at(-1).id)}" data-suggest="${esc(g.suggestion)}">Vorschlag für letzte Buchung prüfen</button>`
                  : noted(
                      "Keine eindeutige Zuordnung. Öffne eine Buchung, um sie selbst einzuordnen.",
                    )) + flowList(g.unknown, (x) => x.category),
              ),
            )
            .join(""),
        )
      : block("Keine ungeklärten Ausgaben in diesem Zeitraum."))
  );
}
app.addEventListener(
  "click",
  (e) => {
    const button = e.target.closest("[data-allocation],[data-suggest]");
    if (!button) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const { allocation: choice, entry, suggest } = button.dataset;
    if (
      choice === "reset" &&
      !confirm("Gespeicherten Monatsplan löschen und Startwerte laden?")
    )
      return;
    if (suggest) {
      run(() => go("booking:" + entry)).then(() => {
        if (page === "booking" && selected === entry) {
          const field = document.getElementById("category");
          field.value = suggest;
          field.focus();
        }
      });
    } else
      run(() => {
        if (choice === "reset") delete u.allocation;
        allocationPlanned = choice !== "0";
      });
  },
  true,
);
