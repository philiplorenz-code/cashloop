let calendarState = { day: "", scope: "", mode: "" };

const calendarLongDate = new Intl.DateTimeFormat("de-DE", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const calendarShortDate = new Intl.DateTimeFormat("de-DE", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
function calendarDate(day, full = false) {
  return (full ? calendarLongDate : calendarShortDate).format(new Date(day));
}
function calendarDay() {
  return calendarState.day || state.today;
}
function restoreCalendarButton(action) {
  app.querySelector(`[data-go="${CSS.escape(action)}"]`)?.focus({ preventScroll: true });
}
function calendarFilter(value) {
  const filter = { ...empty };
  const prefix = value.indexOf(":");
  const key = { bank: "bank", tag: "accountTag", acct: "account" }[value.slice(0, prefix)];
  if (key) filter[key] = value.slice(prefix + 1);
  return filter;
}
function calendarPicker() {
  const banks = new Map();
  for (const x of accountIndex.values()) {
    if (!banks.has(x.bank)) banks.set(x.bank, []);
    banks.get(x.bank).push(x);
  }
  const option = (value, name) =>
    `<option value="${esc(value)}" ${calendarState.scope === value ? "selected" : ""}>${esc(name)}</option>`;
  const group = (name, choices) =>
    choices.length ? `<optgroup label="${esc(name)}">${choices.join("")}</optgroup>` : "";
  const sort = (a, b) => a.localeCompare(b, "de");
  return `<select id="calendar-scope" aria-label="Bank, Kontogruppe oder Konto">
    ${option("", "Alle Konten")}
    ${group("Banken", [...banks.keys()].sort(sort).map((b) => option("bank:" + b, b)))}
    ${group("Kontogruppen", accountTags().map((tag) => option("tag:" + tag, tag)))}
    ${[...banks].sort(([a], [b]) => sort(a, b)).map(([bank, list]) =>
      group(
        "Konten · " + bank,
        list.sort((a, b) => sort(accountLabel(a), accountLabel(b)))
          .map((x) => option("acct:" + x.acct, accountLabel(x))),
      ),
    ).join("")}
  </select>`;
}

function calendarSchedule(bookings, period, forecast, includes, taxDates = []) {
  const { today, horizon, model, paydayInScope } = forecast;
  const days = new Map();
  const dayFor = (day) => {
    if (!days.has(day)) days.set(day, { entries: [], risks: [] });
    return days.get(day);
  };
  const add = (day, event) => {
    if (day.startsWith(period)) dayFor(day).entries.push(event);
  };
  for (const row of bookings) {
    if (!row.day.startsWith(period) || row.original || !row.amount || !includes(row)) continue;
    add(row.day, {
      row,
      status: row.day <= today ? "Gebucht" : "Vorgemerkt",
      payday: row.id === horizon.booking?.id,
    });
  }
  // Imported dates are already in bookings. Only add genuinely inferred entries.
  for (const row of model.relevant) {
    if (row.estimated && includes(row)) add(row.day, { row, status: "Geschätzt", payday: row.payday });
  }

  for (const tax of taxDates) {
    if (tax.cents === 0 || (tax.cents == null && tax.day < today)) continue;
    add(tax.day, { tax, status: tax.cents == null ? "Bescheid prüfen" : "Laut Bescheid" });
  }
  for (const [acct, level] of model.levels) {
    if (level.first?.startsWith(period)) dayFor(level.first).risks.push([acct, level.low]);
  }
  return days;
}

function calendarPreview(forecast) {
  const { horizon, model, paydayInScope } = forecast;
  const payDate = !horizon.fallback && paydayInScope ? horizon.day : "";
  const outlook = model.pending.filter((row) => !row.transfer);
  const nextDates = [...new Set([
    payDate,
    model.first?.[1].first,
    ...outlook.map((row) => row.day),
  ].filter(Boolean))].slice(0, 3).sort();
  const upcoming = nextDates.map((day) => {
    const rows = outlook.filter((row) => row.day === day);
    const gap = model.first?.[1].first === day ? model.first : null;
    const payday = day === payDate;
    const label = gap ? "Engpass" : payday ? (horizon.estimate ? "Gehalt geschätzt" : "Gehalt erwartet") : rows.every((x) => x.estimated) ? "Zahlung geschätzt" : "Vorgemerkt";
    const cents = gap ? gap[1].low : payday ? (horizon.booking || horizon.projected)?.amount : sum(rows.map((x) => x.amount));
    return B(
      "calendar-day:" + day,
      `<time datetime="${day}">${calendarDate(day)}</time><span>${label}</span>${cents == null ? "" : `<strong>${flowMoney(cents)}</strong>`}`,
      "calendar-preview-day" + (gap ? " calendar-preview-risk" : ""),
    );
  }).join("");
  return block(
    `<div class="calendar-preview-heading"><h2>${icon("calendar")}Zahlungskalender</h2>${B("calendar", "Kalender öffnen" + icon("forward"), "link")}</div>` +
      (upcoming
        ? `<div class="calendar-preview-days">${upcoming}</div>`
        : noted("Keine kommenden Zahlungstermine erkannt.")),
    "calendar-preview",
  );
}

function calendarActivity(day) {
  return day?.entries.some((x) => x.status !== "Gebucht")
    ? "is-planned"
    : day?.entries.length
      ? "is-booked"
      : "";
}

function calendarEventName({ row, payday, tax }) {
  if (tax) return "ESt " + tax.key.slice(-2) + (tax.cents == null ? " prüfen" : " · Vorauszahlung");
  return payday ? (row?.estimated ? "Gehalt geschätzt" : "Gehalt erwartet") : row.party || row.category || "Buchung";
}
function calendarDayTitle(data) {
  const entries = data?.entries || [];
  const first = entries.find((x) => x.tax) || entries.find((x) => x.payday) ||
    entries.find((x) => !x.row?.transfer) ||
    entries[0];
  if (!first) return "";
  return calendarEventName(first) + (entries.length > 1 ? " +" + (entries.length - 1) : "");
}
function calendarEntry(event) {
  const { row, status } = event;
  const name = esc(calendarEventName(event));
  const detail = [
    row?.sourceDay ? "Wie am " + contactDay(row.sourceDay) + " · " + row.party : status,
    row?.transfer ? "Umbuchung" : row?.category,
    row?.budgetMonth && row.budgetMonth !== month(row.day)
      ? "Budget " + label(row.budgetMonth)
      : "",
  ].filter(Boolean).map(esc).join(" · ");
  const account = row ? esc(accountLabel(row)) : "";
  const title = row ? B("booking:" + esc(row.id), name, "link calendar-entry") : `<b>${name}</b>`;
  return `<tr>
    <td>${title}<small>${detail}</small>${account ? `<small class="calendar-mobile-account">${account}</small>` : ""}</td>
    <td class="calendar-account-column">${account || "–"}</td>
    <td>${row ? (row.amount > 0 ? "+" : "") + flowMoney(row.amount) : event.tax?.cents != null ? flowMoney(-event.tax.cents) : "–"}</td>
  </tr>`;
}

function calendarTable(entries) {
  return `<table class="calendar-table"><thead><tr>
    <th scope="col">Zahlung</th><th scope="col" class="calendar-account-column">Konto</th><th scope="col">Betrag</th>
  </tr></thead><tbody>${entries.map(calendarEntry).join("")}</tbody></table>`;
}

function calendarDetails(day, data) {
  const entries = data?.entries || [];
  const risk = (data?.risks || []).map(([acct, low]) => {
    const name = esc(accountLabel(accountIndex.get(acct)));
    return `<div class="calendar-risk"><p><b>${name}</b> kann ab diesem Tag ins Minus rutschen. Niedrigster Stand in der 30-Tage-Prognose ${flowMoney(low)}.</p>${B(
      acct === u.leisure?.acct ? "leisure" : "network-acct:" + encodeURIComponent(acct),
      acct === u.leisure?.acct ? "Freizeitkonto ansehen" : "Kontenflüsse ansehen",
      "link",
    )}</div>`;
  }).join("");
  return `<section class="card calendar-details" aria-label="${esc(calendarDate(day, true))}">
    <h2 tabindex="-1">${calendarDate(day, true)}</h2>
    ${entries.length
      ? noted(entries.length === 1 ? "1 Termin" : entries.length + " Termine") + calendarTable(entries.slice(0, 30))
      : noted("Keine Termine an diesem Tag.")}
    ${risk}
    ${entries.length > 30 ? `<details><summary>Weitere ${entries.length - 30} Zahlungen</summary>${calendarTable(entries.slice(30))}</details>` : ""}
  </section>`;
}
function calendarMonthDays(period) {
  const first = new Date(period + "-01T00:00:00Z");
  const offset = (first.getUTCDay() + 6) % 7;
  const last = Number(liquidityShift(shift(period, 1) + "-01", -1).slice(8));
  return { offset, last };
}
function calendarGrid(period, days, selected) {
  const { offset, last } = calendarMonthDays(period);
  const weekday = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
  const cells = Array.from({ length: last }, (_, i) => {
    const day = period + "-" + String(i + 1).padStart(2, "0");
    const events = days.get(day);
    const count = events?.entries.length || 0;
    const risk = Boolean(events?.risks.length);
    const planned = events?.entries.filter((entry) => entry.status !== "Gebucht").length || 0;
    const detail = [
      day === state.today ? "Heute" : "",
      planned ? planned + " geplant" : "",
      count > planned ? count - planned + " gebucht" : "",
      risk ? "Engpass" : "",
      calendarDayTitle(events),
    ].filter(Boolean).join(", ");
    const active = day === selected;
    return `<button type="button" class="calendar-cell ${calendarActivity(events)}${risk ? " has-risk" : ""}" data-go="calendar-day:${day}" ${day === state.today ? 'aria-current="date"' : ""} aria-pressed="${active}" aria-label="${esc(calendarDate(day, true) + (detail ? ", " + detail : ""))}">
      <time datetime="${day}">${i + 1}</time>
      <small class="calendar-cell-text" aria-hidden="true">${risk ? "Engpass" : esc(calendarDayTitle(events))}</small>
      <small class="calendar-cell-count" aria-hidden="true">${risk ? "!" : count || ""}</small>
    </button>`;
  });
  const trailing = (7 - (offset + last) % 7) % 7;
  return block(
    `<div class="calendar-month-heading"><h2>${calendarMonthLabel(period)}</h2>
      <div class="calendar-legend"><span>Gebucht</span><span class="is-planned">Erwartet</span><span class="has-risk">Engpass</span></div>
    </div>
    <div class="calendar-grid" aria-label="Kalendertage">${weekday.map((name) => `<span class="calendar-weekday">${name}</span>`).join("")}
    ${'<span class="calendar-gap" aria-hidden="true"></span>'.repeat(offset)}${cells.join("")}${'<span class="calendar-gap" aria-hidden="true"></span>'.repeat(trailing)}</div>`,
    "calendar-month",
  );
}

function calendarAgenda(days, selected, currentMonth) {
  const shown = [...new Set([...days.keys(), selected])].sort();
  const item = (day) => {
    const events = days.get(day);
    const gap = events?.risks[0];
    const active = day === selected;
    const title = gap ? "Möglicher Engpass" : calendarDayTitle(events) || (day === state.today ? "Heute" : "Keine Zahlungen");
    const amount = gap ? gap[1] : events?.entries.length === 1 ? events.entries[0].row?.amount : null;
    return `<div class="calendar-agenda-day"><button type="button" data-go="calendar-day:${day}" aria-pressed="${active}" class="${calendarActivity(events)}${gap ? " has-risk" : ""}">
      <time datetime="${day}">${contactDay(day).slice(0, 6)}</time><span>${esc(title)}</span>
      ${amount != null ? `<strong>${flowMoney(amount)}</strong>` : ""}
    </button></div>`;
  };
  const top = currentMonth ? shown.filter((day) => day >= state.today) : shown;
  const past = currentMonth ? shown.filter((day) => day < state.today) : [];
  const extra = top.slice(5);
  return block(
    `<h2>${currentMonth ? "Anstehende Termine" : "Termine im " + calendarMonthLabel(month(selected))}</h2>
    ${top.length ? top.slice(0, 5).map(item).join("") : noted("Keine kommenden Termine in diesem Monat.")}
    ${extra.length ? `<details ${extra.includes(selected) ? "open" : ""}><summary>Weitere Termine (${extra.length})</summary>${extra.map(item).join("")}</details>` : ""}
    ${past.length ? `<details ${past.includes(selected) ? "open" : ""}><summary>Vergangene Termine (${past.length})</summary>${past.map(item).join("")}</details>` : ""}`,
    "calendar-agenda",
  );
}

function calendarMonthLabel(period) {
  return new Intl.DateTimeFormat("de-DE", {
    month: "long", year: "numeric", timeZone: "UTC",
  }).format(new Date(period + "-01"));
}

function calendarHighlights({ today, horizon, model, paydayInScope }, selected) {
  const printedDate = (day) => contactDay(day).slice(0, 6);
  const call = (day, title, caption, risk = false) => `<button type="button"
    data-go="calendar-jump:${day}" class="calendar-call${risk ? " has-risk" : ""}" aria-pressed="${selected === day}">
    <time datetime="${day}">${printedDate(day)}</time><span><b>${esc(title)}</b><small>${esc(caption)}</small></span>
    </button>`;
  const gap = model.first;
  const upcoming = model.pending.find((row) => !row.transfer);
  return `<div class="calendar-highlights">
    ${call(today, "Heute", "Ausgangspunkt der Prognose")}
    ${gap
      ? call(gap[1].first, accountLabel(accountIndex.get(gap[0])), "Engpass bis " + flowMoney(gap[1].low), true)
      : upcoming ? call(upcoming.day, upcoming.party || "Nächste Belastung", flowMoney(upcoming.amount)) : ""}
    ${!horizon.fallback && paydayInScope
      ? call(horizon.day, "Zahltag", horizon.booking ? flowMoney(horizon.booking.amount) + " Gehalt erwartet" : flowMoney(horizon.projected.amount) + " Gehalt geschätzt")
      : ""}
  </div>`;
}

function calendarForecast(forecast, scope, selected) {
  const { today, horizon, model } = forecast;
  const period = month(selected);
  if (period < month(today)) return spendingHistory({ ...scope, time: period, type: "Ausgabe", measure: "Ausgaben" }, "calendar-period");
  const title = "Liquidität der nächsten 30 Tage";
  const lowest = model.known ? flowMoney(model.low) : "–";
  return block(
    `<div class="calendar-forecast-title"><h2>${title}</h2>${calendarPicker()}</div>
    <p class="calendar-forecast-summary"><strong>${lowest}</strong> niedrigster Stand</p>
    ${liquidityPlot(forecast, selected) || noted("Für die Prognose braucht Cashloop einen Kontostand aus den letzten 14 Tagen.")}
    ${horizon.projected && forecast.paydayInScope && horizon.day <= forecast.end ? noted("Gehalt am " + contactDay(horizon.day) + " geschätzt wie am " + contactDay(horizon.projected.sourceDay) + " · " + flowMoney(horizon.projected.amount) + (model.levels.has(horizon.acct) ? "" : " · wegen fehlendem Saldo nicht eingerechnet")) : ""}
    ${model.excluded ? noted(model.excluded + " Konten ohne aktuellen Saldo fehlen in der Prognose.") : ""}`,
    "calendar-forecast",
  );
}

const calendarNarrow = matchMedia("(max-width: 760px)");
function calendar() {
  const selected = calendarDay();
  const period = month(selected);
  const scope = calendarFilter(calendarState.scope);
  const forecast = paymentForecast(scope, true);
  const days = calendarSchedule(
    state.bookings,
    period,
    forecast,
    (row) => accountMatches(scope, row),
    state.calendar?.tax && !calendarState.scope ? state.calendar.dates : [],
  );
  const mode = calendarState.mode || (calendarNarrow.matches ? "agenda" : "month");
  const spendScope = { ...scope, time: period, type: "Ausgabe", measure: "Ausgaben" };
  const expenses = totals(spendScope);
  const controls = `<div class="calendar-toolbar">
      <div class="calendar-period">
        <button type="button" data-go="calendar-month:-1" aria-label="Vorheriger Monat">${icon("return")}</button>
        <h2>${label(period)}</h2>
        <button type="button" data-go="calendar-month:1" aria-label="Nächster Monat">${icon("forward")}</button>
        ${B("calendar-today", "Heute", "link")}
      </div>
      <div class="calendar-mode" aria-label="Kalenderansicht" role="group">
        <button type="button" data-go="calendar-mode:month" aria-pressed="${mode === "month"}">Monat</button>
        <button type="button" data-go="calendar-mode:agenda" aria-pressed="${mode === "agenda"}">Termine</button>
      </div>
      ${period < month(state.today) ? calendarPicker() : ""}
    </div>`;
  return head("Zahlungskalender", controls) + calendarTools() +
    (period >= month(state.today) ? calendarHighlights(forecast, selected) : "") +
    `<div class="calendar-layout">
      ${mode === "month" ? calendarGrid(period, days, selected) : calendarAgenda(days, selected, period === month(state.today))}
      ${calendarForecast(forecast, scope, selected)}
      ${calendarDetails(selected, days.get(selected))}
      ${expenses.out ? breakdown(expenses, "calendar-spend") : block("<h2>Wofür Geld rausgeht</h2>" + noted("Keine gebuchten Ausgaben in diesem Monat."), "spend-card")}
    </div>` +
    noted("Kalenderdaten folgen dem Buchungstag. Vorgemerkte und geschätzte Termine können sich ändern.");
}

calendarNarrow.addEventListener("change", () => {
  if (page === "calendar" && !calendarState.mode && !calendarState.tools) render();
});
app.addEventListener("change", (event) => {
  if (event.target.id !== "calendar-scope") return;
  calendarState.scope = event.target.value;
  render();
  document.getElementById("calendar-scope")?.focus({ preventScroll: true });
});
