// The single-use display of the subscription address stays in this DOM only.
function calendarTools() {
  const c = state.calendar;
  if (!c) return "";
  const next = c.tax
    ? c.dates
        .filter((x) => x.day >= state.today && x.cents !== 0)
        .sort((a, b) => a.day.localeCompare(b.day))[0]
    : null;
  const open = calendarState.tools;
  const years = [...new Set(c.dates.map((x) => x.key.slice(0, 4)))];
  const year =
    calendarState.year || next?.day.slice(0, 4) || state.today.slice(0, 4);
  const toggle = (id, title, checked) =>
    `<label class="cal-option"><input id="cal-${id}" type="checkbox" ${checked ? "checked" : ""}>${title}</label>`;
  return `<div class="cal-tools">
 <div class="cal-actions">
 <button type="button" data-cal="tax" aria-expanded="${open === "tax"}" aria-controls="cal-tax-panel">Steuertermine</button>
 <button type="button" data-cal="feed" aria-expanded="${open === "feed"}" aria-controls="cal-feed-panel">Apple Kalender${c.active ? " · aktiv" : ""}</button>
 ${next && !calendarState.scope ? B("calendar-jump:" + next.day, "ESt · " + contactDay(next.day) + " · " + (next.cents == null ? "Bescheid prüfen" : flowMoney(next.cents)), "link") : ""}
 </div>
 <section class="card" id="cal-tax-panel" ${open === "tax" ? "" : "hidden"}>
 <form id="cal-tax-form">
 <div class="spread"><h2>Einkommensteuer</h2><select aria-label="Steuerjahr" id="cal-year">${years.map((y) => `<option ${y === year ? "selected" : ""}>${y}</option>`).join("")}</select></div>
 ${toggle("enabled", "Quartalstermine im Kalender und im Abo anzeigen", c.tax)}
 ${toggle("corpus", "Fronleichnam am Ort des Finanzamts berücksichtigen (z. B. Baden-Württemberg)", c.corpusChristi)}
 <p class="hint">Übernimm die Vorauszahlungen aus dem Bescheid. Leer bedeutet „prüfen“. Bei 0 € entfällt der Termin. Die Übersicht gilt für alle Konten zusammen. Die Termine ändern weder Kontostand noch Prognose.</p>
 ${years
   .map(
     (y) =>
       `<div class="cal-quarters" data-cal-year="${y}" ${y === year ? "" : "hidden"}>${c.dates
         .filter((x) => x.key.startsWith(y))
         .map(
           (d) => `<div class="cal-quarter" data-quarter="${d.key}">
 <b>${d.key.slice(-2)} · ${contactDay(d.standard)}</b>
 <label>Betrag in €<input inputmode="decimal" type="number" step="0.01" min="0" max="10000000000" placeholder="Prüfen" value="${d.cents == null ? "" : (d.cents / 100).toFixed(2)}"></label>
 <details ${c.quarters?.[d.key]?.day ? "open" : ""}><summary>Abweichender Termin</summary><label>Datum laut Bescheid<input type="date" min="${y}-01-01" max="${y}-12-31" value="${c.quarters?.[d.key]?.day || ""}"></label></details>
 </div>`,
         )
         .join("")}</div>`,
   )
   .join("")}
 ${actions(save("Steuertermine speichern"))}
 </form></section>
 <section class="card" id="cal-feed-panel" ${open === "feed" ? "" : "hidden"}>
 <h2>Apple Kalender abonnieren</h2>
 <p class="hint">Alle Konten · vorgemerkte Zahlungen, geschätztes Gehalt und Daueraufträge für 30 Tage sowie aktivierte Steuertermine. Kontonamen, Empfänger und Verwendungszwecke bleiben in Cashloop.</p>
 <form id="cal-feed-form">
 ${toggle("amounts", "Beträge im Abo anzeigen", c.amounts)}
 ${toggle("history", "Gebuchte Zahlungen der letzten 30 Tage einbeziehen", c.history)}
 <p class="hint">Jeder mit dem Link kann diese Termine lesen. Halte den Link privat. Änderungen übernimmt Apple beim nächsten Abruf.</p>
 ${actions(save(c.active ? "Abo aktualisieren" : "Privaten Link erstellen"), c.active ? '<button type="button" data-cal="issue">Link ersetzen</button><button type="button" data-cal="revoke">Link widerrufen</button>' : "")}
 </form>
 <div id="cal-link"></div>
 <details><summary>Einrichtung auf iPhone und Mac</summary>
 <p>iPhone · Kalender → Kalender → Hinzufügen → Kalenderabonnement hinzufügen. Kopiere den HTTPS-Link hier, füge ihn dort ein und wähle iCloud als Account.</p>
 <p>Mac · Kalender → Ablage → Neues Kalenderabonnement. Bei iCloud genügt ein Abo für alle Geräte. Die Aktualisierung steuert Apple.</p>
 <p>Der Link erscheint einmal. Ein neuer Link beendet das bisherige Abo in Cashloop. Entferne den alten Kalender auch auf deinem Gerät.</p></details>
 </section></div>`;
}

function calendarOptionsFromForm(form) {
  const { tax, corpusChristi, quarters, amounts, history } = state.calendar;
  const options = {
    tax,
    corpusChristi,
    quarters: { ...quarters },
    amounts,
    history,
  };
  if (form.id === "cal-tax-form") {
    options.tax = form.querySelector("#cal-enabled").checked;
    options.corpusChristi = form.querySelector("#cal-corpus").checked;
    for (const node of form.querySelectorAll("[data-quarter]")) {
      const field = node.querySelector('input[type="number"]'),
        day = node.querySelector('input[type="date"]').value;
      const key = node.dataset.quarter;
      if (!field.value && !day) {
        delete options.quarters[key];
        continue;
      }
      options.quarters[key] = {
        day,
        cents:
          field.value === "" ? null : Math.round(field.valueAsNumber * 100),
      };
    }
  } else {
    options.amounts = form.querySelector("#cal-amounts").checked;
    options.history = form.querySelector("#cal-history").checked;
  }
  return options;
}

async function changeCalendar(action, form) {
  const panel = document.querySelector(".cal-tools");
  if (!panel || panel.getAttribute("aria-busy") === "true") return;
  if (
    (action === "revoke" || (action === "issue" && state.calendar.active)) &&
    !confirm("Der bisherige Link wird sofort ungültig. Fortfahren?")
  )
    return;
  panel.setAttribute("aria-busy", "true");
  const current = state;
  try {
    const result = await api("calendar/" + action, {
      rev: current.calendar.rev,
      options: form ? calendarOptionsFromForm(form) : undefined,
    });
    if (state !== current || !panel.isConnected) return;
    state.calendar = result.calendar;
    const tax = form?.id === "cal-tax-form";
    const oldLink = panel.querySelector("#cal-url")?.value;
    calendarState.tools = tax ? "tax" : "feed";
    render();
    const target = document.getElementById(
      tax ? "cal-tax-panel" : "cal-feed-panel",
    );
    const url = result.url || (result.calendar.active ? oldLink : "");
    if (url) {
      const link = document.getElementById("cal-link");
      link.innerHTML = `<label>Persönlicher Abo-Link<input id="cal-url" readonly autocomplete="off"></label>
   <div class="row wrap gap"><button type="button" data-cal="copy">Link kopieren</button><span role="status" id="cal-copied"></span></div>`;
      link.querySelector("input").value = url;
      link.nextElementSibling.open = true;
    }
    target.insertAdjacentHTML(
      "afterbegin",
      `<p role="status" class="cal-saved">${result.url ? "Link erstellt. Jetzt kopieren und in Apple Kalender abonnieren." : action === "revoke" ? "Link widerrufen." : "Gespeichert."}</p>`,
    );
  } catch (e) {
    panel.querySelector('[role="alert"]')?.remove();
    panel.insertAdjacentHTML(
      "afterbegin",
      `<p role="alert">${esc(e.message)}</p>`,
    );
  } finally {
    panel.removeAttribute("aria-busy");
  }
}

app.addEventListener("change", (e) => {
  if (e.target.id !== "cal-year") return;
  calendarState.year = e.target.value;
  for (const node of app.querySelectorAll("[data-cal-year]"))
    node.hidden = node.dataset.calYear !== calendarState.year;
});
app.addEventListener("click", async (e) => {
  const button = e.target.closest("[data-cal]");
  if (!button) return;
  const action = button.dataset.cal;
  if (action === "copy") {
    const input = document.getElementById("cal-url"),
      status = document.getElementById("cal-copied");
    try {
      await navigator.clipboard.writeText(input.value);
      status.textContent = "Link kopiert.";
    } catch {
      input.select();
      status.textContent = "Markierten Link manuell kopieren.";
    }
  } else if (action === "tax" || action === "feed") {
    const tools = button.closest(".cal-tools");
    calendarState.tools = calendarState.tools === action ? "" : action;
    for (const b of tools.querySelectorAll("[aria-controls]")) {
      const show = b.dataset.cal === calendarState.tools;
      b.setAttribute("aria-expanded", String(show));
      document.getElementById(b.getAttribute("aria-controls")).hidden = !show;
    }
  } else changeCalendar(action);
});
