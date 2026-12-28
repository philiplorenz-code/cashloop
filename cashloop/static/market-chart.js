// Each figure owns its data. A detached chart (e.g. after changing accounts)
// is eligible for collection along with its cached coordinates.
const marketChart = (() => {
  const layouts = new WeakMap();
  const ranges = [
    [1, "1 M"],
    [3, "3 M"],
    [12, "1 J"],
    [36, "3 J"],
    [0, "Alles"],
  ];
  let sequence = 0;
  const compact = new Intl.NumberFormat("de-DE", {
    notation: "compact",
    maximumSignificantDigits: 4,
  });
  const price = new Intl.NumberFormat("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  });
  const formatValue = (n, kind) =>
    !Number.isFinite(n)
      ? "Keine Daten"
      : kind === "percent"
        ? n.toLocaleString("de-DE", { maximumFractionDigits: 2 }) + " %"
        : Math.abs(n) < 1 && n !== 0
          ? price.format(n) + " €"
          : eur(n);

  function cutoff(end, months) {
    if (!months) return -Infinity;
    const d = new Date(end);
    const y = d.getUTCFullYear(),
      m = d.getUTCMonth() - months;
    const day = Math.min(
      d.getUTCDate(),
      new Date(Date.UTC(y, m + 1, 0)).getUTCDate(),
    );
    return Date.UTC(y, m, day);
  }
  function project(series, months, rebase = false) {
    const from = cutoff(series.at(-1)[0], months);
    const rows = series.filter(([day]) => day >= from);
    if (rebase && months) {
      const initial = rows[0].slice();
      for (const row of rows)
        for (const i of [1, 2]) {
          row[i] =
            initial[i] != null && initial[i] > -100 && row[i] != null
              ? 100 * ((100 + row[i]) / (100 + initial[i]) - 1)
              : null;
        }
    }
    const first = rows[0][0],
      span = rows.at(-1)[0] - first;
    let low = Infinity,
      high = -Infinity;
    for (const [, a, b] of rows) {
      for (const v of [a, b])
        if (Number.isFinite(v)) {
          low = Math.min(low, v);
          high = Math.max(high, v);
        }
    }
    const empty = !Number.isFinite(low);
    if (empty) {
      low = 0;
      high = 1;
    }
    if (low === high) {
      const pad = Math.abs(low) * 0.02 || 1;
      low -= pad;
      high += pad;
    }
    return {
      rows,
      low,
      high,
      empty,
      x: (day) => (span ? (100 * (day - first)) / span : 50),
      y: (v) => 95 - (90 * (v - low)) / (high - low),
    };
  }
  const dateText = (ms) => contactDay(new Date(ms).toISOString().slice(0, 10));
  function readout(row, kind, legend) {
    const [day, a, b] = row;
    return (
      `<span><b>${formatValue(a, kind)}</b> <time>${dateText(day)}</time></span>` +
      (legend
        ? `<span class="mc-ref">${esc(legend)} · ${formatValue(b, kind)}</span>`
        : "")
    );
  }
  function ariaText([day, a, b], kind, legend) {
    return (
      dateText(day) +
      ", " +
      formatValue(a, kind) +
      (legend ? ", " + legend + " " + formatValue(b, kind) : "")
    );
  }
  function plot(layout, kind, legend, id) {
    const { rows, x, y, low, high, empty } = layout;
    // A missing price splits both the stroke and the area underneath it.
    function paths(key, fill) {
      let line = "",
        area = "",
        start = null,
        last;
      const close = () => {
        if (start !== null) area += `L${last} 100H${start}Z`;
        start = null;
      };
      for (const row of rows) {
        if (!Number.isFinite(row[key])) {
          close();
          continue;
        }
        last = (x(row[0]) * 10).toFixed(2);
        const point = `${last} ${(y(row[key]) * 2).toFixed(2)}`;
        const command = (start === null ? "M" : "L") + point;
        line += command + (start === null ? "h0.001" : "");
        area += command;
        start ??= last;
      }
      close();
      return (
        (fill ? `<path fill="url(#${id})" d="${area}"/>` : "") +
        `<path class="mc-line${fill ? "" : " mc-comparison"}" vector-effect="non-scaling-stroke" d="${line}"/>`
      );
    }
    const tick =
      high - low < Math.max(Math.abs(high), Math.abs(low)) * 0.001
        ? price
        : compact;
    const axis = empty
      ? ""
      : [high, (high + low) / 2, low]
          .map(
            (v, i) =>
              `<span style="top:${5 + i * 45}%">${tick.format(v)}${kind === "percent" ? "%" : ""}</span>`,
          )
          .join("");
    const last = rows.at(-1);
    const value = readout(last, kind, legend);
    return `<div class="mc-readout">${value}</div>
      <div class="mc-graph">
        <div class="mc-axis" aria-hidden="true">${axis}</div>
        <div class="mc-plot" role="slider" tabindex="0" aria-label="Stichtag" aria-valuemin="0" aria-valuemax="${rows.length - 1}" aria-valuenow="${rows.length - 1}" aria-valuetext="${esc(ariaText(last, kind, legend))}">
          <svg aria-hidden="true" viewBox="0 0 1000 200" preserveAspectRatio="none">
            <defs><linearGradient id="${id}" x1="0%" y1="0%" x2="0%" y2="100%"><stop stop-color="var(--chart-accent)" stop-opacity=".24"/><stop offset="100%" stop-color="var(--chart-accent)" stop-opacity=".02"/></linearGradient></defs>
            <path vector-effect="non-scaling-stroke" d="M0 10H1000M0 100H1000M0 190H1000" stroke="var(--line)" stroke-dasharray="3 4"/>
            ${paths(1, true)}${legend ? paths(2, false) : ""}
          </svg>
          <div class="mc-pointer" style="--marker-position:${x(last[0]) / 100}"><i ${last[1] === null ? "hidden" : 'style="top:' + y(last[1]) + '%"'}></i></div>
        </div>
      </div>
      <div class="mc-dates" aria-hidden="true"><span>${dateText(rows[0][0])}</span>${rows.length > 1 ? `<span>${dateText(last[0])}</span>` : ""}</div>
      ${rows.some((r) => r[1] === null) ? "<small>Für einzelne Zeitpunkte fehlen Daten.</small>" : ""}`;
  }
  function getLayout(root) {
    if (!layouts.has(root))
      layouts.set(root, project(JSON.parse(root.dataset.mcSeries), 0));
    return layouts.get(root);
  }
  function selectPoint(node, index) {
    const root = node.closest(".market-chart");
    const { rows, x, y } = getLayout(root);
    const i = Math.max(0, Math.min(rows.length - 1, index));
    if (+node.getAttribute("aria-valuenow") === i) return;
    const [day, a] = rows[i];
    const cursor = node.querySelector(".mc-pointer");
    cursor.style.setProperty("--marker-position", x(day) / 100);
    cursor.firstChild.hidden = a === null;
    if (a !== null) cursor.firstChild.style.top = y(a) + "%";
    const text = root.querySelector(".mc-readout");
    text.innerHTML = readout(rows[i], root.dataset.kind, root.dataset.legend);
    node.setAttribute("aria-valuenow", i);
    node.setAttribute(
      "aria-valuetext",
      ariaText(rows[i], root.dataset.kind, root.dataset.legend),
    );
  }
  function scrub(e) {
    const node = e.target.closest(".mc-plot");
    if (!node || !e.isPrimary) return;
    const { rows, x } = getLayout(node.closest(".market-chart"));
    const bounds = node.querySelector("svg").getBoundingClientRect();
    const target = (100 * (e.clientX - bounds.left)) / bounds.width;
    let left = 0,
      right = rows.length - 1;
    while (left < right) {
      const m = (left + right) >> 1;
      if (x(rows[m][0]) < target) left = m + 1;
      else right = m;
    }
    if (left && target - x(rows[left - 1][0]) < x(rows[left][0]) - target)
      left--;
    selectPoint(node, left);
  }
  app.addEventListener("pointerdown", scrub);
  app.addEventListener("pointermove", scrub);
  app.addEventListener("keydown", (e) => {
    if (!e.target.matches(".mc-plot")) return;
    const i = +e.target.getAttribute("aria-valuenow");
    const move = {
      ArrowRight: i + 1,
      ArrowUp: i + 1,
      ArrowLeft: i - 1,
      ArrowDown: i - 1,
      Home: 0,
      End: Infinity,
      PageDown: i - 10,
      PageUp: i + 10,
    };
    if (Object.hasOwn(move, e.key)) {
      e.preventDefault();
      selectPoint(e.target, move[e.key]);
    }
  });
  app.addEventListener("click", (e) => {
    const button = e.target.closest("[data-mc-months]");
    if (!button) return;
    const root = button.closest(".market-chart");
    const layout = project(
      JSON.parse(root.dataset.mcSeries),
      +button.dataset.mcMonths,
      root.dataset.kind === "percent",
    );
    layouts.set(root, layout);
    root
      .querySelectorAll("[data-mc-months]")
      .forEach((b) => b.setAttribute("aria-pressed", b === button));
    root.querySelector(".mc-body").innerHTML = plot(
      layout,
      root.dataset.kind,
      root.dataset.legend,
      root.dataset.gradient,
    );
  });
  return function marketChart(
    points,
    title,
    format = "eur",
    benchmarkTitle = "Vergleich",
  ) {
    const rows = points
      .map(({ date, value, benchmark }) => [
        Date.parse(date),
        Number.isFinite(value) ? value : null,
        Number.isFinite(benchmark) ? benchmark : null,
      ])
      .filter((p) => Number.isFinite(p[0]))
      .sort((a, b) => a[0] - b[0]);
    const heading = `<figcaption>${esc(title)}</figcaption>`;
    if (!rows.some((r) => r[1] !== null))
      return `<figure class="market-chart">${heading}<p class="hint">Keine Werte im Zeitraum.</p></figure>`;
    const id = "mc-fill-" + ++sequence;
    const legend = rows.some((r) => r[2] !== null) ? benchmarkTitle : "";
    const buttons = ranges.filter(
      ([n]) => !n || rows[0][0] < cutoff(rows.at(-1)[0], n),
    );
    return `<figure class="market-chart" data-kind="${esc(format)}" data-legend="${esc(legend)}" data-gradient="${id}" data-mc-series="${JSON.stringify(rows)}">
      ${heading}
      ${buttons.length > 1 ? `<div class="mc-period" role="group" aria-label="Zeitraum">${buttons.map(([n, label]) => `<button type="button" aria-pressed="${!n}" data-mc-months="${n}">${label}</button>`).join("")}</div>` : ""}
      <div class="mc-body">${plot(project(rows, 0), format, legend, id)}</div>
    </figure>`;
  };
})();
