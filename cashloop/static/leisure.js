// Hypothetical month from a chosen opening amount, never an inferred bank balance.
// Keep all bookings on their own posting date. No intraday ordering assumptions.
function leisurePath(rows, opening = 0, keep = new Set()) {
  const groups = new Map();
  for (const x of rows) {
    if (!groups.has(x.day)) groups.set(x.day, []);
    groups.get(x.day).push(x);
  }
  let withAll = opening,
    without = opening,
    removed = 0;
  const days = [];
  for (const day of [...groups.keys()].sort()) {
    const bookings = groups.get(day);
    let excluded = 0;
    for (const x of bookings) {
      withAll += x.amount;
      if (x.type === "extra" && !keep.has(x.id)) excluded += x.amount;
      else without += x.amount;
    }
    removed += excluded;
    days.push({ day, bookings, withAll, without, excluded });
  }
  const low = days.reduce(
    (a, b) => (!a || a.without > b.without ? b : a),
    null,
  );
  return {
    days,
    removed,
    low,
    first: days.find((d) => d.without < 0),
    required: low ? Math.max(0, opening - low.without) : 0,
  };
}

function leisureEvidence(x) {
  return (
    {
      paired: "Beide Buchungen",
      inferred: "Vermutete Zuordnung",
      ambiguous: "Zuordnung nicht eindeutig",
      reference: "Nur eine Seite belegt",
    }[x.evidence] || x.category
  );
}

function leisurePlot(model, opening) {
  const { days, low, required, first, removed } = model;
  const values = days.flatMap((d) => [d.withAll, d.without]);
  const top = Math.max(0, opening, ...values),
    bottom = Math.min(0, ...values);
  const number = (d) => Number(d.day.slice(8));
  const last = number(days.at(-1));
  const x = (d) => Math.round((number(d) * 588) / last) + 6;
  const y = (v) => Math.round(10 + (138 * (top - v)) / (top - bottom || 1));
  const line = (key) =>
    "M6 " + y(opening) + days.map((d) => "H" + x(d) + "V" + y(d[key])).join("");
  const message = first
    ? `Am ${contactDay(first.day)} wäre das Guthaben erstmals negativ. Am tiefsten läge es am ${contactDay(low.day)} bei ${flowMoney(low.without)}.`
    : "Das gewählte Startguthaben reicht an allen erfassten Tagesenden aus.";
  return `<div class="lp-summary"><div><small>Nötiges Startguthaben</small><strong>${flowMoney(required)}</strong></div><div><small>Ausgeblendete Eingänge</small><strong>${flowMoney(removed)}</strong></div></div>
    <p class="lp-message" role="status">${message}</p>
    <div class="lp-legend"><span>Mit allen Eingängen</span><span>Simulation</span></div>
    <div class="lp-plot">
      <svg viewBox="0 0 600 158" preserveAspectRatio="none" aria-hidden="true">
        <rect x="6" y="${y(0)}" width="588" height="${148 - y(0)}" fill="#fff1ed"/>
        <path d="M6 ${y(0)}H594" stroke="var(--chart-secondary)" stroke-dasharray="4 4"/>
        <path d="${line("withAll")}" stroke="#087965" fill="none" stroke-width="3"/>
        <path d="${line("without")}" stroke="var(--accent)" fill="none" stroke-width="3" stroke-dasharray="6 3"/>
      </svg>
      <span class="lp-zero" style="top:${(100 * y(0)) / 158}%">0 €</span>
      <i class="lp-cursor"></i>
    </div>
    <div class="spread"><small>Monatsstart</small><small>${contactDay(days.at(-1).day)}</small></div>
    <label class="lp-day-label" for="lp-day">Buchungstag auswählen</label>
    <input id="lp-day" type="range" min="0" max="${days.length - 1}" value="${days.indexOf(first || low)}" ${days.length === 1 ? "disabled" : ""}>
    <div id="lp-detail"></div>`;
}

function leisureScenario(rows, target, source) {
  const extra = rows.filter((x) => x.type === "extra");
  if (!extra.length) return "";
  const model = leisurePath(rows);
  const options = extra
    .map(
      (x) =>
        `<label class="lp-choice"><input type="checkbox" value="${esc(x.id)}"><span>${esc(source(x))}<small>${contactDay(x.day)} · ${esc(leisureEvidence(x))}</small></span><b>${flowMoney(x.amount)}</b></label>`,
    )
    .join("");
  return block(
    `<div id="lp" data-account="${esc(target.acct)}">
    <h2 id="simulation" tabindex="-1">Ohne zusätzliche Überweisungen</h2>
    <p class="hint">Was wäre am Monatsanfang nötig gewesen, damit kein Tagesende unter null liegt? Alle Ausgaben, ausgehenden Überweisungen und sonstigen Gutschriften bleiben erhalten.</p>
    <div class="lp-controls"><label>Startguthaben (€)<input id="lp-start" type="number" step="0.01" min="0" max="10000000" inputmode="decimal" value="0"></label>
    <button type="button" id="lp-cover" class="link">Mindestbetrag einsetzen</button></div>
    <details class="period-review"><summary>Einzelne Eingänge behalten · ${extra.length}</summary>
    ${noted("Hake geplante Zahlungen an, die in der Simulation erhalten bleiben sollen. Die Auswahl verändert keine Buchungen.")}
    ${options}</details>
    <div id="lp-result">${leisurePlot(model, 0)}</div>
    ${noted("Modellrechnung bis zur letzten Buchung dieses Kontos. Tatsächlicher Kontostand, Reihenfolge innerhalb eines Tages und fehlende Buchungen sind nicht berücksichtigt.")}
    </div>`,
    "gap",
  );
}

function mountLeisure() {
  const root = document.getElementById("lp");
  if (!root) return;
  const rows = leisureLedger(root.dataset.account).filter((x) =>
    x.day.startsWith(query.time),
  );
  const start = root.querySelector("#lp-start"),
    result = root.querySelector("#lp-result"),
    cover = root.querySelector("#lp-cover");
  const accounts = flowAccounts();
  const choice = () =>
    new Set([...root.querySelectorAll("input:checked")].map((el) => el.value));
  let model = leisurePath(rows);
  function detail() {
    const slider = root.querySelector("#lp-day");
    if (!slider) return;
    const d = model.days[Number(slider.value)];
    const title = contactDay(d.day);
    slider.setAttribute("aria-valuetext", title);
    root.querySelector(".lp-cursor").style.left =
      1 +
      (98 * Number(d.day.slice(8))) / Number(model.days.at(-1).day.slice(8)) +
      "%";
    const kept = choice();
    root.querySelector("#lp-detail").innerHTML = `<h3>${title}</h3>
      <div class="lp-values">${pair("Mit allen Eingängen", flowMoney(d.withAll))}${pair("Simulation", flowMoney(d.without))}</div>
      ${d.bookings
        .map((b) => {
          const hidden = b.type === "extra" && !kept.has(b.id);
          const remote = accounts.get(b.counterAcct);
          const name = b.transfer && remote ? accountLabel(remote) : b.party;
          const reason = hidden
            ? "Ausgeblendet"
            : b.type === "regular"
              ? "Regelmäßiger Eingang"
              : b.transfer
                ? "Umbuchung"
                : b.category;
          return B(
            "booking:" + esc(b.id),
            `<span>${esc(name)}<small>${esc(reason)}</small></span><strong>${b.amount > 0 ? "+" : ""}${flowMoney(b.amount)}</strong>`,
            "flow-booking",
          );
        })
        .join("")}`;
  }
  function update() {
    if (!start.validity.valid || start.value === "") {
      result.innerHTML = noted(
        "Gib ein Startguthaben von 0 bis 10.000.000 € mit höchstens zwei Nachkommastellen ein.",
      );
      return;
    }
    const opening = Math.round(start.valueAsNumber * 100);
    model = leisurePath(rows, opening, choice());
    result.innerHTML = leisurePlot(model, opening);
    detail();
  }
  cover.onclick = () => {
    start.value = String(model.required / 100);
    update();
  };
  root.oninput = (e) => (e.target.id === "lp-day" ? detail() : update());
  root.onclick = (e) => {
    const plot = e.target.closest(".lp-plot");
    if (!plot) return;
    const box = plot.getBoundingClientRect();
    const day =
      (((e.clientX - box.left) / box.width - 0.01) / 0.98) *
      Number(model.days.at(-1).day.slice(8));
    const distance = (d) => Math.abs(Number(d.day.slice(8)) - day);
    const nearest = model.days.reduce((a, b) =>
      distance(a) <= distance(b) ? a : b,
    );
    root.querySelector("#lp-day").value = model.days.indexOf(nearest);
    detail();
  };
  detail();
}
