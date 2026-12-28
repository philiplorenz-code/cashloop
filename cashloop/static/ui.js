const app = document.querySelector("#app");
const paths = {
  network:
    "M5 10a2 2 0 1 0 0 4 2 2 0 1 0 0-4M7 12h3q2 0 2-3V7q0-2 2-2h6m-3-3 3 3-3 3M10 12q2 0 2 3v2q0 2 2 2h6m-3-3 3 3-3 3",

  filter: "M3 5h18M6 12h12M9 19h6",
  add: "M5 12h14M12 5v14",
  star: "M12 2l2.7 7.3L22 12l-7.3 2.7L12 22l-2.7-7.3L2 12l7.3-2.7Z",
  mail: "M2 5h20v14H2zM2 6l10 7L22 6",
};
const icon = (k) =>
  '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  paths[k] +
  '"/></svg>';
const logo =
  '<span class="logo" translate="no"><svg viewBox="0 0 42 32" fill="none" stroke-width="6"><ellipse cx="15" cy="16" rx="10" ry="13" transform="rotate(38 15 16)" stroke="#104d68"/><ellipse cx="27" cy="16" rx="10" ry="13" transform="rotate(38 27 16)" stroke="#6195ad"/></svg>cashloop</span>';
const escapeText = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const btn = (a, t, c = "") =>
  '<button type="button" class="' +
  c +
  '" data-go="' +
  a +
  '">' +
  t +
  "</button>";
const eur = (n) =>
  n.toLocaleString("de-DE", {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  }) + " €";
const pct = (n) =>
  n.toLocaleString("de-DE", { maximumFractionDigits: 1 }) + " %";
const art = (col = "#8bbdce", offset = 0) =>
  '<svg class="art" aria-hidden="true" viewBox="-156 -156 312 312">' +
  Array.from(
    { length: 42 },
    (_, i) =>
      '<ellipse cx="' +
      (29 + offset) +
      '" cy="0" rx="104" ry="' +
      (43 + offset) +
      '" fill="none" stroke="' +
      col +
      '" stroke-width="2.1" transform="rotate(' +
      i * 8.571 +
      ')"/>',
  ).join("") +
  "</svg>";
const months = "Jan Feb Mär Apr Mai Jun Jul Aug Sep Okt Nov Dez".split(" ");
const esc = escapeText,
  B = btn;
const short = (q) =>
  [
    q.scope,
    accountIndex.has(q.account)
      ? accountLabel(accountIndex.get(q.account))
      : [q.bank, q.account].filter((v) => v && v !== "Alle").join(" · "),
    q.accountTag,
    q.contact,
    q.role,
    q.party,
    q.category,
    q.type,
    q.code,
    q.min ? "ab " + eur(+q.min) : "",
  ]
    .filter((x) => x && x !== "Alle")
    .join(" · ");
const title = (q) => esc(short(q) || "Alle Buchungen");
function groupValues(q) {
  const t = totals(q),
    groups = new Map();
  for (const x of t.rows) {
    const key = {
      Monat: x.budgetMonth,
      Kategorie: x.c,
      Gegenpartei: x.p,
      Konto: accountLabel(x),
      Bank: x.bank,
      Kontakt: contactName(x.party, u.contactNames),
    }[q.group];
    if (
      (t.metric === "Einnahmen" && x.t === "Ausgabe") ||
      (t.metric === "Ausgaben" && x.t === "Einnahme")
    )
      continue;
    groups.set(
      key,
      (groups.get(key) || 0) +
        (x.t === "Ausgabe" && t.metric === "Überschuss" ? -x.n : x.n),
    );
  }
  return q.group === "Monat"
    ? [...groups].sort(([a], [b]) => a.localeCompare(b))
    : [...groups].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
}
const options = (id, list, value, label = id) =>
  `<select aria-label="${label}" data-key="${id}">${list.map((v) => `<option ${v === value ? "selected" : ""}>${esc(v)}</option>`).join("")}</select>`;
const periods = (q) =>
  `<select aria-label="Zeitraum" data-key="time">${times
    .map(
      (v) =>
        `<option value="${v}" ${v === q.time ? "selected" : ""}>${label(v)}</option>`,
    )
    .join("")}</select>`;
const field = (label, content) => `<label>${label}${content}</label>`;
const control = (key, label, values, d = draft) =>
  field(label, options(key, values, d[key], label));
const numeric = (id, label, v, max = 1000000, step = 1, min = 0) =>
  field(
    label,
    `<input type="number" inputmode="${step === 1 ? "numeric" : "decimal"}" id="${id}" name="${id}" autocomplete="off" required min="${min}" max="${max}" step="${step}" value="${v}">`,
  );
const input = (id, label, v) =>
  field(
    label,
    `<input id="${id}" name="${id}" required maxlength="180" pattern=".*\\S.*" value="${esc(v)}" autocomplete="off">`,
  );
const block = (content, cls = "") =>
  `<section class="card ${cls}">${content}</section>`;
const actions = (...a) =>
  a.some(Boolean) ? `<div class="row wrap gap">${a.join("")}</div>` : "";
const pair = (a, b) =>
  `<div class="spread item"><div>${a}</div><b>${b}</b></div>`;
const kpi = (title, v, sub = "") =>
  `<div class="label">${title}</div><div class="metric">${v}</div><small>${sub}</small>`;
const badge = (t) => `<span class="badge">${t}</span>`;
const noted = (t) => `<p class="hint gap">${t}</p>`;
const head = (text, buttons = "") =>
  `<div class="spread tools"><h1 id="page-title" tabindex="-1">${text}</h1>${buttons}</div>` +
  areaNavigation();
const grid = (a, b) => `<div class="grid gap">${a}${b}</div>`;
const stack = (...a) => `<div class="stack">${a.join("")}</div>`;
const save = (t) => `<button type="submit" class="primary">${t}</button>`;
const result = (q, t) => {
  return `<div class="result">${kpi(title(q) + " · " + esc(label(q.time)), t.rows.length ? eur(t.amount) : "–", t.rows.length ? t.metric + " · " + t.rows.length.toLocaleString("de-DE") + (t.rows.length === 1 ? " Buchung" : " Buchungen") : "Keine passenden Buchungen")}</div>`;
};
function bars(values) {
  const max = Math.max(1, ...values.map((v) => Math.abs(v[1])));
  return (
    values
      .map(
        ([l, n]) =>
          `<div class="bar"><div class="spread"><span>${esc(l)}</span><strong>${eur(n)}</strong></div><div class="rail"><i style="width:${(Math.abs(n) * 100) / max}%;background:${n < 0 ? "#d77b56" : "var(--chart-accent)"}"></i></div></div>`,
      )
      .join("") || noted("Keine passenden Werte")
  );
}
function amountBar(action, name, cents, peak, cls = "") {
  return B(
    action,
    `<span>${esc(name)}</span>
    <span class="category-track" aria-hidden="true"><i style="width:${Math.abs(cents) / peak * 100}%"></i></span>
    <b>${eur(cents / 100)}</b>`,
    "amount-bar " + cls + (cents < 0 ? " is-negative" : ""),
  );
}
function trend(values, labels, caption, compare = null) {
  const all = values.concat(compare || []),
    low = Math.min(...all),
    span = Math.max(...all) - low || 1;
  function path(v, alt) {
    const pts = v.map((n, i) => [
      (i * 360) / (v.length - 1),
      115 - ((n - low) * 100) / span,
    ]);
    const d = "M" + pts.map((p) => p.join(",")).join(" L");
    return (
      (alt ? "" : `<path d="${d}V132H0Z" fill="var(--accent-soft)"/>`) +
      `<path d="${d}" fill="none" stroke="${alt ? "var(--chart-secondary)" : "var(--accent)"}" stroke-width="${alt ? 2 : 3}" stroke-dasharray="${alt ? "5 5" : "none"}"/>` +
      (alt
        ? ""
        : pts
            .map(
              ([x, y], i) =>
                `<circle cx="${x}" cy="${y}" r="${i === v.length - 1 ? 4 : 2.5}" fill="var(--accent)"><title>${labels[i]} · ${eur(v[i])}</title></circle>`,
            )
            .join(""))
    );
  }
  return `<svg class="chart" role="img" aria-label="${caption}" viewBox="-5 0 370 135" preserveAspectRatio="none">${[15, 48, 81, 114].map((y) => `<path d="M0 ${y}h360" stroke="var(--line)" stroke-dasharray="3 4"/>`).join("")}${compare ? path(compare, true) : ""}${path(values, false)}</svg><div class="spread chartlabels">${labels.map((v, i) => (i === 0 || i === labels.length - 1 || (i % 3 === 0 && i < labels.length - 2) ? "<span>" + v + "</span>" : "")).join("")}</div>`;
}

function motif(color, index) {
  const draw = (shape) =>
    '<svg class="art" aria-hidden="true" viewBox="-156 -156 312 312" fill="' +
    color +
    '">' +
    shape +
    "</svg>";
  const repeat = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join("");
  if (index === 1)
    return draw(
      repeat(
        36,
        (i) =>
          '<rect x="-7" y="-146" height="' +
          (90 + 28 * Math.sin(i * 0.35)) +
          '" width="14" rx="7" transform="rotate(' +
          10 * i +
          ')"/>',
      ),
    );
  if (index === 2)
    return draw(
      repeat(
        11,
        (i) =>
          '<rect x="-125" y="-125" width="250" height="250" rx="42" stroke="' +
          color +
          '" stroke-width="5" fill="none" transform="rotate(' +
          i * 9 +
          ") scale(" +
          (1 - i * 0.075) +
          ')"/>',
      ),
    );
  if (index === 3)
    return draw(
      repeat(
        16,
        (i) =>
          '<ellipse rx="14" ry="78" cy="-72" transform="rotate(' +
          i * 22.5 +
          ')"/>',
      ),
    );
  return art(color);
}
