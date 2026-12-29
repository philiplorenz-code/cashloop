let lockedSetup = false,
  signup = false,
  first = false,
  profileKey = "";
const val = (id) => document.getElementById(id).value.trim(),
  num = (id) => Number(val(id)),
  checked = (id) => document.getElementById(id).checked;
const textfield = (id, title, type = "text", v = "") =>
  field(
    title,
    `<input type="${type}" id="${id}" required value="${esc(v)}" autocomplete="off">`,
  );
const check = (id, title, value = false) =>
  `<label class="row"><input type="checkbox" id="${id}" ${value ? "checked" : ""}>${title}</label>`;
function login() {
  const title = first
    ? "Cashloop einrichten"
    : signup
      ? "Konto anlegen"
      : "Willkommen zurück";
  const firstStep = first
    ? noted(
        lockedSetup
          ? "Die Buchungen sind vorbereitet. Lege dein Konto mit dem Einrichtungscode an."
          : "Das erste Konto verwaltet Einladungen und Verbindungen.",
      )
    : "";
  return `<div class="signin-layout">
    <div class="signin-intro">${logo}<div class="signin-mark" aria-hidden="true"></div>
      <p>Konten, Belege und Depot im Überblick.</p>
    </div>
    <section class="signin" aria-labelledby="page-title"><h1 id="page-title">${title}</h1>${firstStep}
      <form id="login">
        ${field("Benutzername", '<input id="name" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required minlength="2" maxlength="64">')}
        ${field("Passwort", `<input type="password" id="password" name="password" autocomplete="${signup ? "new-password" : "current-password"}" minlength="12" maxlength="256" required${signup ? ' aria-describedby="password-length"' : ""}>`)}
        ${signup ? '<small id="password-length">Mindestens 12 Zeichen</small>' : ""}
        ${signup && (!first || lockedSetup) ? field(first ? "Einmaliger Einrichtungscode" : "Einladungscode", '<input id="invite" name="invite" type="password" autocomplete="off" spellcheck="false" required>') : ""}
        ${actions(save(signup ? "Konto erstellen" : "Anmelden"), first ? "" : B("signup", signup ? "Zur Anmeldung" : "Einladung einlösen", "link"))}
      </form>
    </section>
  </div>`;
}

function salarySettings() {
  const selected = u.nextMonthSalary || [];
  const sources = [
    ...new Set([
      ...selected,
      ...data.map((x) => x.salarySource).filter(Boolean),
    ]),
  ];
  if (!sources.length) return "";
  return block(
    `<form id="salary"><h3>Gehalt im Folgemonat</h3>
    ${noted("Für ausgewählte Arbeitgeber zählt Lohn oder Gehalt ab dem 20. zum nächsten Monat. Der Buchungstag und die Kontostände bleiben erhalten.")}
    ${sources
      .sort()
      .map(
        (source) =>
          `<label class="row gap"><input type="checkbox" name="payer" value="${esc(source)}" ${selected.includes(source) ? "checked" : ""}>${esc(source)}</label>`,
      )
      .join("")}
    ${actions(save("Gehaltsregel speichern"))}</form>`,
  );
}
function profile() {
  const c = state.connections;
  return (
    head("Einstellungen", B("logout", "Abmelden")) +
    block(
      '<div class="spread wrap"><div><h2>Benachrichtigungen</h2><p class="hint">Push auf diesem Gerät verwalten.</p></div>' +
      quickLink("push", "Push einrichten" + icon("forward"), "shortcut-action") + "</div>",
      "gap",
    ) +
    grid(
      stack(
        c.cockpit ? block(
          `<h3>Tagescockpit</h3><p class="hint">Lesefreigabe für Tageszahlen und je nach Freigabe auch Vermögensverlauf, Artikelhonorare und regelmäßige Ausgaben.</p>
          ${actions(B("cockpit-revoke", "Tagescockpit trennen", "link"))}`,
        ) : "",
        c.mcpURL ? block(
          `<h3>Cashloop in ChatGPT</h3>
          <p class="hint">Füge in ChatGPT einen benutzerdefinierten MCP-Server mit OAuth hinzu. Melde dich auf der Freigabeseite mit deinem Cashloop-Konto an.</p>
          <div class="copy-field"><code id="mcp-server">${esc(c.mcpURL)}</code><button type="button" class="copy-value" data-copy="mcp-server">Adresse kopieren</button></div>
          ${actions(c.mcp ? B("mcp-revoke", "Alle ChatGPT-Zugriffe widerrufen", "link") : "")}
          <p role="status" id="copy-status"></p>`,
        ) : "",
        block(
          `<h2>${esc(state.name)}</h2>${noted(state.admin ? "Verwaltung" : "Mitglied")}${state.admin ? `<h3 class="gap">Benutzer</h3>${state.users.map(esc).join(", ")}${actions(B("access:invite", "Neu einladen"), B("access:revoke", "Widerrufen", "link"))}${noted("Ein gültiger Code für 24 Stunden. Neuer Code ersetzt den vorherigen.")}${profileKey ? "<pre>" + esc(profileKey) + "</pre>" : ""}` : ""}${actions(B("phone", "iPhone einrichten →", "link"))}`,
          "mini",
        ),
        salarySettings(),
        block("<h3>Bankzugang</h3>" + B("bunq", "bunq verwalten", "link")),
        block(
          `<h3 id="chatgpt-settings">ChatGPT</h3>${noted("Nur für zugelassene lokale Clients mit Abo-Freigabe. Cashloop übermittelt Fragen und die angezeigten Summen nur auf deine Anforderung. Kein API-Key, keine automatische Ersatzabrechnung.")}${c.local ? `<form id="oauth">${textfield("model", "Modell-ID deines Kontos", "text", "gpt-6.1-sol")}${check("eligible", "Meine Installation ist für die Abo-Nutzung freigegeben.")}${actions(save(c.ai ? "Erneut autorisieren" : "Mit ChatGPT verbinden"), c.ai ? B("off:ai", "Trennen", "link") : "")}</form>` : noted("Öffne Cashloop direkt am Server über 127.0.0.1, um ChatGPT zu verbinden.")}`,
        ),
      ),
      stack(
        block(
          `<h3>Paperless-ngx</h3>${c.paper ? B("off:paper", "Verbindung trennen", "link") : state.admin || c.paperHost ? `<form id="paper">${state.admin ? textfield("host", "Server (HTTPS)", "url", c.paperHost || "") : noted(esc(c.paperHost))}${textfield("token", "Persönlicher Token", "password")}${actions(save("Speichern"))}</form>` : noted("Der Admin muss zuerst den Server festlegen.")}`,
        ),
        block(
          `<h3>Rückblicke per E-Mail</h3>${state.admin ? `<details class="gap"><summary>SMTP · TLS auf Port 465</summary><form id="smtp">${textfield("server", "Host") + textfield("user", "SMTP-Nutzer") + textfield("sender", "Absender", "email") + textfield("secret", "SMTP-Passwort", "password")}${actions(save("Dienst speichern"))}</form></details>` : ""}${!c.smtp ? noted("Versanddienst noch nicht eingerichtet.") : c.verified ? `<form id="schedule">${noted(esc(c.verified) + " · Europe/Berlin")}${check("weekly", "Sonntags bei aktuellen Daten", u.mail.weekly)}${check("monthly", "Monatlich am Ersten", u.mail.monthly)}${check("annual", "Jährlich am 1. Januar", u.mail.annual)}${check("amounts", "Beträge anzeigen", u.mail.amounts)}${check("mailInsights", "Insights mit Beträgen und Namen per E-Mail erlauben", u.mail.insights)}${textfield("clock", "Uhrzeit", "time", u.mail.clock)}${actions(save("Zeitplan speichern"), B("off:mail", "Trennen", "link"))}</form>${c.deliveries.map((d) => pair(esc(d.period), esc(d.status))).join("")}` : `<form id="verify">${textfield("address", "Zieladresse", "email")}${actions(save("Bestätigungscode senden"))}</form><form id="confirm">${textfield("code", "E-Mail-Code")}${actions(save("Adresse prüfen"))}</form>`}${B("mail", "Mailvorschau →", "link gap")}`,
        ),
      ),
    )
  );
}
function phone() {
  const secure = location.protocol === "https:";
  const copy = (id, label) =>
    `<button type="button" class="copy-value" data-copy="${id}">${label}</button>`;
  const server = secure
    ? `<div class="copy-field"><code id="share-host">${esc(location.host)}</code>${copy("share-host", "Server kopieren")}</div>`
    : noted(
        "Öffne diese Seite auf dem iPhone über die HTTPS-Adresse im Heimnetz. Die lokale Adresse des Mac funktioniert auf dem iPhone nicht.",
      );
  const secret = profileKey
    ? `<div class="copy-field">
      ${copy("share-key", "Schlüssel kopieren")}
      <details><summary>Schlüssel anzeigen</summary><code id="share-key">${esc(profileKey)}</code></details>
    </div>${noted("Nur jetzt verfügbar. Lass diese Seite geöffnet, bis du den Schlüssel in der App oder im Kurzbefehl eingefügt hast.")}`
    : "";
  return (
    head("iPhone-Import", B("inbox", "Zum Eingang", "link")) +
    block(
      `<h2>An Cashloop senden</h2>
      <p class="gap">Teile Finanzguru-Exporte und Kassenzettel direkt mit Cashloop. Dein iPhone muss diesen Server über HTTPS erreichen.</p>
      <h3>1. Server übernehmen</h3>${server}
      <h3>2. Upload-Schlüssel bereitlegen</h3>
      <p>Der Schlüssel erlaubt nur Uploads. Ein neuer Schlüssel ersetzt den bisherigen auf allen Geräten.</p>
      ${secret}
      ${actions(!profileKey ? B("access:create", state.upload ? "Schlüssel ersetzen" : "Schlüssel erzeugen", "primary") : "", state.upload ? B("access:disable", "Schlüssel sperren", "link") : "")}
      <h3>3. Cashloop als App-Ziel</h3>
      <p>Melde dich in der Cashloop-App an. Öffne dort „Eingang → Import am iPhone“. Tippe auf „Teilen aktivieren“ oder füge deinen vorhandenen Schlüssel ein. Wähle anschließend im Teilen-Menü „Cashloop“. Der Import startet sofort.</p>
      ${noted("Die native iPhone-App mit Share Extension wird über Xcode installiert. Die Web-App allein hat kein App-Symbol im Teilen-Menü.")}
      <p>Teile Finanzguru-XLSX, Bonfotos, Screenshots oder einseitige PDF-Bons bis je 16 MiB. Unter „Mehr → Bearbeiten“ kannst du Cashloop als Favoriten hinzufügen.</p>
      <h3>Alternative ohne native App</h3>
      <p>Öffne die geladene Datei in „Kurzbefehle“. Trage im ersten Feld den Server mit Port und im zweiten den Schlüssel ein. Wechsle zum Kopieren zurück zu dieser Seite.</p>
      <a class="shortcut-download" href="/iphone.shortcut" download="An Cashloop senden.shortcut">Kurzbefehl laden ${icon("inbox")}</a>
      ${noted("Nur die leere Vorlage weitergeben. Der eingerichtete Kurzbefehl enthält deinen persönlichen Schlüssel.")}
      <p>Wähle ein einzelnes Bild oder eine XLSX-Datei bis 16 MiB. Tippe auf „Teilen“ und dann auf „An Cashloop senden“. Erlaube den Zugriff auf deinen Server und prüfe das Ergebnis im Eingang.</p>
      <details class="gap"><summary>Wenn der Upload nicht klappt</summary>
      <p>Öffne Cashloop in Safari. Prüfe WLAN und Zertifikat. Falls die Einrichtung keine Fragen angezeigt hat, trage die beiden Werte direkt in den ersten zwei Textaktionen ein. Beim Server „https://“ weglassen und beim Schlüssel „Bearer“ weglassen.</p>
      </details><p role="status" id="copy-status"></p>`,
      "phone-setup",
    )
  );
}
function reviewData() {
  const time = annual ? endMonth().slice(0, 4) : endMonth(),
    t = totals({ ...empty, time });
  const top = groupValues({ ...empty, time, type: "Ausgabe" }).sort(
    (a, b) => b[1] - a[1],
  )[0];
  return { time, t, top };
}
function replay() {
  const { time, t, top } = reviewData();
  const cards = [
    [
      "Dein Rückblick",
      label(time),
      t.rows.length + " Buchungen · Auswertung nach Datenstand",
    ],
    [
      "Sparquote",
      t.rate,
      eur(t.inc) + " Einnahmen und " + eur(t.out) + " Ausgaben.",
    ],
    [
      "Größte Ausgabenkategorie",
      top ? eur(top[1]) : "–",
      top ? esc(top[0]) : "Keine Ausgaben erfasst.",
    ],
    ["Saldo", eur(t.net), "Nach gebuchten Einnahmen und Ausgaben."],
  ];
  const [k, v, sub] = cards[slide];
  return (
    head(
      "Rückblick",
      `<div class="pillset">${B("month", "Monat", annual ? "" : "active")}${B("year", "Jahr", annual ? "active" : "")}</div>`,
    ) +
    `<section class="story hero">${motif("#ac98fa", slide)}<div class="track">${cards.map((_, i) => '<i class="' + (i <= slide ? "on" : "") + '"></i>').join("")}</div><div class="copy"><div class="eyebrow">${slide + 1} / 4 · ${k}</div><h2>${v}</h2><p>${sub}</p></div>${actions(slide ? B("prev", "← Zurück") : "", B(slide === 3 ? "deep" : "next", slide === 3 ? "Zur Analyse" : "Weiter →", "lime"))}</section>${insightSlot(time, "review")}${actions(B("mail", "Mailvorschau"), B("home", "Schließen", "link"))}`
  );
}
function mail() {
  const { time, t } = reviewData();
  return (
    head("Mailvorschau", B("profile", "Versand einstellen", "link")) +
    block(
      `<table><tr><td style="background:#28204b;color:#dcff77"><b>◎ cashloop　/　Rückblick</b></td></tr><tr><td>${time}<h2>Deine Zahlen im Blick.</h2><p>${u.mail.amounts && t.rows.length ? "Einnahmen " + eur(t.inc) + " · Ausgaben " + eur(t.out) + " · Saldo " + eur(t.net) : "Dein Rückblick ist bereit."}</p>${u.mail.insights && u.mail.amounts ? insightSlot(time, "preview") : ""}${actions(B("back", "Rückblick öffnen →", "primary"))}</td></tr></table>`,
      "mail",
    )
  );
}
