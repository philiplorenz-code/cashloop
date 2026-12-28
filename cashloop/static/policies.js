const policyKinds = {
  bu: "Berufsunfähigkeit",
  pension: "Altersvorsorge",
  fund: "Sparfonds",
  other: "Weitere Versicherung",
};
const policyLabels = {
  start: "Versicherungsbeginn",
  end: "Schutz für neue Fälle bis",
  until: "BU-Leistung bis",
  retirement: "Rentenbeginn",
  asof: "Stand der Angaben",
  bu: "BU-Rente pro Monat",
  pension: "Garantierte Monatsrente",
  projected: "Prognose pro Monat",
  capital: "Garantierte Kapitaloption",
  balance: "Fondswert",
  saving: "Sparrate pro Monat nach Kosten",
  surrender: "Rückkaufswert",
  premium: "Beitrag pro Monat",
  terms: "Vertragsbedingung",
};
const policyDates = ["start", "end", "until", "retirement", "asof"];
let policyDraft = null,
  policyCode = "";
function clearPolicy() {
  policyDraft = null;
  policyCode = "";
}
function policies() {
  return (
    head(
      "Vorsorge",
      policyDraft
        ? B("policy-list", "Alle Verträge")
        : B("policy-new", icon("add") + " Vertrag anlegen", "primary"),
    ) +
    '<div class="policies" id="policy-panel">' +
    (policyDraft ? policyEditor() : noted("Verträge werden geladen …")) +
    "</div>"
  );
}
const policyEuro = (n) => eur(Math.round(n * 100) / 100);
function buState(p, day) {
  const v = p.values;
  if (!p.confirmed) return "Werte prüfen";
  if (v.start && v.start > day) return "Schutz beginnt später";
  if ((v.end && v.end < day) || (v.until && v.until < day))
    return "Laufzeit beendet";
  if (!v.bu || !v.start || !v.end) return "Rente oder Schutzzeit fehlt";
  return "";
}
function policyScenario(items, day, need, months) {
  const all = items.filter((p) => p.kind === "bu" || p.values.bu);
  const active = all.filter((p) => !buState(p, day));
  const amount =
    sum(active.map((p) => Math.round(Number(p.values.bu) * 100))) / 100;
  const missing = all.length - active.length;
  return {
    amount,
    active,
    missing,
    gap: Math.max(0, need - amount),
    bridge: months * need,
  };
}
function fundValue(balance, saving, years, rate) {
  const factor = Math.pow(1 + rate / 100, 1 / 12);
  for (let m = 0; m < years * 12; m++) balance = balance * factor + saving;
  return balance;
}
function drawPolicyScenarios(items, root) {
  const get = (k) => root.querySelector("#policy-" + k);
  const day = get("when").value,
    need = get("need").valueAsNumber || 0,
    months = get("delay").valueAsNumber || 0;
  if (
    [...root.querySelectorAll("input")].some(
      (input) => !input.validity.valid,
    ) ||
    !day
  ) {
    get("outcome").textContent = "Eingaben prüfen.";
    get("future").textContent = "Eingaben prüfen.";
    return;
  }
  const result = policyScenario(items, day, need, months);
  const { amount, active, missing, gap, bridge } = result;
  get("outcome").innerHTML =
    (active.length
      ? kpi(
          "Bei anerkannter Berufsunfähigkeit",
          policyEuro(amount),
          "Vertragliche Monatsrente vor Abzügen · " +
            active.length +
            " berücksichtigt",
        ) +
        (need
          ? '<progress max="' +
            need +
            '" value="' +
            Math.min(need, amount) +
            '" aria-label="Anteil am Bedarf"></progress>' +
            pair("Monatliche Lücke vor Abzügen", policyEuro(gap)) +
            (months
              ? pair("Bedarf bis zur ersten Zahlung", policyEuro(bridge))
              : "")
          : "")
      : noted(
          "Für diesen Tag fehlt eine bestätigte BU-Rente mit passendem Schutzzeitraum.",
        )) +
    (missing
      ? noted(
          missing +
            " BU-Verträge nicht berücksichtigt. Details stehen in der Vertragsliste.",
        )
      : "") +
    active
      .map((p) =>
        pair(
          esc(p.name) +
            "<small>" +
            (p.values.until
              ? "Leistungsende " + contactDay(p.values.until)
              : "Leistungsende ungeklärt") +
            "</small>",
          policyEuro(+p.values.bu),
        ),
      )
      .join("");
  const years = get("years").valueAsNumber,
    rate = get("return").valueAsNumber;
  const listed = items.filter((p) => p.confirmed);
  const pensions = listed.filter(
    (p) => p.values.pension || p.values.projected || p.values.capital,
  );
  const funds = listed.filter((p) => p.values.balance);
  get("future").innerHTML =
    pensions
      .map(
        ({ name, values: v }) =>
          "<h3>" +
          esc(name) +
          "</h3>" +
          noted(
            v.retirement
              ? "Rentenbeginn " + contactDay(v.retirement)
              : "Rentenbeginn ungeklärt",
          ) +
          (v.pension
            ? pair("Garantiert pro Monat", policyEuro(+v.pension))
            : "") +
          (v.projected
            ? pair("Prognose pro Monat", policyEuro(+v.projected))
            : "") +
          (v.capital
            ? pair("Kapitaloption separat", policyEuro(+v.capital))
            : ""),
      )
      .join("") +
    funds
      .map(
        ({ name, values: v }) =>
          "<h3>" +
          esc(name) +
          "</h3>" +
          pair(
            "Fondswert" +
              (v.asof ? " am " + contactDay(v.asof) : " · Stand fehlt"),
            policyEuro(+v.balance),
          ) +
          (v.saving
            ? pair(
                "Nach " + years + " Jahren",
                policyEuro(fundValue(+v.balance, +v.saving, years, rate)),
              )
            : noted("Sparrate fehlt. Bei einem ruhenden Fonds 0 € eintragen.")),
      )
      .join("") +
    (!pensions.length && !funds.length
      ? noted("Hier erscheinen bestätigte Renten und Fondsstände.")
      : "");
}
async function mountPolicies() {
  if (policyDraft) {
    const form = document.getElementById("policy-editor");
    policyVisibleFields(form);
    form.addEventListener("input", () => (form.dataset.changed = "true"));
    form.addEventListener("change", () => {
      form.dataset.changed = "true";
      policyVisibleFields(form);
    });
    return;
  }
  const root = document.getElementById("policy-panel");
  try {
    const { items, uid } = await api("policies");
    if (!root.isConnected || uid !== state.uid) return;
    const intro =
      state.name === "demo"
        ? noted("Geteiltes Demo-Konto. Bitte nur fiktive Dokumente verwenden.")
        : "";
    if (!items.length) {
      root.innerHTML =
        intro +
        block(
          "<h2>Was zahlt meine Versicherung?</h2>" +
            noted(
              "Lege je Vertrag eine Akte an. Füge Police, Nachträge und die aktuelle Standmitteilung zusammen. Du kannst Werte direkt eintragen oder ChatGPT die Unterlagen prüfen lassen.",
            ) +
            '<ol class="policy-steps"><li><strong>Berufsunfähigkeit</strong><small>Monatsrente und Lücke zum Bedarf am gewählten Tag</small></li><li><strong>Ruhestand</strong><small>Garantierte Rente, Prognose und Kapitalwahlrecht</small></li><li><strong>Sparfonds</strong><small>Was aus deinem Guthaben und der Sparrate werden könnte</small></li></ol>' +
            actions(B("policy-new", "Ersten Vertrag anlegen", "primary")),
        );
      return;
    }
    const list = items
      .map((p) => {
        const v = p.values;
        const status =
          p.kind === "bu" || v.bu
            ? buState(p, state.today)
            : p.confirmed
              ? ""
              : "Werte prüfen";
        return (
          '<button class="policy-row" data-go="policy-open:' +
          esc(p.id) +
          '"><span><strong>' +
          esc(p.name) +
          "</strong><small>" +
          esc(policyKinds[p.kind]) +
          (v.asof ? " · Stand " + contactDay(v.asof) : "") +
          "</small></span><span>" +
          esc(
            !p.confirmed && p.analysis
              ? "KI-Vorschlag prüfen"
              : status || "Bestätigt",
          ) +
          "</span>" +
          icon("forward") +
          "</button>"
        );
      })
      .join("");
    root.innerHTML =
      intro +
      block("<h2>Meine Verträge</h2>" + list) +
      grid(
        block(
          "<h2>Was wäre, wenn ich berufsunfähig werde?</h2>" +
            field(
              "Eintritt am",
              '<input required type="date" id="policy-when" value="' +
                state.today +
                '">',
            ) +
            '<div class="policy-fields">' +
            field(
              "Bedarf pro Monat in €",
              '<input id="policy-need" type="number" inputmode="decimal" min="0" max="10000000" step=".01" placeholder="Optional">',
            ) +
            numeric("policy-delay", "Monate ohne Leistung", 0, 120) +
            '</div><div class="policy-result" id="policy-outcome" aria-live="polite"></div>' +
            noted(
              "Modell für einen neuen Fall bei voller Anerkennung. Prüfe Karenzzeit, Ausschlüsse und mögliche Anrechnung weiterer Verträge. Die Überbrückung unterstellt keine anderen Einnahmen. Steuern und Sozialabgaben sind offen.",
            ),
        ),
        block(
          '<h2>Rente und Sparfonds</h2><div class="policy-fields">' +
            numeric("policy-years", "Sparjahre", 10, 70, 1, 1) +
            numeric(
              "policy-return",
              "Nettorendite pro Jahr in %",
              0,
              30,
              0.1,
              -30,
            ) +
            '</div><div id="policy-future" class="policy-result" aria-live="polite"></div>' +
            noted(
              "Die Annahmen gelten nur für Fonds. Monatliche Einzahlung am Monatsende ab dem angegebenen Wertstand. Rendite nach Kosten, vor Steuern und Inflation. Kapitaloption und Rente werden getrennt gezeigt.",
            ),
        ),
      );
    root.addEventListener("input", () => drawPolicyScenarios(items, root));
    drawPolicyScenarios(items, root);
  } catch (e) {
    if (root.isConnected) root.textContent = e.message;
  }
}
function policyReview(p) {
  if (!p.analysis) return "";
  return block(
    '<h2>Prüfbericht von ChatGPT</h2><p class="policy-review">' +
      esc(p.analysis.review) +
      "</p>" +
      noted(
        "Vergleiche die Interpretation mit der Originalseite. Cashloop prüft den Wortlaut im erkannten Text. Die Bedeutung musst du selbst bestätigen.",
      ) +
      p.analysis.findings
        .map(
          (f, i) =>
            '<div class="policy-finding"><strong>' +
            esc(policyLabels[f.field]) +
            (f.value
              ? " · " +
                (policyDates.includes(f.field)
                  ? contactDay(f.value)
                  : policyEuro(+f.value))
              : "") +
            "</strong><p>" +
            esc(f.note) +
            "</p><blockquote>" +
            esc(f.quote) +
            "</blockquote><small>" +
            esc(p.docs[f.doc - 1].name) +
            " · Seite " +
            f.page +
            "</small>" +
            (f.value
              ? B("policy-apply:" + i, "Wert ins Formular übernehmen", "link")
              : "") +
            "</div>",
        )
        .join(""),
    "gap",
  );
}
function policyEditor() {
  const p = policyDraft;
  const fields = Object.entries(policyLabels)
    .filter(([k]) => k !== "terms")
    .map(([k, label]) => {
      const date = policyDates.includes(k);
      return (
        '<div data-policy-field="' +
        k +
        '">' +
        field(
          label + (date ? "" : " in €"),
          '<input name="' +
            k +
            '" ' +
            (date
              ? 'type="date"'
              : 'type="number" min="0" max="1000000000" step="0.01" inputmode="decimal"') +
            ' value="' +
            esc(p.values[k] || "") +
            '">',
        ) +
        "</div>"
      );
    })
    .join("");
  const docs = (p.docs || [])
    .map(
      (d, i) =>
        "<details><summary>" +
        esc(d.name) +
        " · " +
        d.pages.length +
        " S.</summary>" +
        (d.scanned?.length
          ? noted(
              "Texterkennung auf Seite " +
                d.scanned.join(", ") +
                ". Zahlen besonders prüfen.",
            )
          : "") +
        d.pages
          .map(
            (s, j) =>
              "<h4>Seite " +
              (j + 1) +
              "</h4><pre>" +
              esc(s || "Kein Text erkannt") +
              "</pre>",
          )
          .join("") +
        B("policy-remove:" + i, "Dokument entfernen", "link") +
        "</details>",
    )
    .join("");
  const ai =
    p.id && docs
      ? block(
          "<h2>Vertrag prüfen lassen</h2>" +
            noted(
              "Mit deiner Freigabe erhält ChatGPT den ausgelesenen Text aller gespeicherten Dokumente dieses Vertrags. Prüfe vorher persönliche Angaben. Eine neue Analyse pausiert die Simulation bis zur Bestätigung.",
            ) +
            (state.connections.ai
              ? actions(
                  B("policy-analyze", "Mit ChatGPT analysieren", "primary"),
                )
              : "") +
            (policyCode
              ? '<label>In ChatGPT mit verbundenem Cashloop einfügen<textarea readonly rows="4">Prüfe meinen Vertrag über vorsorge_lesen mit Code ' +
                esc(policyCode) +
                ". Lies alle Teile und speichere den Prüfbericht über vorsorge_vorschlagen.</textarea></label>" +
                actions(
                  B("policy-refresh", "Ergebnis laden", "primary"),
                  B("policy-revoke", "Freigabe beenden", "link"),
                )
              : actions(
                  B("policy-share", "Für ChatGPT freigeben · 15 Min."),
                  B("policy-refresh", "Ergebnis laden", "link"),
                  B("policy-revoke", "Freigabe beenden", "link"),
                )) +
            noted(
              "Für die Freigabe Cashloop in ChatGPT per MCP verbinden. Danach den Auftrag kopieren und hier das Ergebnis laden.",
            ) +
            B("profile", "Verbindung einrichten", "link"),
          "gap",
        )
      : "";
  return (
    (state.name === "demo"
      ? noted("Geteiltes Demo-Konto. Bitte nur fiktive Dokumente verwenden.")
      : "") +
    '<form id="policy-editor">' +
    block(
      '<div class="policy-fields">' +
        input("policyName", "Vertragsname", p.name) +
        field(
          "Art",
          '<select name="kind">' +
            Object.entries(policyKinds)
              .map(
                ([k, t]) =>
                  '<option value="' +
                  k +
                  '" ' +
                  (p.kind === k ? "selected" : "") +
                  ">" +
                  t +
                  "</option>",
              )
              .join("") +
            "</select>",
        ) +
        "</div><h2>Unterlagen</h2>" +
        docs +
        field(
          "PDF, Foto oder TXT · bis 16 MB je Datei",
          '<input type="file" multiple name="files" accept=".pdf,.txt,image/*">',
        ) +
        noted(
          "Cashloop speichert den erkannten Text verschlüsselt. Bewahre die Originale auf. Neue Dokumente ersetzen den bisherigen Prüfbericht beim Speichern.",
        ) +
        actions(save("Vertrag speichern")) +
        '<div role="status" id="policy-status"></div>',
    ) +
    ai +
    policyReview(p) +
    block(
      "<h2>Vertragswerte</h2>" +
        noted(
          "Unbekannte Werte leer lassen. Trage 0 nur ein, wenn der Wert tatsächlich null ist.",
        ) +
        '<div class="policy-fields">' +
        fields +
        "</div>" +
        field(
          "Bedingungen, Ausschlüsse und offene Fragen",
          '<textarea rows="4" name="notes" maxlength="2400">' +
            esc(p.notes) +
            "</textarea>",
        ) +
        '<label class="row"><input type="checkbox" name="confirmed" ' +
        (p.confirmed ? "checked" : "") +
        ">Ich habe die Werte geprüft und möchte sie in den Szenarien verwenden.</label>" +
        actions(
          '<button type="submit" class="primary" value="finish">Speichern und auswerten</button>',
          B("policy-list", "Abbrechen", "link"),
          p.id ? B("policy-delete", "Vertrag löschen", "link") : "",
        ),
      "gap",
    ) +
    "</form>"
  );
}
function policyVisibleFields(form) {
  const kind = form.elements.kind.value;
  const byKind = {
    bu: ["start", "end", "until", "bu"],
    fund: ["balance", "saving"],
    pension: [
      "retirement",
      "pension",
      "projected",
      "capital",
      "balance",
      "saving",
      "surrender",
    ],
    other: [],
  };
  for (const el of form.querySelectorAll("[data-policy-field]")) {
    const key = el.dataset.policyField;
    el.hidden = !(
      ["premium", "asof", ...byKind[kind]].includes(key) ||
      form.elements[key].value ||
      policyDraft.analysis?.findings.some((f) => f.field === key)
    );
  }
}
async function policyOpen(id) {
  const r = await api("policies?id=" + encodeURIComponent(id));
  if (r.uid !== state.uid) throw Error("Profil gewechselt.");
  policyDraft = r.policy;
  policyCode = "";
}
function policyClick(button) {
  const [action, arg] = button.dataset.go.split(":");
  const form = document.getElementById("policy-editor");
  if (action === "policy-apply") {
    const f = policyDraft.analysis.findings[Number(arg)],
      target = form.elements[f.field];
    target.value = f.value;
    form.elements.confirmed.checked = false;
    form.dataset.changed = "true";
    target.focus();
    return;
  }
  if (action === "policy-remove") {
    if (
      !confirm(
        "Dokument beim nächsten Speichern entfernen und bisherigen Prüfbericht zurücksetzen?",
      )
    )
      return;
    button.closest("details").hidden = true;
    button.closest("details").dataset.remove = arg;
    form.elements.confirmed.checked = false;
    form.dataset.changed = "true";
    return;
  }
  if (
    form?.dataset.changed &&
    !["policy-delete", "policy-list"].includes(action)
  ) {
    toast = "";
    form.querySelector("#policy-status").textContent =
      "Bitte zuerst deine Änderungen speichern.";
    form.querySelector("#policy-status").scrollIntoView();
    return;
  }
  if (
    action === "policy-list" &&
    form?.dataset.changed &&
    !confirm("Ungespeicherte Änderungen verwerfen?")
  )
    return;
  if (
    action === "policy-delete" &&
    !confirm("Vertrag, Dokumenttexte und Prüfbericht endgültig löschen?")
  )
    return;
  if (
    ["policy-share", "policy-analyze"].includes(action) &&
    !confirm(
      "Alle gespeicherten Dokumenttexte dieses Vertrags für ChatGPT freigeben?",
    )
  )
    return;
  run(async () => {
    const p = policyDraft;
    if (action === "policy-new") {
      policyDraft = { name: "", kind: "bu", docs: [], values: {}, notes: "" };
      policyCode = "";
    } else if (action === "policy-list") clearPolicy();
    else if (action === "policy-open") await policyOpen(arg);
    else if (action === "policy-refresh") await policyOpen(p.id);
    else {
      const method = action.slice(7);

      const res = await api("policies/" + method, {
        policy: { id: p.id, rev: p.rev },
      });
      if (method === "delete") clearPolicy();
      if (method === "analyze") policyDraft = res.policy;
      policyCode = res.code || "";
      if (method === "revoke") toast = "Freigabe beendet.";
    }
    window.scrollTo(0, 0);
  });
}
async function savePolicy(form, finish) {
  const p = policyDraft;
  const files = [...form.elements.files.files],
    docs = (p.docs || []).filter(
      (d, i) => !form.querySelector('[data-remove="' + i + '"]'),
    );
  const status = form.querySelector("#policy-status");
  if (files.length + docs.length > 20)
    throw Error("Bis zu 20 Dokumente pro Vertrag.");
  for (const file of files) {
    if (file.size > 16777216) throw Error("Datei größer als 16 MB.");
    status.textContent = "Lese " + file.name + " …";
    const res = await api("policies/read", file).catch((err) => {
      status.textContent = "";
      throw err;
    });
    docs.push({ name: file.name, ...res });
    if (new Blob([JSON.stringify(docs)]).size > 700000)
      throw Error("Zu viel Text. Bitte die wichtigsten Unterlagen auswählen.");
  }
  const values = {};
  for (const k of Object.keys(policyLabels)) {
    if (k !== "terms" && form.elements[k].value)
      values[k] = form.elements[k].value;
  }
  const body = {
    id: p.id,
    rev: p.rev,
    name: form.elements.policyName.value.trim(),
    kind: form.elements.kind.value,
    docs,
    values,
    notes: form.elements.notes.value,
    confirmed: form.elements.confirmed.checked,
  };
  const saved = await api("policies/save", { policy: body });
  policyCode = "";
  policyDraft = saved.policy;
  toast = policyDraft.confirmed
    ? "Vertragswerte bestätigt."
    : "Gespeichert. Prüfe die Vertragswerte vor der Simulation.";
  if (finish && policyDraft.confirmed) clearPolicy();
  window.scrollTo(0, 0);
}
