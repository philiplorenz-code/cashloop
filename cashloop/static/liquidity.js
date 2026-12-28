function liquidityShift(day, delta) {
  return new Date(Date.parse(day) + delta * 86400000)
    .toISOString()
    .slice(0, 10);
}

function liquidityMonthDay(period, day) {
  const end = liquidityShift(shift(period, 1) + "-01", -1);
  return (
    period + "-" + String(Math.min(day, Number(end.slice(8)))).padStart(2, "0")
  );
}

// Keep each payer's monthly series separate. An occasional credit on a
// different account must neither replace the salary nor set its amount.
function nextPayday(rows, today, preferred) {
  const sources = new Map();
  for (const b of rows) {
    if (b.transfer || b.parent || b.original || b.amount <= 0 ||
        !(b.salarySource || /^(lohn\s*\/\s*gehalt|gehalt|lohn)$/i.test((b.category || "").trim()))) continue;
    const source = b.salarySource || b.party;
    if (preferred.length && !preferred.includes(source)) continue;
    if (!sources.has(source)) sources.set(source, []);
    sources.get(source).push(b);
  }
  const options = [];
  for (const [source, series] of sources) {
    series.sort((a, b) => a.day.localeCompare(b.day));
    const future = series.find((b) => b.day > today);
    if (future) options.push({ day: future.day, estimate: false, booking: future });
    const history = series.filter((b) => b.day <= today);
    const last = history.at(-1), before = history.at(-2);
    if (!last || !source) continue;
    const period = shift(month(last.day), 1);
    // A real payment, including an early or differently sized one, wins.
    if (future && month(future.day) === period) continue;
    const regular = before && before.acct === last.acct &&
      month(before.day) === shift(month(last.day), -1) &&
      Math.abs(+last.day.slice(8) - +before.day.slice(8)) <= 9;
    if (!regular && !preferred.includes(source)) continue;
    if (before && month(before.day) === month(last.day)) continue;
    const day = liquidityMonthDay(period, +last.day.slice(8) >= 20 ? 31 : +last.day.slice(8));
    if (day < today || day > liquidityShift(today, 35)) continue;
    const projected = { ...last, day, estimated: true, payday: true,
      sourceDay: last.day, budgetMonth: preferred.includes(source) ? shift(period, 1) : period };
    options.push({day, estimate: true, acct: last.acct, projected});
  }
  return options.sort((a,b) => a.day.localeCompare(b.day) ||
    Number(a.estimate) - Number(b.estimate) ||
    (b.projected?.amount || 0) - (a.projected?.amount || 0))[0] ||
    { day: liquidityShift(today, 30), fallback: true };
}

function liquiditySchedule(bookings, history, today, end) {
  const scheduled = bookings.filter(
    (b) => b.day > today && b.day < end && !b.parent && !b.original && b.amount,
  );
  const key = (b) =>
    JSON.stringify([b.acct, b.counterAcct || b.party, !!b.transfer, b.amount]);
  const latest = new Map();
  const prior = new Set();
  for (const b of history) {
    if (
      b.amount >= 0 ||
      !isStanding(b) ||
      b.day < shift(month(today), -2) + "-01"
    )
      continue;
    const k = key(b),
      last = latest.get(k);
    if (!last || b.day > last.day) {
      if (last && month(last.day) !== month(b.day)) prior.add(k);
      latest.set(k, b);
    } else if (month(last.day) !== month(b.day)) prior.add(k);
  }
  const known = scheduled.map((b) => ({ ...b, listed: true }));
  for (const [k, b] of latest) {
    if (!prior.has(k)) continue;
    const period = shift(month(b.day), 1);
    const day = liquidityMonthDay(period, Number(b.day.slice(8)));
    if (
      day <= today ||
      day >= end ||
      scheduled.some((row) => key(row) === k && month(row.day) === period)
    )
      continue;
    known.push({ ...b, day, budgetMonth: period, estimated: true });
  }
  return known.sort((a, b) => a.day.localeCompare(b.day));
}

function liquiditySummary(accounts, events, scope, today) {
  const usable = new Map(
    accounts
      .filter(
        (b) =>
          Number.isSafeInteger(b.balance) &&
          b.day >= liquidityShift(today, -14),
      )
      .map((b) => [b.acct, b]),
  );
  const levels = new Map(
    [...usable].map(([key, b]) => [
      key,
      {
        start: b.balance,
        balance: b.balance,
        low: b.balance,
        first: b.balance < 0 ? today : "",
      },
    ]),
  );
  const opening = sum([...levels.values()].map((l) => l.balance));
  const relevant = events.filter(
    (b) => scope.has(b.acct) || (b.transfer && scope.has(b.counterAcct)),
  );
  // Apply modeled changes at day end. A listed transfer uses only the
  // entries provided by the bank, while an estimated transfer has two legs.
  const byDay = new Map();
  let outgoing = 0;
  for (const b of relevant) {
    if (!byDay.has(b.day)) byDay.set(b.day, new Map());
    const changes = byDay.get(b.day);
    const add = (id, amount) => {
      if (levels.has(id)) changes.set(id, (changes.get(id) || 0) + amount);
    };
    add(b.acct, b.amount);
    if (b.amount < 0 && b.estimated && b.transfer && b.counterAcct)
      add(b.counterAcct, -b.amount);
    if (
      b.amount < 0 &&
      scope.has(b.acct) &&
      (!b.transfer || !scope.has(b.counterAcct))
    )
      outgoing -= b.amount;
  }
  let low = opening;
  const path = [[today, opening]];
  for (const [day, changes] of byDay) {
    for (const [id, delta] of changes) {
      const l = levels.get(id);
      l.balance += delta;
      l.low = Math.min(l.low, l.balance);
      if (!l.first && l.balance < 0) l.first = day;
    }
    const balance = sum([...levels.values()].map((l) => l.balance));
    low = Math.min(low, balance);
    path.push([day, balance]);
  }
  const first = [...levels]
    .filter(([, l]) => l.first)
    .sort(
      (a, b) => a[1].first.localeCompare(b[1].first) || a[1].low - b[1].low,
    )[0];
  const pending = relevant.filter((b) => b.amount < 0);
  return {
    opening,
    low,
    outgoing,
    first,
    excluded: accounts.length - usable.size,
    known: usable.size,
    pending,
    relevant,
    levels,
    path,
  };
}

let liquidityGroup = "";
function activeLiquidityGroup() {
  return accountTags().includes(liquidityGroup) ? liquidityGroup : "";
}
function paymentForecast(scope = empty, rolling = false) {
  const today = state.today;
  const horizon = nextPayday(state.bookings, today, u.nextMonthSalary || []);
  const accounts = balances(month(today), scope).list;
  // The calendar continues after payday so January transfers remain visible.
  // The dashboard still reports the minimum before the next salary.
  const end = rolling ? liquidityShift(today, 30) : horizon.day;
  const events = liquiditySchedule(
    state.bookings,
    networkSnapshot(state.bookings, today).entries,
    today,
    rolling ? liquidityShift(end, 1) : end,
  );
  if (rolling && horizon.projected && horizon.day <= end) {
    events.push(horizon.projected);
    events.sort((a,b) => a.day.localeCompare(b.day));
  }
  const model = liquiditySummary(
    accounts,
    events,
    new Set(accounts.map((x) => x.acct)),
    today,
  );
  const salary = horizon.booking || accountIndex.get(horizon.acct);
  return { today, horizon, accounts, model, rolling, end, paydayInScope: salary ? accountMatches(scope, salary) : true };
}
function liquidityCard({ today, horizon, accounts, model, paydayInScope }) {
  if (!accounts.length) return "";
  const groups = [
    ...new Set([...accountIndex.keys()].flatMap((id) => accountMeta(id).tags)),
  ].sort();
  const group = activeLiquidityGroup();
  const first = model.first;
  const firstBills = first
    ? model.pending.filter(
        (b) => b.acct === first[0] && b.day === first[1].first,
      )
    : [];
  const account = first && accountIndex.get(first[0]);
  const report = first
    ? esc(accountLabel(account || accounts.find((x) => x.acct === first[0])))
    : model.known
      ? "Kein Konto voraussichtlich im Minus"
      : "Keine aktuellen Salden";
  const format = (cents) => (model.known ? flowMoney(cents) : "–");
  const details = model.pending
    .map((b) =>
      B(
        "booking:" + esc(b.id),
        "<span>" +
          esc(b.party || accountLabel(b)) +
          "<small>" +
          contactDay(b.day) +
          " · " +
          esc(accountLabel(b)) +
          " · " +
          (b.estimated ? "Aus dem Verlauf geschätzt" : "Im Export vorgemerkt") +
          "</small></span><strong>" +
          flowMoney(-b.amount) +
          "</strong>",
        "ledger-line",
      ),
    )
    .join("");
  const paydayLabel = horizon.fallback
    ? "30-Tage-Vorschau · Gehaltstermin fehlt"
    : (horizon.estimate ? "Geschätztes Gehalt am " : "Gehalt erwartet am ") +
      contactDay(horizon.day) +
      (horizon.projected && paydayInScope ? " · " + flowMoney(horizon.projected.amount) + " wie im Vormonat" : "");
  const picker = groups.length
    ? `<select id="liquidity-group" aria-label="Kontogruppe für die Vorschau"><option value="">Alle Konten</option>${groups.map((g) => `<option value="${esc(g)}" ${g === group ? "selected" : ""}>${esc(g)}</option>`).join("")}</select>`
    : "";
  const signalText = `<span class="liquidity-signal-text">${first ? `<small>Erster Engpass · ${contactDay(first[1].first)}</small>` : ""}<strong>${report}${first ? " · bis " + flowMoney(first[1].low) : ""}</strong></span>`;
  const signal = first
    ? B(
        firstBills.length === 1
          ? "booking:" + esc(firstBills[0].id)
          : "network-acct:" + encodeURIComponent(first[0]),
        signalText + `<span class="signal-action">${firstBills.length === 1 ? "Buchung ansehen" : "Kontenflüsse öffnen"}</span>` + icon("forward"),
        "liquidity-signal has-gap",
      )
    : `<div class="liquidity-signal">${signalText}</div>`;
  const otherActions = first
    ? actions(
        firstBills.length === 1
          ? B(
              "network-acct:" + encodeURIComponent(first[0]),
              "Kontenflüsse öffnen",
              "link",
            )
          : "",
        /freizeit/i.test(account?.account || "") || u.leisure?.acct === first[0]
          ? B("leisure", "Freizeitkonto simulieren", "link")
          : "",
      )
    : "";
  const graph = liquidityPlot({ today, horizon, model });
  return block(
    `
    <div class="liquidity-main">
      <div class="liquidity-header"><div><h2>Bis zum Gehalt</h2><p>${paydayLabel}</p></div>${picker}</div>
      <div class="liquidity-body">
        <dl class="liquidity-metrics"><div class="liquidity-primary"><dt>Niedrigster Gesamtstand</dt><dd>${format(model.low)}</dd></div>
          <div><dt>Aktuell</dt><dd>${format(model.opening)}</dd></div><div><dt>Noch fällig</dt><dd>${flowMoney(model.outgoing)}</dd></div>
        </dl>
        ${graph}
      </div>
    </div>
    <div class="liquidity-follow">
      ${signal}
      <details class="liquidity-evidence"><summary>So entsteht die Prognose</summary>
        ${otherActions}
        ${noted(model.known + " Konten mit Saldo der letzten 14 Tage · " + model.excluded + " ohne aktuellen Saldo in der Auswahl.")}
        ${noted("Die Vorschau enthält vorgemerkte Buchungen und wiederkehrende Überweisungen. Alltagseinkäufe und andere unbekannte Ausgaben fehlen. Einseitig vorgemerkte Umbuchungen zählen mit der vorliegenden Buchungsseite.")}
        ${details || noted("Keine geplanten Belastungen erkannt.")}
      </details>
    </div>`,
    "finance-focus liquidity-panel",
  );
}

function liquidityTimeline({ today, horizon, model, rolling, end }, bookings) {
  if (!model.known) return [];
  const last = model.path.at(-1)[1];
  if (rolling) return model.path.at(-1)[0] === end ? model.path : [...model.path, [end, last]];
  const estimate = horizon.projected;
  const change = (estimate && model.levels.has(estimate.acct) ? estimate.amount : 0) +
    (!horizon.fallback && horizon.day > today ? sum(bookings.filter((row) =>
        row.day === horizon.day && model.levels.has(row.acct) && !row.original && !row.parent,
      ).map((row) => row.amount)) : 0);
  return horizon.day >= today ? [...model.path, [horizon.day, last + change]] : model.path;
}

function liquidityPlot(forecast, day = "") {
  const series = liquidityTimeline(forecast, state.bookings);
  if (!series.length) return "";
  const start = Date.parse(series[0][0]);
  const end = Date.parse(series.at(-1)[0]);
  const amounts = series.map(([, value]) => value);
  const low = Math.min(0, ...amounts);
  const high = Math.max(0, ...amounts);
  const unit = Math.max(1, (high - low) / 4);
  const magnitude = 10 ** Math.floor(Math.log10(unit));
  const step = ([1, 2, 2.5, 5, 10].find((n) => magnitude * n >= unit) || 10) * magnitude;
  const min = Math.floor(low / step) * step;
  const max = Math.max(min + step, Math.ceil(high / step) * step);
  const left = 74, right = 421, top = 14, bottom = 151;
  const x = (date) => left + (right - left) * (Date.parse(date) - start) / Math.max(1, end - start);
  const y = (value) => bottom - (bottom - top) * (value - min) / (max - min);
  const path = series.map(([date, value], i) =>
    i ? `H${x(date)}V${y(value)}` : `M${x(date)} ${y(value)}`,
  ).join(" ");
  const scale = new Intl.NumberFormat("de-DE", {
    notation: Math.max(Math.abs(min), Math.abs(max)) >= 10000000 ? "compact" : "standard",
    maximumFractionDigits: 2,
  });
  const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step);
  const selected = day >= series[0][0] && day <= series.at(-1)[0] ? day : "";
  const value = selected ? series.filter(([date]) => date <= selected).at(-1)[1] : null;
  const labels = [...new Set([series[0][0], series.at(-1)[0]])];
  if (selected && x(selected) - left > 46 && right - x(selected) > 46) labels.splice(1, 0, selected);
  const chartDescription = `Prognose vom ${contactDay(series[0][0])} bis ${contactDay(series.at(-1)[0])}. Kontostand von ${flowMoney(amounts[0])} auf ${flowMoney(amounts.at(-1))}.${selected ? " Am " + contactDay(selected) + " voraussichtlich " + flowMoney(value) + "." : ""}`;
  return `<figure class="liquidity-figure">
    <svg class="liquidity-chart" viewBox="0 0 442 183" role="img" aria-label="${esc(chartDescription)}">
      <path class="liquidity-fill" d="${path} V${y(0)} H${left} Z"/>
      ${ticks.map((tick) => `<path class="liquidity-gridline${tick === 0 ? " zero-line" : ""}" d="M${left} ${y(tick)}H${right}"/>
        <text class="liquidity-label" x="${left - 7}" y="${y(tick) + 4}" text-anchor="end">${scale.format(tick / 100)} €</text>`).join("")}
      ${selected ? `<path class="liquidity-guide" d="M${x(selected)} ${top}V${bottom}"/>` : ""}
      <path class="liquidity-path" d="${path}"/>
      ${[series[0], series.at(-1)].map(([date, amount]) => `<circle class="liquidity-point" cx="${x(date)}" cy="${y(amount)}" r="3.6"/>`).join("")}
      ${selected ? `<circle class="liquidity-point selected-point" cx="${x(selected)}" cy="${y(value)}" r="4.3"/>` : ""}
      ${labels.map((date) => `<text class="liquidity-label" x="${x(date)}" y="175" text-anchor="middle">${contactDay(date).split(".").slice(0, 2).join(".")}.</text>`).join("")}
    </svg>
    <figcaption><span>Prognose</span>${selected ? `<strong>${contactDay(selected)} · ${flowMoney(value)}</strong>` : ""}</figcaption>
  </figure>`;
}

app.addEventListener("change", (e) => {
  if (e.target.id !== "liquidity-group") return;
  liquidityGroup = e.target.value;
  render();
  document.getElementById("liquidity-group")?.focus({ preventScroll: true });
});
