// The conversation lives only in this tab. Each reply retains its own filters.
let discussion = "",
  conversation = [],
  chatDraft = "",
  chatAI = false,
  pendingReply = null;

function openChat(fromFilter = false) {
  if (!chatQuery || fromFilter)
    chatQuery = { ...(page === "filter" ? draft : query) };
  page = "chat";
}
function clearChat() {
  pendingReply?.abort();
  pendingReply = null;
  discussion = "";
  conversation = [];
  chatDraft = "";
  chatAI = false;
  chatQuery = { ...empty };
}
function context(q) {
  const t = totals(q);
  return `Zeitraum ${q.time}. ${t.rows.length} Positionen. Einnahmen ${eur(t.inc)}, Ausgaben ${eur(t.out)}, Saldo ${eur(t.net)}, Sparquote ${t.rate}. Monatswerte (${t.metric}): ${groupValues(
    { ...q, group: "Monat" },
  )
    .map(([m, n]) => m + " " + eur(n))
    .join(", ")}`;
}

function chatTurn(turn, i) {
  const { text, reply, error, ai, q } = turn;
  const actions =
    q && reply && times.includes(q.time)
      ? `<details class="turn-options"><summary>Details</summary><div class="turn-links">
 ${B("sources:" + i, "Buchungen", "link")}${B("edit:" + i, "Filter", "link")}${B("configure:" + i, "Als Widget speichern", "link")}</div></details>`
      : "";
  return `<article class="turn">
 ${text ? `<p class="question">${esc(text)}</p>` : ""}
 <div class="reply"><img src="/static/icon.svg" width="26" height="26" alt="${ai ? "ChatGPT" : "Cashloop"}">
 <div>${error ? `<p role="alert">${esc(error)}</p>${B("retry:" + i, "Frage bearbeiten", "link")}` : reply ? `<p>${esc(reply)}</p>` : '<p class="typing" role="status">Antwort wird erstellt …</p>'}
 ${actions}${turn.workflow ? B("automations", "Automatisierungen öffnen", "link") : ""}</div></div></article>`;
}
function chat() {
  const fresh = !conversation.length;
  const q = chatQuery;
  const scope = short(q);
  const controls = `<div class="chat-controls">
  <label class="chat-choice engine"><span aria-hidden="true">${chatAI ? "ChatGPT" : "Lokal"}</span><select id="chat-mode" aria-label="Antworten von">
    <option value="local">Lokal</option><option value="ai" ${chatAI ? "selected" : ""}>${state.connections.ai ? "ChatGPT" : "ChatGPT einrichten …"}</option>
  </select></label>
  <label class="chat-choice"><span aria-hidden="true">${esc(label(q.time))}</span><select id="chat-period" aria-label="Zeitraum im Chat">${times.map((t) => `<option value="${esc(t)}" ${t === q.time ? "selected" : ""}>${esc(label(t))}</option>`).join("")}</select></label>
  <button type="submit" class="send-chat" aria-label="Senden" ${pendingReply || !chatDraft.trim() ? "disabled" : ""}>${icon("send")}</button>
 </div>`;
  return `<div class="conversation ${fresh ? "fresh" : ""}">
 <div class="chat-top">
 <button type="button" class="back-chat" data-go="leave-chat" aria-label="Zurück">${icon("return")}<span>Zurück</span></button>
 <h1>Cashloop Chat</h1>
 <div class="chat-tools">${searchLauncher()}<button type="button" data-go="new-chat" aria-label="Neuer Chat" title="Neuer Chat">${icon("compose")}<span>Neuer Chat</span></button></div>
 </div>
 ${fresh ? '<div class="chat-welcome"><img src="/static/icon.svg" width="54" alt=""><h2>Was möchtest du wissen?</h2></div>' : `<div class="thread" role="log" aria-label="Unterhaltung">${conversation.map(chatTurn).join("")}</div>`}
 <div class="composer">
 ${scope ? `<button type="button" class="chat-scope" data-go="remove-scope" aria-label="Filter entfernen"><span>${esc(scope)}</span> <b aria-hidden="true">×</b></button>` : ""}
 ${chatAI && discussion ? B("insight-share", "Hinweis in die Frage kopieren", "link") : ""}
 <form id="ask"><textarea id="question" aria-label="Nachricht" rows="1" autocomplete="off" required maxlength="2500" placeholder="${chatAI ? "Frage an ChatGPT …" : "Wie viel habe ich ausgegeben?"}">${esc(chatDraft)}</textarea>${controls}</form>
 ${chatAI ? "<small>ChatGPT erhält deine Frage, die aktuellen Summen und bis zu drei vorherige ChatGPT-Dialoge.</small>" : ""}
 </div></div>`;
}
function sizeComposer() {
  const input = document.getElementById("question");
  if (!input) return;
  input.style.height = "auto";
  input.style.height = input.scrollHeight + "px";
  document.querySelector(".send-chat").disabled =
    !!pendingReply || !input.value.trim();
}
function chatViewport() {
  if (page !== "chat") return;
  const view = window.visualViewport;
  app.classList.toggle("short-chat", (view?.height ?? innerHeight) < 480);
  app.style.setProperty("--chat-height", (view?.height ?? innerHeight) + "px");
  app.style.setProperty("--chat-offset", (view?.offsetTop ?? 0) + "px");
}
window.visualViewport?.addEventListener("resize", chatViewport);
window.visualViewport?.addEventListener("scroll", chatViewport);
function mountChat(focus = false) {
  if (!state.connections.ai) chatAI = false;
  app.innerHTML = chat();
  chatViewport();
  sizeComposer();
  const log = app.querySelector(".thread");
  if (log) log.scrollTop = log.scrollHeight;
  if (focus || matchMedia("(pointer:fine)").matches)
    document.getElementById("question").focus({ preventScroll: true });
}

const monthNames =
  "januar februar märz april mai juni juli august september oktober november dezember".split(
    " ",
  );
function localQuery(text) {
  const v = text.toLocaleLowerCase("de-DE");
  const words = " " + v.replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
  const matchName = (values) => {
    let best = "";
    for (const name of values) {
      if (!name || name.length <= best.length) continue;
      const value = name
        .toLocaleLowerCase("de-DE")
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
      if (
        value &&
        (value.length > 2 || value === words.trim()) &&
        words.includes(" " + value + " ")
      )
        best = name;
    }
    return best;
  };
  const code = matchName(Object.values(u.codes));
  const bank = code ? "" : matchName(bankOptions(empty).slice(1));
  const contact = code
    ? ""
    : matchName(new Set(data.map((x) => contactName(x.p, u.contactNames))));
  const party = code ? "" : matchName(new Set(data.map((x) => x.p)));
  const byContact = contact && contact.length >= party.length;
  const category =
    code || contact || party || bank
      ? ""
      : matchName(new Set(data.map((x) => x.c)));
  const role = /lieferant/.test(v)
    ? "Lieferant"
    : /kunden?\b/.test(v)
      ? "Kunde"
      : /privat/.test(v)
        ? "Privat"
        : "";
  const all = /\b(alle|alles|insgesamt|gesamt)\b/.test(v);
  if (
    !code &&
    !bank &&
    !contact &&
    !party &&
    !category &&
    !role &&
    /\bbei\s+\S+/.test(v) &&
    !all
  )
    return null;
  const q =
    code || party || contact || bank || category || role || all
      ? { ...empty, time: chatQuery.time }
      : { ...chatQuery };
  if (bank) q.bank = bank;
  if (code) q.code = code;
  else if (byContact) q.contact = contact;
  else if (party) q.party = party;
  else if (category) q.category = category;
  else if (role) q.role = role;
  const year = v.match(/\b(?:19|20)\d\d\b/)?.[0];
  const m = monthNames.findIndex(
    (name, i) =>
      words.includes(" " + name + " ") ||
      words.includes(" " + months[i].toLowerCase() + " "),
  );
  const iso = v.match(/\b(?:19|20)\d\d-(?:0[1-9]|1[0-2])\b/)?.[0];
  const period =
    iso ||
    (m >= 0
      ? (year || q.time.slice(0, 4)) + "-" + String(m + 1).padStart(2, "0")
      : year ||
        (/letzte[snmr]? jahr/.test(v)
          ? String(+state.today.slice(0, 4) - 1)
          : /\bjahr\b/.test(v)
            ? state.today.slice(0, 4)
            : /letzte[snmr]? monat|vormonat/.test(v)
              ? shift(month(state.today), -1)
              : /diese[snmr]? monat|aktuelle[snmr]? monat/.test(v)
                ? month(state.today)
                : ""));
  if (period) q.time = period;
  const spending = /ausgaben?|ausgegeben|bezahlt|gekostet/.test(v);
  const income = /einnahmen?|eingenommen|verdient/.test(v);
  const summary =
    /saldo|bilanz|sparquote|überschuss|übrig|gespart|überblick/.test(v);
  const monthly = /nach monat|pro monat|monatlich/.test(v);
  if (spending || income || summary) {
    q.type =
      summary || spending === income
        ? "Alle"
        : spending
          ? "Ausgabe"
          : "Einnahme";
    q.measure = "Automatisch";
  }
  if (monthly) {
    q.group = "Monat";
    if (!period) q.time = q.time.slice(0, 4);
  }
  return code ||
    bank ||
    contact ||
    party ||
    category ||
    role ||
    all ||
    period ||
    spending ||
    income ||
    summary ||
    monthly
    ? q
    : null;
}
function localReply(q) {
  const t = totals(q);
  const subject = [label(q.time), short({ ...q, type: "Alle" })]
    .filter(Boolean)
    .join(" · ");
  if (!t.rows.length) return `${subject} – dafür finde ich keine Buchungen.`;
  const result =
    q.type === "Ausgabe" || (!t.inc && q.type === "Alle")
      ? `${eur(t.out)} ausgegeben`
      : q.type === "Einnahme" || !t.out
        ? `${eur(t.inc)} eingenommen`
        : `Einnahmen von ${eur(t.inc)} und Ausgaben von ${eur(t.out)}. Dein Saldo beträgt ${eur(t.net)}${t.inc ? ", deine Sparquote " + t.rate : ""}`;
  const detail =
    q.group === "Monat" && q.time.length === 4
      ? "\n\n" +
        t.metric +
        " nach Monat\n" +
        groupValues(q)
          .map(([m, n]) => label(m) + "  ·  " + eur(n))
          .join("\n")
      : "";
  return `${subject}\nDu hast ${result}.${detail}`;
}
function addLocalTurn(text, q) {
  conversation.push({ text, reply: localReply(q), q: { ...q } });
  if (times.includes(q.time)) chatQuery = q;
}
async function sendChat() {
  const text = chatDraft.trim();
  if (!text || pendingReply) return;
  chatDraft = "";
  if (
    !chatAI &&
    /automatisierung|laufhistorie|sync.status|synchronisierungsstatus/i.test(
      text,
    )
  ) {
    const turn = { text, workflow: true };
    conversation.push(turn);
    mountChat();
    try {
      const info = await api(
        "workflows",
        undefined,
        AbortSignal.timeout(10000),
      );
      const latest = new Map();
      for (const run of info.runs)
        if (!latest.has(run.kind)) latest.set(run.kind, run);
      turn.reply = latest.size
        ? [...latest.values()]
            .map((run) =>
              [
                workflowLabels[run.kind],
                workflowStates[run.status],
                run.message,
              ]
                .filter(Boolean)
                .join(" · "),
            )
            .join("\n")
        : "Es sind noch keine Automatisierungsläufe erfasst.";
    } catch {
      turn.error = "Die Laufhistorie ist gerade nicht erreichbar.";
    }
    if (page === "chat") mountChat(true);
    return;
  }
  if (!chatAI) {
    const q = localQuery(text);
    if (/\b(widget|startseite)\b/i.test(text)) {
      run(() => configure(q || chatQuery));
      return;
    }
    if (
      /einspar|sparen|sparpotenzial|auffällig|fällt.*auf|insights?|fixkosten|abos?|nachgeschossen|nachgelegt|beobachten|kostentreiber|warum.*übrig/i.test(
        text,
      )
    ) {
      const selection = q || { ...chatQuery };
      const turn = { text, q: selection };
      conversation.push(turn);
      mountChat();
      try {
        turn.reply = await insightAnswer(text, selection);
      } catch {
        turn.error = "Hinweise konnten nicht berechnet werden.";
      }
      if (page === "chat") mountChat(true);
      return;
    }
    if (q) addLocalTurn(text, q);
    else
      conversation.push({
        text,
        reply:
          "Ich habe die Frage lokal nicht erkannt. Frag mich zum Beispiel nach Ausgaben, einem Zahlungspartner oder einem Codewort.",
      });
    mountChat(true);
    return;
  }
  const controller = new AbortController();
  pendingReply = controller;
  const q = { ...chatQuery };
  // Only include earlier exchanges explicitly sent in ChatGPT mode, never local searches.
  const previousTurns = conversation
    .filter((t) => t.ai && t.reply)
    .slice(-3)
    .map(
      (t) =>
        `Frage (${t.q.time}): ${t.text.slice(0, 320)}\nAntwort: ${t.reply.slice(0, 480)}`,
    )
    .join("\n");
  const turn = { text, ai: true, q };
  conversation.push(turn);
  mountChat(true);
  try {
    const result = await api(
      "ask",
      {
        question: text,
        context: [
          context(q),
          previousTurns && "Bisheriger ChatGPT-Verlauf:\n" + previousTurns,
        ]
          .filter(Boolean)
          .join("\n"),
      },
      controller.signal,
    );
    if (!result.text) throw Error("Keine Antwort erhalten.");
    turn.reply = result.text;
  } catch (error) {
    turn.error = error.message;
  } finally {
    if (pendingReply === controller) {
      pendingReply = null;
      if (page === "chat") mountChat(document.activeElement?.id === "question");
    }
  }
}
