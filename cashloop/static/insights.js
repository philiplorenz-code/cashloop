// Cache is scoped to the currently loaded ledger snapshot.
const insightCache = new Map();
function insightSlot(time, format) {
  return `<div class="insight-slot gap" data-period="${esc(time)}" data-format="${format}"><small role="status">Hinweise werden berechnet …</small></div>`;
}
function insightView() {
  return (
    head("Hinweise & Spartipps", periods(query)) +
    noted(
      "Alle Konten · unabhängig von den Analysefiltern. Der Vergleich nutzt deine importierten Buchungen.",
    ) +
    insightSlot(query.time, "all")
  );
}
function localSignals(time) {
  const list = [];
  const target = leisureAccount(flowAccounts());
  if (state.connections.paper && documentsList) {
    const unlinked = documentsList.filter(
      (d) => d.day?.startsWith(time) && !u.links[d.id],
    );
    for (const [kind, pattern] of [
      ["Gutschrift", /gutschrift|credit note/i],
      ["Ausgangsrechnung", /ausgangsrechnung/i],
    ]) {
      const open = unlinked.filter((d) => pattern.test(d.type));
      if (open.length)
        list.push({
          id: "documents-" + kind + time,
          kind: "Belegprüfung",
          title: open.length + " × " + kind + " ohne Zuordnung",
          body: "Für diese Dokumente aus Paperless ist noch keine Buchung verknüpft. Prüfe, ob die Zahlung bereits eingegangen ist.",
          action: "Vergleiche Betrag, Absender und Buchungstag.",
          go: "docs",
        });
    }
  }
  if (target) {
    const entries = leisureLedger(target.acct);
    const extra = leisureRows(entries, time, "extra");
    const budget = u.leisure?.budget;
    if (time.length === 7 && Number.isInteger(budget) && budget > 0) {
      const m = leisureMonth(entries, time, budget);
      if (m.spent >= budget * 0.85)
        list.push({
          id: "budget-" + time,
          kind: "Freizeitkonto",
          title: m.exhausted
            ? "Freizeitbudget am " + contactDay(m.exhausted) + " verbraucht"
            : flowMoney(budget - m.spent) + " Freizeitbudget übrig",
          body:
            flowMoney(m.spent) +
            " von " +
            flowMoney(budget) +
            " ausgegeben. Zusätzliche Überweisungen erhöhen das Budget nicht.",
          action: "Prüfe die Ausgaben im Freizeitkonto.",
          go: "leisure",
        });
    }
    if (extra.length) {
      const days = new Set(extra.map((x) => x.day)).size;
      list.push({
        id: "leisure-" + time,
        kind: "Freizeitkonto",
        title: flowMoney(flowAmount(extra)) + " zusätzlich überwiesen",
        body:
          extra.length +
          (extra.length === 1
            ? " zusätzlicher Eingang"
            : " zusätzliche Eingänge") +
          (days === 1 ? " an einem Tag." : " an " + days + " Tagen.") +
          " Geplante Überweisungen können enthalten sein.",
        action:
          time.length === 7
            ? "Teste, welches Startguthaben ohne diese Eingänge gereicht hätte."
            : "Prüfe die Herkunft und den Zeitpunkt der Einzahlungen.",
        go: "leisure",
      });
    }
  }
  if (time.length === 7 && u.rate) {
    const t = reserve(time);
    if (t.gap > 0)
      list.push({
        id: "tax-" + time,
        kind: "Gewerbe",
        title: eur(t.gap) + " bis zum Rücklagenziel",
        body:
          "Deine Annahme von " +
          pct(u.rate) +
          " ergibt " +
          eur(t.target) +
          " für diesen Monat. Reserviert sind " +
          eur(u.held) +
          ".",
        action: "Prüfe deinen Rücklagenstand.",
        go: "business",
      });
  }
  return list;
}
async function loadInsights(time) {
  if (insightCache.has(time)) return insightCache.get(time);
  const snapshot = state;
  const pending = api(
    "insights?period=" + encodeURIComponent(time),
    undefined,
    AbortSignal.timeout(20000),
  ).then((result) => {
    if (snapshot !== state || result.uid !== state.uid)
      throw Error("Daten geändert");
    return (result.items || []).map((x) =>
      x.kind === "Datenstand" ? { ...x, go: "inbox" } : x,
    );
  });
  insightCache.set(time, pending);
  try {
    return await pending;
  } catch (e) {
    if (insightCache.get(time) === pending) insightCache.delete(time);
    throw e;
  }
}
function insightStatus(item) {
  const flag = u.insightStatus?.[item.id];
  return flag && (flag === "done" || flag === "ignore" || flag > state.today)
    ? flag
    : "";
}
function insightFilter(item, time) {
  return {
    ...empty,
    time,
    ...(item.party ? { party: item.party } : {}),
    ...(item.category ? { category: item.category } : {}),
  };
}
function insightRow(item, i) {
  const status = insightStatus(item);
  const statusLabel =
    status === "done"
      ? "Erledigt"
      : status === "ignore"
        ? "Uninteressant"
        : status
          ? "Zurückgestellt bis " + contactDay(status)
          : item.kind;
  return `<details class="insight-row"><summary><span><small>${esc(statusLabel)}</small>${esc(item.title)}</span></summary>
 <p>${esc(item.body)}</p><p>${esc(item.action)}</p>
 ${actions(item.saving > 0 && query.time.length === 7 ? B("invest:" + item.saving / 100, "Als Sparrate simulieren") : "", B("insight-open:" + i, item.go ? "Auswertung öffnen" : "Buchungen prüfen"), B("insight-chat:" + i, "Mit Cashloop besprechen", "link"), item.saving > 0 && item.category ? B("insight-experiment:" + i, "Vier Wochen testen", "link") : "")}
 ${status ? B("insight-restore:" + i, "Wieder anzeigen", "link") : actions(B("insight-done:" + i, "Erledigt", "bare"), B("insight-later:" + i, "In 7 Tagen", "bare"), B("insight-ignore:" + i, "Uninteressant", "bare"))}</details>`;
}
async function mountInsights() {
  const slot = app.querySelector(".insight-slot");
  if (!slot) return;
  const { period, format } = slot.dataset;
  try {
    const engine = await loadInsights(period);
    if (!slot.isConnected) return;
    const items =
      format === "preview" ? engine : [...localSignals(period), ...engine];
    slot.items = items;
    const active = items.filter((x) => !insightStatus(x));
    const archived = items.filter(insightStatus);
    // Negative feedback lowers the rank of similar cards during later months.
    if (format === "home" || format === "review")
      active.sort(
        (a, b) =>
          Number(!!u.lowPriority?.[a.kind]) - Number(!!u.lowPriority?.[b.kind]),
      );
    const savings = sum(active.map((x) => x.saving || 0));
    const row = (x) => insightRow(x, items.indexOf(x));
    if (format === "preview") {
      slot.innerHTML = engine
        .slice(0, 3)
        .map((x) => `<p><b>${esc(x.title)}</b> ${esc(x.body)}</p>`)
        .join("");
      return;
    }
    const full = format === "all";
    const top = active.slice(0, full ? active.length : 3);
    slot.innerHTML = block(
      `<div class="spread wrap"><h2>${full ? "Aktuelle Hinweise" : "Das solltest du wissen"}</h2>${full ? "" : B("insights:" + period, "Alle Hinweise", "link")}</div>` +
        (savings && full && period.length === 7
          ? kpi(
              "Möglicher Spielraum in diesem Monat",
              flowMoney(savings),
              "Summe der offenen Kategorievergleiche · keine garantierte Ersparnis",
            )
          : "") +
        (top.map(row).join("") ||
          noted("Keine offenen Hinweise für " + label(period) + ".")) +
        (full && archived.length
          ? `<details class="gap"><summary>Zurückgestellte und erledigte Hinweise (${archived.length})</summary>${archived.map(row).join("")}</details>`
          : ""),
      "insight-panel",
    );
  } catch {
    if (slot.isConnected)
      slot.innerHTML =
        noted("Hinweise konnten nicht geladen werden.") +
        B("insight-retry", "Erneut versuchen", "link");
  }
}
function handleInsight(action, i) {
  const slot = app.querySelector(".insight-slot"),
    item = slot.items[i],
    time = slot.dataset.period;
  if (action === "insight-experiment") {
    if (!item?.category || !(item.saving > 0)) return;
    experimentDraft = {
      id: item.id,
      category: item.category,
      title: item.title,
      action: (item.action || "").slice(0, 180),
      estimate: item.saving,
    };
    page = "experiments";
    return;
  }
  if (action === "insight-open") {
    if (item.go) {
      query.time = time;
      page = item.go;
    } else show(insightFilter(item, time));
    return;
  }
  if (action === "insight-chat") {
    chatQuery = insightFilter(item, time);
    chatAI = false;
    chatDraft = "";
    discussion = [label(time), item.title, item.body, item.action].join("\n");
    conversation.push({
      text: item.title,
      reply: item.body + "\n\n" + item.action,
      q: { ...chatQuery },
    });
    page = "chat";
    return;
  }
  const flags = { ...u.insightStatus };
  if (action === "insight-restore") delete flags[item.id];
  else
    flags[item.id] =
      action === "insight-later"
        ? new Date(Date.parse(state.today) + 7 * 86400000)
            .toISOString()
            .slice(0, 10)
        : action.slice(8);
  if (
    action === "insight-ignore" ||
    (action === "insight-restore" && u.insightStatus?.[item.id] === "ignore")
  ) {
    u.lowPriority = {
      ...u.lowPriority,
      [item.kind]: action === "insight-ignore",
    };
  }
  u.insightStatus = flags;
}
async function insightAnswer(text, q) {
  const all = [...localSignals(q.time), ...(await loadInsights(q.time))];
  const relevant = all.filter(
    (x) =>
      !insightStatus(x) &&
      (q.category === "Alle" || x.category === q.category) &&
      (q.party === "Alle" || x.party === q.party),
  );
  const matches = relevant.filter((x) =>
    /freizeit|nachgeschossen/i.test(text)
      ? x.go === "leisure"
      : /spar(en|potenzial)|einspar/i.test(text)
        ? x.saving > 0
        : /abo|fixkost|vertrag/i.test(text)
          ? x.kind === "Fixkosten"
          : true,
  );
  return matches.length
    ? label(q.time) +
        " · " +
        (short(q) ? "Hinweise für alle Konten" : "Insights") +
        "\n\n" +
        matches
          .slice(0, 5)
          .map((x) => x.title + "\n" + x.body + " " + x.action)
          .join("\n\n")
    : "Für " + label(q.time) + " finde ich dazu keinen belastbaren Hinweis.";
}
