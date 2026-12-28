// One tree per sender keeps opposing transfers separate and avoids crossing
// paths. A target that also sends money appears again as a source.
function networkGraph(model, focus = "") {
  const sources = new Map(),
    duplicates = new Map();
  const identity = (x) => JSON.stringify([x.account, x.bank]);
  for (const x of model.accounts.values()) {
    const key = identity(x);
    duplicates.set(key, (duplicates.get(key) || 0) + 1);
  }
  const money = flowMoney;
  const title = ({ name, bank }) => [name, bank].filter(Boolean).join(" · ");
  const info = (id) => {
    const x = model.nodes.get(id) || model.accounts.get(id);
    const suffix =
      x && duplicates.get(identity(x)) > 1 ? " · " + id.slice(0, 5) : "";
    return {
      name: x?.account || "Konto",
      bank: (x?.bank || "Bank unbekannt") + suffix,
    };
  };
  const idPart = (id) => esc(encodeURIComponent(id));
  const edgeKey = (from, to) => "net-edge:" + idPart(from) + "|" + idPart(to);
  for (const event of [...model.salaries, ...model.edges]) {
    const { from, to, amount, day } = event;
    if (!to || (focus && focus !== from && focus !== to)) continue;
    if (!sources.has(from))
      sources.set(from, {
        from,
        routes: new Map(),
        amount: 0,
        senders: new Set(),
      });
    const group = sources.get(from);
    if (!from && event.party) group.senders.add(event.party);
    if (!group.routes.has(to))
      group.routes.set(to, {
        to,
        days: [],
        amount: 0,
        standing: 0,
        inferredStanding: 0,
        inferredPair: 0,
        reference: 0,
      });
    const route = group.routes.get(to);
    group.amount += amount;
    route.amount += amount;
    route.days.push(day);
    if (event.standing) route.standing++;
    if (event.standing && event.inferred) route.inferredStanding++;
    if (event.confidence === "inferred") route.inferredPair++;
    if (event.confidence === "reference") route.reference++;
  }
  if (!sources.size)
    return '<p class="hint gap">Keine zugeordneten Gehälter oder Überträge in dieser Auswahl.</p>';
  const totalByGroup = [...sources.values()];
  const routes = totalByGroup.flatMap((g) => [...g.routes.values()]);
  const max = Math.max(...routes.map((r) => r.amount));
  const salary = sources.get("");
  const groupOrder = (g) =>
    !g.from ? 0 : salary?.routes.has(g.from) ? 1 : g.from === focus ? 2 : 3;
  const desc = (a, b) => b.amount - a.amount;
  const groups = totalByGroup.sort(
    (a, b) => groupOrder(a) - groupOrder(b) || desc(a, b),
  );
  const dates = (days) => {
    days.sort();
    const first = days[0],
      last = days.at(-1);
    const dotDay = (d) => d.slice(8, 10) + "." + d.slice(5, 7) + ".";
    return (
      (days.length > 1 ? days.length + " × · " : "") +
      (first === last
        ? contactDay(first)
        : first.slice(0, 4) === last.slice(0, 4)
          ? dotDay(first) + " – " + dotDay(last)
          : contactDay(first) + " – " + contactDay(last))
    );
  };
  function tree({ from, routes, amount, senders }) {
    const items = [...routes.values()].sort(desc);
    // On a phone, join a single payday directly to its outgoing tree. Never
    // imply that a different sender or multiple accounts received this pay.
    const joined =
      !from && items.length === 1 && items[0].to === groups[1]?.from;
    const source = from
      ? info(from)
      : { name: "Gehalt", bank: [...senders].join(" · ") };
    const sourceText =
      "<small>" +
      (from ? "Intern gesendet" : "Eingang") +
      "</small><b>" +
      esc(source.name) +
      "</b><span>" +
      esc(source.bank) +
      "</span><strong>" +
      money(amount) +
      "</strong>";
    const heading = from
      ? '<button type="button" class="ng-source' +
        (from === focus ? " ng-current" : "") +
        '" title="' +
        esc(title(source)) +
        '" aria-label="' +
        esc(
          "Ausgangskonto " +
            title(source) +
            " · " +
            money(amount) +
            " · Konto auswählen",
        ) +
        '" data-go="net-focus:' +
        idPart(from) +
        '">' +
        sourceText +
        "</button>"
      : '<div class="ng-source">' + sourceText + "</div>";
    const route = (r) => {
      const account = info(r.to);
      const partial = (n) => (n < r.days.length ? "teils " : "");
      const order = r.inferredStanding
        ? "Dauerauftrag " + partial(r.inferredStanding) + "vermutet"
        : r.standing
          ? partial(r.standing) + "Dauerauftrag"
          : "";
      const subtitle = [
        account.bank,
        order,
        r.inferredPair
          ? "Zuordnung " + partial(r.inferredPair) + "vermutet"
          : "",
        r.reference ? partial(r.reference) + "einseitig belegt" : "",
      ]
        .filter(Boolean)
        .join(" · ");
      const date = dates(r.days);
      const description =
        title(source) +
        " → " +
        title(account) +
        " · " +
        money(r.amount) +
        " · " +
        date;
      return (
        '<div class="ng-route" data-width="' +
        (2 + 15 * Math.sqrt(r.amount / max)).toFixed(2) +
        '">' +
        '<button type="button" class="ng-destination' +
        (r.to === focus ? " ng-current" : "") +
        '" title="' +
        esc(title(account)) +
        '" aria-label="' +
        esc(
          "Zielkonto " + account.name + " · " + subtitle + " · Konto auswählen",
        ) +
        '" data-go="net-focus:' +
        idPart(r.to) +
        '"><b>' +
        esc(account.name) +
        "</b><small>" +
        esc(subtitle) +
        "</small></button>" +
        '<button type="button" class="ng-amount" data-go="' +
        edgeKey(from, r.to) +
        '" aria-label="' +
        esc(description + " · Buchungen anzeigen") +
        '" title="' +
        esc(description) +
        '">' +
        (joined
          ? '<span class="ng-payer"><b>Gehalt</b><small>' +
            esc(source.bank) +
            "</small></span>"
          : "") +
        "<strong>" +
        money(r.amount) +
        "</strong><small>" +
        esc(date) +
        "</small></button></div>"
      );
    };
    const extra = items.slice(6);
    return (
      '<cashloop-tree class="' +
      (from ? "ng-transfer" : joined ? "ng-salary ng-joined" : "ng-salary") +
      '"><svg aria-hidden="true"></svg>' +
      heading +
      '<div class="ng-targets">' +
      items.slice(0, 6).map(route).join("") +
      (extra.length
        ? "<details><summary>Weitere Ziele (" +
          extra.length +
          ") · " +
          money(sum(extra.map((r) => r.amount))) +
          "</summary>" +
          extra.map(route).join("") +
          "</details>"
        : "") +
      "</div></cashloop-tree>"
    );
  }
  let visible = 0,
    count = 0;
  while (visible < groups.length && (count < 8 || (salary && visible === 1))) {
    count += groups[visible++].routes.size;
  }
  const rest = groups.slice(visible);
  return (
    '<div class="ng-canvas" role="group" aria-label="Gehalt und Überträge nach Ausgangskonto">' +
    '<div class="ng-key"><span>Absender → Ziel</span><span>Konto zum Filtern · Betrag für Details</span></div>' +
    groups.slice(0, visible).map(tree).join("") +
    (rest.length
      ? '<details class="ng-more"><summary>Weitere Ausgangskonten (' +
        rest.length +
        ")</summary>" +
        rest.map(tree).join("") +
        "</details>"
      : "") +
    "</div>"
  );
}

// Measure actual text boxes rather than guessing line heights. The same
// paths then work with multiline bank names, dynamic type and disclosures.
if (
  typeof customElements !== "undefined" &&
  !customElements.get("cashloop-tree")
) {
  customElements.define(
    "cashloop-tree",
    class extends HTMLElement {
      connectedCallback() {
        this.observer = new ResizeObserver(() => this.draw());
        this.observer.observe(this);
        this.querySelectorAll(".ng-source,.ng-route").forEach((el) =>
          this.observer.observe(el),
        );
      }
      disconnectedCallback() {
        this.observer.disconnect();
      }
      draw() {
        const box = this.getBoundingClientRect();
        if (!box.width) return;
        const source = this.querySelector(".ng-source").getBoundingClientRect();
        if (!source.width) return;
        const targets = [
          ...this.querySelectorAll(
            ".ng-targets > .ng-route, .ng-targets details[open] > .ng-route",
          ),
        ]
          .map((el) => ({
            box: el.getBoundingClientRect(),
            width: Number(el.dataset.width),
          }))
          .filter((t) => t.box.width);
        if (!targets.length) return;
        const vertical = targets[0].box.top >= source.bottom;
        const x = vertical ? 12 : source.right - box.left;
        const y = vertical
          ? source.bottom - box.top
          : (source.top + source.bottom) / 2 - box.top;
        const paths = targets.map((t) => {
          const end = t.box.left - box.left - 1,
            cy = t.box.top + t.box.height / 2 - box.top;
          const width = vertical ? Math.min(7, t.width) : t.width;
          const head = Math.max(7, width * 0.75);
          const stop = end - head;
          const bend = (x + stop) / 2;
          const d = vertical
            ? "V" + (cy - 12) + "Q" + x + " " + cy + " " + stop + " " + cy
            : "C" +
              bend +
              " " +
              y +
              " " +
              bend +
              " " +
              cy +
              " " +
              stop +
              " " +
              cy;
          return (
            '<path d="M' +
            x +
            " " +
            y +
            d +
            '" fill="none" stroke="currentColor" stroke-width="' +
            width +
            '" opacity=".42"/>' +
            '<path d="M' +
            stop +
            " " +
            (cy - head) +
            "L" +
            end +
            " " +
            cy +
            "L" +
            stop +
            " " +
            (cy + head) +
            'Z" fill="currentColor"/>'
          );
        });
        this.querySelector("svg").innerHTML = paths.join("");
      }
    },
  );
}
