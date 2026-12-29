const views = {
  shortcuts,
  wealth,
  health,
  salary,
  taxes,
  articles,
  policies,
  push: pushSettings,
  network,
  lab,
  digital,
  wallet,
  mobility,
  experiments,
  invoices,
  invest,
  allocation,
  cleanup,
  bunq,
  home,
  calendar,
  spending,
  insights: insightView,
  standing,
  leisure,
  contacts,
  analysis,
  chat,
  filter: filters,
  review: replay,
  mail,
  profile,
  shopping,
  receipt,
  business,
  plan,
  wishes: wishList,
  wish: wishEditor,
  docs: documents,
  login,
  phone,
  inbox,
  booking,
  accounts,
};
async function api(url, body, signal) {
  const file = body instanceof File;
  const response = await fetch(
    "/api/" + url,
    body === undefined
      ? { signal }
      : {
          method: "POST",
          signal,
          headers: {
            "X-Cashloop": "1",
            "X-Cashloop-User": state ? String(state.uid) : "",
            "Content-Type": file
              ? "application/octet-stream"
              : "application/json",
          },
          body: file ? body : JSON.stringify(body),
        },
  );
  if (response.status === 401) {
    location.replace(viewPath(pathView()) + location.hash);
    throw Error("Sitzung abgelaufen.");
  }
  const obj = await response.json().catch(() => ({}));
  if (!response.ok || obj.error) {
    const error = Error(obj.error || obj.detail || "Anfrage fehlgeschlagen.");
    error.status = response.status;
    throw error;
  }
  return obj;
}
const refresh = async () => {
  const next = await api("state", undefined, AbortSignal.timeout(60000));
  if (state && next.uid !== state.uid) {
    clearChat();
    location.replace("/");
    throw Error("Profil gewechselt.");
  }
  if (
    state &&
    (!next.connections.paper ||
      next.connections.paperHost !== state.connections.paperHost)
  ) {
    documentsList = null;
  }
  hydrate(next);
};
function startupMessage(text) {
  const box = document.querySelector("#startup p");
  if (box) box.textContent = text;
}
async function start() {
  startupMessage("Anmeldung wird geprüft …");
  const user = await api("me", undefined, AbortSignal.timeout(15000));
  if (!user.name) {
    signup = first = !!user.setup;
    lockedSetup = !!user.protected;
    page = "login";
  } else {
    const resume = new URLSearchParams(location.search).get("mcp_return") || "";
    if (resume.startsWith("/mcp/oauth/authorize?")) {
      location.replace(resume);
      return;
    }
    startupMessage("Buchungen werden geladen …");
    await refresh();
    page = pathView();
    const search = new URLSearchParams(location.search);
    if (search.has("bunq")) {
      page = "bunq";
      try {
        bunqState = await api("bunq");
        toast =
          search.get("bunq") === "ok"
            ? "bunq verbunden."
            : "Freigabe fehlgeschlagen.";
      } catch (err) {
        toast = err.message;
      }
    }
    if (search.has("oauth")) {
      page = "profile";
      toast =
        search.get("oauth") === "ok"
          ? "ChatGPT verbunden."
          : "Abo-Freigabe nicht erhalten.";
    }
    if (times.includes(search.get("replay"))) {
      query.time = search.get("replay");
      annual = query.time.length === 4;
      page = "review";
    }
    history.replaceState(null, "", viewPath(page) + location.hash);
  }
  if (page === "calendar" && ["#abo","#steuern"].includes(location.hash))
    calendarState.tools = location.hash === "#abo" ? "feed" : "tax";
  const simulation = page === "leisure" && location.hash === "#simulation";
  render();
  if (simulation) focusLeisureSimulation();
}
function render() {
  if (page !== "policies") clearPolicy();
  if (page !== "taxes") {
    taxDesk = taxBank = taxHint = null;
    taxText = taxSource = "";
  }
  if (page !== "articles") articleList = null;
  recordView();
  app.dataset.screen = page;
  document.body.classList.toggle("chat-open", page === "chat");
  if (page === "chat") {
    document.title = "Chat · Cashloop";
    mountChat();
    return;
  }
  if (page === "login") {
    app.innerHTML = login();
    return;
  }
  const previousTitle = app.querySelector("h1")?.textContent;
  app.innerHTML =
    navigation() +
    (toast ? `<div class="notice" role="status">${esc(toast)}</div>` : "") +
    (["home", "calendar"].includes(page) ? taxReminder() : "") +
    views[page]() +
    `<footer><span>${esc(state.name)} · ${state.bookings.length.toLocaleString("de-DE")} Buchungen · ${data.length ? "Daten bis " + contactDay(data.at(-1).day) : "Noch kein Geldfluss"}</span></footer>`;
  if (page === "taxes") mountTaxes();
  if (page === "articles") mountArticles();
  mountInsights();
  if (page === "home" || page === "health") mountHealth();
  mountMarkets();
  if (page === "invoices") {
    mountLexReport();
    if (reopenInvoice !== null)
      app
        .querySelector('[data-invoice="' + reopenInvoice + '"]')
        ?.closest("details")
        ?.setAttribute("open", "");
    reopenInvoice = null;
    mountInvoiceDocs();
  }
  if (page === "inbox") {
    mountInbox();
    mountWorkflows();
  }
  if (page === "leisure") mountLeisure();
  if (page === "push") mountPush();
  if (page === "policies") mountPolicies();
  toast = "";
  const heading = document.getElementById("page-title");
  if (previousTitle && heading && previousTitle !== heading.textContent)
    heading.focus({ preventScroll: true });
  document.title =
    (app.querySelector("h1")?.textContent || "Cashloop") + " · Cashloop";
}
let busy = false;
async function run(fn) {
  if (busy) return;
  busy = true;
  app.classList.add("busy");
  app.querySelector(".error")?.remove();
  const before = u && JSON.stringify(u),
    startRev = state?.rev;
  try {
    const outcome = await fn();
    if (
      before &&
      before !== JSON.stringify(u) &&
      u !== state.prefs &&
      startRev === state.rev
    ) {
      const r = await api("prefs", { prefs: u, rev: state.rev });
      state.rev = r.rev;
    }
    if (outcome?.backMessage) return returnToParent(outcome.backMessage);
    render();
  } catch (err) {
    if (before) u = JSON.parse(before);
    app.insertAdjacentHTML(
      "afterbegin",
      '<div class="error" role="alert">' + esc(err.message) + "</div>",
    );
    window.scrollTo(0, 0);
  } finally {
    busy = false;
    app.classList.remove("busy");
  }
}
function show(q) {
  query = { ...empty, ...q };
  page = "analysis";
  mode = "Buchungen";
}
async function go(k) {
  const [action, arg] = k.split(":"),
    i = Number(arg),
    before = page;
  if (action === "wealth-range") {
    wealthRange = i;
    return;
  }
  if (action.startsWith("tax-")) return taxClick(k);
  if (action.startsWith("article-")) return articleUpdate(action.slice(8), null, arg);
  profileKey = "";
  if (page === "invest" && action !== "trade-cancel") tradeDraft = null;
  if (action === "net-more") {
    net.max += 50;
    return;
  }
  if (
    action === "network" ||
    action === "network-acct" ||
    action === "network-bank" ||
    action === "network-tag" ||
    action.startsWith("net-")
  ) {
    netAction(action, arg);
    return;
  }
  switch (action) {
    case "trade-cancel":
      tradeDraft = null;
      break;
    case "trade-clear":
      if (
        confirm(
          "Importierte Transaktionen und Bewertungen löschen? Manuelle Positionen bleiben erhalten.",
        )
      ) {
        delete u.portfolio.trades;
        delete u.portfolio.quotes;
      }
      break;

    case "market-offline":
      u.portfolio.offline = !u.portfolio.offline;
      marketState = null;
      break;
    case "market-tab":
      marketTab = arg;
      marketSelected = "";
      window.scrollTo(0, 0);
      break;
    case "market-sort":
      marketSort = arg;
      break;
    case "market-item":
      marketTab = "assets";
      marketSelected = decodeURIComponent(arg);
      window.scrollTo(0, 0);
      break;
    case "market-metric":
      marketMetric = arg;
      break;
    case "invest":
      marketTab = i > 0 ? "plan" : "overview";
      marketSelected = "";
      marketMetric = "value";
      investRate = Number.isFinite(i) && i > 0 ? i : null;
      page = "invest";
      break;
    case "cash-toggle": {
      const id = decodeURIComponent(arg);
      const ids = u.cashIds || [];
      u.cashIds = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
      break;
    }
    case "trial-remove":
      if (confirm("Experiment entfernen?")) u.trials.splice(i, 1);
      break;
    case "bunq":
      bunqState = await api("bunq");
      page = "bunq";
      break;
    case "bank-action":
      await bankAction(arg);
      break;
    case "invoice-reset":
      invoiceDraft = null;
      break;
    case "invoice-delete":
      if (
        confirm(
          "Rechnung und Zuordnung entfernen? Die Bankbuchung bleibt erhalten.",
        )
      )
        u.invoices.splice(i, 1);
      break;

    case "insights":
      if (times.includes(arg)) query.time = arg;
      page = "insights";
      break;
    case "insight-share":
      if (chatAI && discussion && !pendingReply) {
        chatDraft = [discussion, chatDraft]
          .filter(Boolean)
          .join("\n\n")
          .slice(0, 2500);
        discussion = "";
      }
      break;
    case "insight-experiment":
    case "insight-open":
    case "insight-chat":
    case "insight-done":
    case "insight-later":
    case "insight-ignore":
    case "insight-restore":
      handleInsight(action, i);
      break;
    case "insight-retry":
      insightCache.clear();
      break;
    case "food":
      show({ time: query.time, type: "Ausgabe", category: foodCategories[i] });
      break;
    case "spend":
      show({
        ...query,
        type: "Ausgabe",
        measure: "Ausgaben",
        category: decodeURIComponent(arg),
      });
      break;
    case "calendar-spend":
      show({
        ...calendarFilter(calendarState.scope),
        time: month(calendarDay()),
        type: "Ausgabe",
        measure: "Ausgaben",
        category: decodeURIComponent(arg),
      });
      break;
    case "account-bank":
      query = { ...query, bank: decodeURIComponent(arg), account: "Alle" };
      break;
    case "all-spend":
      show({ ...query, type: "Ausgabe", measure: "Ausgaben" });
      break;
    case "income":
      show({ ...query, type: "Einnahme", measure: "Einnahmen" });
      break;
    case "leisure-month":
      query = { ...query, time: arg };
      window.scrollTo(0, 0);
      break;
    case "leisure-sim":
      query = { ...query, time: endMonth() };
      page = "leisure";
      focusLeisureSimulation();
      break;
    case "inbox-transfer":
      query = { ...query, time: arg };
      netAction("network");
      net.focus = "";
      net.clock = "calendar";
      net.view = "missing";
      break;
    case "automations":
      page = "inbox";
      requestAnimationFrame(() =>
        document
          .getElementById("automation-runs")
          ?.scrollIntoView({ block: "start" }),
      );
      break;
    case "workflow-bunq":
    case "workflow-paperless":
      await api("workflows/queue/" + action.slice(9), {});
      toast = "Lauf eingeplant.";
      break;
    case "workflow-paper-schedule":
      u.paperlessWorkflow = !u.paperlessWorkflow;
      break;
    case "workflow-ledger":
      await refresh();
      toast = "Buchungen aktualisiert.";
      break;
    case "workflow-refresh":
      break;
    case "period":
      query.time = arg;
      break;
    case "calendar":
    case "calendar-day":
    case "calendar-jump":
      if (before !== "calendar") {
        const group = before === "home" ? activeLiquidityGroup() : "";
        calendarState = {
          day: state.today,
          scope: group ? "tag:" + group : "",
          mode: "",
        };
        page = "calendar";
      }
      if (arg) calendarState.day = arg;
      if (before === "calendar")
        requestAnimationFrame(() => restoreCalendarButton(k));
      break;
    case "calendar-period":
      calendarState.day = arg + "-01";
      requestAnimationFrame(() => restoreCalendarButton(k));
      break;
    case "calendar-month":
      calendarState.day = shift(month(calendarDay()), i) + "-01";
      requestAnimationFrame(() => restoreCalendarButton(k));
      break;
    case "calendar-today":
      calendarState.day = state.today;
      requestAnimationFrame(() => restoreCalendarButton(k));
      break;
    case "calendar-mode":
      calendarState.mode = arg;
      requestAnimationFrame(() => restoreCalendarButton(k));
      break;
    case "logout":
      await api("logout", { pushEndpoint: await pushEndpoint() });
      location.replace("/");
      return;
    case "cockpit-revoke":
      await api("cockpit/revoke", {});
      await refresh();
      toast = "Tagescockpit getrennt.";
      break;
    case "mcp-revoke":
      await api("mcp/revoke", {});
      await refresh();
      toast = "ChatGPT-Zugriffe widerrufen.";
      break;
    case "signup":
      signup = !signup;
      break;
    case "access":
      if (
        arg === "create" &&
        state.upload &&
        !confirm("Bisherigen Upload-Schlüssel auf allen Geräten ersetzen?")
      )
        return;
      profileKey = (await api("access/" + arg, {})).key;
      await refresh();
      toast = profileKey
        ? "Nur jetzt sichtbar. Sicher aufbewahren."
        : "Zugang widerrufen.";
      break;
    case "off":
      await api("connect/" + arg + "-off", {});
      await refresh();
      break;
    case "invoice-paper-refresh":
      clearInvoiceDocumentCache();
      reopenInvoice = Number(arg);
      break;
    case "docs":
      documentsList = state.connections.paper ? await api("documents") : [];
      page = "docs";
      break;
    case "receipt":
    case "booking":
      selected = arg;
      page = action;
      break;
    case "analysis":
      mode = "Grafik";
      page = "analysis";
      break;
    case "spending":
      query = { ...query, type: "Alle", measure: "Automatisch" };
      page = "spending";
      break;
    case "bookings":
      show(query);
      break;
    case "more":
      limit += 60;
      break;
    case "dropasset":
      if (confirm("Diesen Wertstand löschen?")) u.assets.splice(i, 1);
      break;
    case "removeRule":
      if (!confirm("Regel für künftige Importe entfernen?")) return;
      await api("remove-rule/" + arg, {});
      await refresh();
      break;
    case "filter":
      configure(query, -2);
      break;
    case "clear":
      advanced = false;
      draft = { ...draft, ...empty, time: draft.time };
      break;
    case "add":
      configure(query);
      break;
    case "configure":
      configure(
        page === "chat" ? conversation[i].q : page === "filter" ? draft : query,
      );
      break;
    case "edit":
      configure(conversation[i].q, -2);
      break;
    case "apply":
      query = { ...draft };
      page = ["analysis", "spending"].includes(previous) ? previous : "home";
      break;
    case "organize":
      organize = !organize;
      break;
    case "hide":
      u.hidden = u.hidden.includes(arg)
        ? u.hidden.filter((n) => n !== arg)
        : [...u.hidden, arg];
      break;
    case "save": {
      if (!totals(draft).rows.length) {
        window.scrollTo(0, 0);
        toast = "Keine Treffer. Bitte ändere die Filter.";
        break;
      }
      const w = {
        ...draft,
        name: draft.name?.trim() || short(draft) || totals(draft).metric,
        follow: draft.period === "Startseite folgen",
      };
      if (edit >= 0) u.widgets[edit] = w;
      else u.widgets.unshift(w);
      page = "home";
      toast = "Widget gespeichert";
      break;
    }
    case "remove":
      if (confirm("Dieses Widget entfernen?")) u.widgets.splice(i, 1);
      break;
    case "up":
      u.widgets.splice(i - 1, 0, ...u.widgets.splice(i, 1));
      break;
    case "editw":
      configure(u.widgets[i], i);
      break;
    case "load": {
      const w = u.widgets[i];
      show({ ...w, time: w.follow ? query.time : w.time });
      break;
    }
    case "reset":
      query = { ...empty, time: query.time };
      break;
    case "mode":
      mode = arg;
      break;
    case "chat":
    case "chat-filter":
      openChat(action === "chat-filter");
      break;
    case "new-chat":
      clearChat();
      break;
    case "remove-scope":
      chatQuery = { ...empty, time: chatQuery.time };
      break;
    case "retry":
      chatAI = conversation[i].ai && state.connections.ai;
      chatDraft = conversation[i].text;
      break;
    case "sources":
      show(conversation[i].q);
      break;
    case "party":
    case "insight":
      show({
        time: action === "insight" ? endMonth() : query.time,
        party: decodeURIComponent(arg),
        type: action === "insight" ? "Ausgabe" : "Alle",
      });
      break;
    case "bizdetail":
      show({ time: query.time, scope: "Gewerbe" });
      break;
    case "optimistic":
    case "cautious":
      cautious = action === "cautious";
      break;
    case "wish":
    case "wishnew":
      wish = action === "wish" ? i : -1;
      page = "wish";
      break;
    case "wishdel":
      if (!confirm("Diesen Wunsch löschen?")) break;
      u.wishes.splice(wish, 1);
      page = "wishes";
      break;
    case "wish-bought":
      u.wishes[i].purchasedAt = state.today;
      break;
    case "wish-reopen":
      delete u.wishes[i].purchasedAt;
      break;
    case "promote": {
      const list = plannedWishes();
      const prior = list[list.indexOf(u.wishes[i]) - 1];
      if (prior) u.wishes.splice(u.wishes.indexOf(prior), 0, ...u.wishes.splice(i, 1));
      break;
    }
    case "review":
      annual = query.time.length === 4;
      slide = 0;
      page = "review";
      break;
    case "prev":
    case "next":
      slide = Math.min(3, Math.max(0, slide + (action === "prev" ? -1 : 1)));
      break;
    case "year":
    case "month":
      annual = action === "year";
      slide = 0;
      break;
    case "deep":
      show({ time: reviewData().time });
      break;
    case "back":
      page = "review";
      break;
    default:
      if (Object.hasOwn(views, action)) page = action;
  }
  if (before !== page) limit = 60;
}
app.addEventListener("click", (e) => {
  const link = e.target.closest("a[data-route]");
  if (link && !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
    e.preventDefault();
    run(() => go(link.dataset.route));
    return;
  }
  const copy = e.target.closest("[data-copy]");
  if (copy) {
    const value = document.getElementById(copy.dataset.copy);
    const status = document.getElementById("copy-status");
    copy.after(status);
    const failed = () => {
      const details = value.closest("details");
      if (details) details.open = true;
      status.textContent = "Bitte markiere und kopiere den Wert manuell.";
    };
    if (!navigator.clipboard) return failed();
    navigator.clipboard.writeText(value.textContent).then(() => {
      status.textContent = "Kopiert.";
    }, failed);
    return;
  }
  const b = e.target.closest("button[data-go]");
  if (!b) return;
  if (b.dataset.go.startsWith("policy-")) return policyClick(b);
  if (b.dataset.go === "market-refresh") return mountMarkets(true);
  if (b.dataset.go.startsWith("flowgroup:"))
    return openFlowGroup(Number(b.dataset.go.split(":")[1]));
  if (b.dataset.go === "apply" && previous === "chat") {
    addLocalTurn("Filter angepasst", { ...draft });
    return returnToParent();
  }
  if (
    page === "network" &&
    net.route &&
    b.dataset.go === "net-view:graph" &&
    visits[cursor - 1]?.page === "network"
  )
    return returnToParent();
  if (b.dataset.go === "leave-chat" || b.dataset.go === "cancel")
    return returnToParent();
  if (b.dataset.go === "addline")
    return document
      .getElementById("lines")
      .insertAdjacentHTML("beforeend", lineRow());
  if (b.dataset.go === "dropline") return b.closest(".lineedit").remove();
  run(() => go(b.dataset.go));
});
app.addEventListener("input", (e) => {
  if (e.target.matches("#slip #day, #slip #total, #slip #party"))
    return refreshMatches();
  if (e.target.id === "question") {
    chatDraft = e.target.value;
    sizeComposer();
    return;
  }
  const k = e.target.dataset.key;
  if (k === "name" || k === "min") {
    draft[k] =
      k === "min"
        ? Math.max(0, Number(e.target.value) || 0) || ""
        : e.target.value;
    if (k === "min") {
      const filters = filterQuery();
      const t = totals(filters);
      app.querySelector(".result").outerHTML = result(filters, t);
      const apply = app.querySelector('[data-go="apply"]');
      if (apply) apply.textContent = applyLabel(t);
      const preview = document.getElementById("previewBars");
      if (preview && draft.chart === "Balken")
        preview.innerHTML = bars(groupValues(draft));
    }
  }
});
app.addEventListener("change", (e) => {
  if (e.target.id === "tax-year") {
    taxYear = Number(e.target.value);
    render();
    return;
  }
  if (e.target.id === "invoice-unchecked") {
    for (const row of app.querySelectorAll('.invoice-row[data-check="false"]'))
      row.hidden = e.target.checked;
    return;
  }
  if (e.target.dataset.flowFilter) return setFlowFilter(e.target);
  if (e.target.id === "chat-mode") {
    if (e.target.value === "ai" && !state.connections.ai) {
      run(() => go("profile")).then(() =>
        document
          .getElementById("chatgpt-settings")
          ?.scrollIntoView({ block: "center" }),
      );
      return;
    }
    chatAI = e.target.value === "ai";
    mountChat();
    return;
  }
  if (e.target.id === "chat-period") {
    chatQuery = { ...chatQuery, time: e.target.value };
    e.target.previousElementSibling.textContent = label(chatQuery.time);
    return;
  }
  if (e.target.dataset.doc) {
    const id = e.target.dataset.doc;
    if (
      u.links[id] &&
      u.links[id] !== e.target.value &&
      !confirm("Bisherige Zuordnung der Rechnung ändern?")
    ) {
      e.target.value = u.links[id];
      return;
    }
    return run(() => {
      u.links[id] = e.target.value;
      toast = e.target.value ? "Rechnung zugeordnet." : "Zuordnung entfernt.";
    });
  }
  const k = e.target.dataset.key;
  if (
    !k ||
    ["trial-category", "name", "min", "due", "article", "roleEdit"].includes(k)
  )
    return;
  if (page === "filter") advanced = document.getElementById("more").open;
  const q = page === "filter" ? draft : query;
  const scroll = e.target.closest(".query-form")?.scrollTop;
  if (page === "network" && k === "time") {
    net.route = null;
    net.max = 50;
  }
  q[k] = e.target.value;
  if (k === "role" && q.role !== "Alle") {
    const eligible = data.filter((x) => x.r === q.role);
    if (!eligible.some((x) => x.p === q.party)) q.party = "Alle";
    if (!eligible.some((x) => x.c === q.category)) q.category = "Alle";
  }
  if (k === "bank" || k === "accountTag") q.account = "Alle";
  render();
  if (scroll) app.querySelector(".query-form").scrollTop = scroll;
  app
    .querySelector(`[data-key="${CSS.escape(k)}"]`)
    ?.focus({ preventScroll: true });
});
const option = (k) => app.querySelector('[data-key="' + k + '"]').value;
app.addEventListener("submit", (e) => {
  e.preventDefault();
  if (e.target.dataset.tax) return run(() => taxSubmit(e.target, e.submitter));
  if (e.target.hasAttribute("data-record"))
    return run(() => articleUpdate("record", e.target, e.target.dataset.record));
  if (e.target.hasAttribute("data-articles"))
    return run(() => articleUpdate("sync", e.target));
  if (e.target.id === "cal-tax-form") return changeCalendar("settings", e.target);
  if (e.target.id === "cal-feed-form") return changeCalendar(state.calendar.active ? "settings" : "issue", e.target);
  if (e.target.id === "policy-editor")
    return run(() => savePolicy(e.target, e.submitter?.value === "finish"));
  if (e.target.id === "ask") return sendChat();
  if (e.target.matches("form[data-account-meta]"))
    return run(() => saveAccountMeta(e.target));
  run(async () => {
    switch (e.target.id) {
      case "funding-test":
        saveFundingBacktest(e.target);
        break;
      case "trialForm":
      case "distanceForm":
      case "cashForm":
      case "projectForm":
        saveLab(e.target.id);
        break;
      case "bunqSetup":
        await bankAction("setup", {
          client: val("bank-client"),
          secret: val("bank-secret"),
        });
        break;
      case "bunqSelect":
        await bankAction("select", {
          selected: new FormData(e.target).getAll("account"),
          automatic: checked("automatic"),
        });
        break;
      case "invoiceFile":
      case "invoiceMap":
      case "invoiceConfirm":
        await importInvoices(e.target);
        break;
      default:
        if (e.target.matches("[data-invoice], [data-invoice-paper]")) {
          const index =
            e.target.dataset.invoice ?? e.target.dataset.invoicePaper;
          if (e.target.matches("[data-invoice]")) linkInvoice(e.target);
          else linkInvoicePaper(e.target);
          reopenInvoice = Number(index);
        }
        break;
      case "salary": {
        const nextMonthSalary = new FormData(e.target).getAll("payer");
        await api("prefs", {
          prefs: { ...u, nextMonthSalary },
          rev: state.rev,
        });
        await refresh();
        toast = "Gehaltsregel gespeichert.";
        break;
      }
      case "banks":
        await saveBank();
        break;
      case "leisureForm":
        saveLeisure();
        break;
      case "login":
        await api("login", {
          name: val("name"),
          password: document.getElementById("password").value,
          signup,
          invite: signup && (!first || lockedSetup) ? val("invite") : "",
        });
        location.reload();
        break;
      case "upload": {
        const file = document.getElementById("file").files[0];
        if (file.size > 16777216) throw Error("Datei größer als 16 MB.");
        e.target.querySelector("button").textContent = "Wird verarbeitet …";
        let res;
        try {
          res = await api("import", file);
        } finally {
          e.target.querySelector("button").textContent = "Import starten";
        }
        await refresh();
        toast = res.info;
        query = { ...empty };
        if (res.receipt) {
          selected = res.receipt;
          page = "receipt";
        }
        break;
      }
      case "booking": {
        if (
          checked("bulk") &&
          !confirm(
            "Korrektur für alle bisherigen Buchungen mit gleichem Namen übernehmen?",
          )
        )
          return;
        const r = await api("edit/" + selected, {
          party: val("party"),
          category: val("category"),
          role: option("roleEdit"),
          transfer: checked("transfer"),
          all: checked("bulk"),
          future: checked("future"),
        });
        await refresh();
        return {
          backMessage:
            r.count === 1
              ? "Buchung geändert."
              : r.count + " Buchungen geändert.",
        };
      }
      case "slip": {
        const items = [...app.querySelectorAll(".lineedit")].map((line) => {
          const [name, quantity, unit, price] = Array.from(
            line.querySelectorAll("input"),
            (i) => i.value.trim(),
          );
          return {
            name,
            quantity: +quantity,
            unit,
            price: Math.round(+price * 100),
          };
        });
        const match = val("match");
        await api("receipt/" + selected, {
          party: val("party"),
          day: val("day"),
          total: Math.round(num("total") * 100),
          items,
          booking: match && match !== "@auto" ? match : null,
          matchMode: match === "@auto" ? "auto" : match ? "manual" : "none",
        });
        await refresh();
        toast = "Bon gespeichert.";
        break;
      }
      case "aliasForm": {
        const n = option("article"),
          code = val("alias");
        if (code === "Alle") throw Error("Anderes Codewort wählen.");
        if (!code) delete u.codes[n];
        else u.codes = { ...u.codes, [n]: code };
        break;
      }
      case "asset":
        u.assets = u.assets.filter(
          (a) => a.name !== val("assetName") || a.day !== val("day"),
        );
        u.assets.push({
          name: val("assetName"),
          day: val("day"),
          value: num("value"),
        });
        break;
      case "health-options":
        saveHealth();
        break;
      case "owner-draw":
        u.ownerDraw = {
          day: state.today,
          free: Math.round(num("freeCash") * 100),
          buffer: Math.round(num("cashFloor") * 100),
          extra: Math.round(num("extraCost") * 100),
          rate: Math.round(num("drawRate") * 100),
        };
        break;
      case "tax":
        u.rate = num("rate");
        u.held = num("held");
        toast = "Prognose aktualisiert";
        break;
      case "bufferform":
        u.buffer = num("buffer");
        u.liquid = num("liquid");
        break;
      case "wishform": {
        const link = val("wishurl");
        if (link && !wishURL(link)) throw Error("Verwende einen gültigen Weblink.");
        const w = {
          ...u.wishes[wish],
          id: u.wishes[wish]?.id || crypto.randomUUID?.(),
          name: val("wishname"),
          price: val("price") ? num("price") : null,
          fee: num("fee"),
          due: future().indexOf(option("due")) + 1,
          url: link,
          note: val("wishnote"),
        };
        if (wish === -1) u.wishes.push(w);
        else u.wishes[wish] = w;
        page = "wishes";
        break;
      }
      case "schedule":
        u.mail = {
          monthly: checked("monthly"),
          annual: checked("annual"),
          origin: location.origin,
          weekly: checked("weekly"),
          insights: checked("mailInsights"),
          amounts: checked("amounts"),
          clock: val("clock"),
        };
        toast = "Zeitplan gespeichert.";
        break;
      case "oauth":
        location.href = (
          await api("connect/ai", {
            eligible: checked("eligible"),
            model: val("model"),
          })
        ).url;
        break;
      case "paper":
        documentsList = null;
        clearInvoiceDocumentCache();
        await api("connect/paper", {
          url: state.admin ? val("host") : state.connections.paperHost,
          token: val("token"),
        });
        await refresh();
        break;
      case "smtp":
        await api("connect/smtp", {
          host: val("server"),
          user: val("user"),
          sender: val("sender"),
          password: val("secret"),
        });
        await refresh();
        break;
      case "verify":
        await api("connect/verify", { address: val("address") });
        toast = "Code angefordert.";
        break;
      case "confirm":
        await api("connect/confirm", { code: val("code") });
        await refresh();
        break;
    }
  });
});
document.addEventListener("keydown", (e) => {
  if (page === "chat" && !e.isComposing) {
    if (e.key === "Escape") return returnToParent();
    if (e.target.id === "question" && e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendChat();
      return;
    }
  }
  if (page === "review" && ["ArrowRight", "ArrowLeft"].includes(e.key))
    run(() => go(e.key === "ArrowRight" ? "next" : "prev"));
});
let touch;
app.addEventListener(
  "touchstart",
  (e) => {
    touch = e.touches[0].clientX;
  },
  { passive: true },
);
app.addEventListener(
  "touchend",
  (e) => {
    const dx = e.changedTouches[0].clientX - touch;
    if (page === "review" && Math.abs(dx) > 55)
      run(() => go(dx < 0 ? "next" : "prev"));
  },
  { passive: true },
);
start().catch((e) => {
  app.innerHTML = block(
    "<h2>Start fehlgeschlagen</h2>" +
      noted(esc(e.message)) +
      '<a href="/">Erneut versuchen</a>',
  );
});
