function backtestFunding(rows, period, start, planned, paymentDay, source) {
  const relevant = rows.filter((b) => b.day.startsWith(period));
  if (!relevant.length) return null;
  const regular = relevant.filter(
    (b) => b.type === "regular" && (!source || b.counterAcct === source),
  );
  const other = relevant.filter(
    (b) => b.type !== "extra" && !regular.includes(b),
  );
  const baseline = [...other, ...regular];
  const day = liquidityMonthDay(period, paymentDay);
  const modeled = [...other, { day, amount: planned, type: "regular" }];
  function evaluate(list) {
    const path = leisurePath(list, start);
    const changes = new Map(path.days.map((d) => [d.day, d.without]));
    let balance = start,
      negative = 0;
    for (
      let d = period + "-01";
      d.startsWith(period);
      d = liquidityShift(d, 1)
    ) {
      if (changes.has(d)) balance = changes.get(d);
      if (balance < 0) negative++;
    }
    return {
      negative,
      first: path.first?.day || "",
      low: Math.min(start, path.low?.without ?? start),
    };
  }
  return {
    baseline: evaluate(baseline),
    plan: evaluate(modeled),
    extra: relevant.filter((b) => b.type === "extra"),
    regular,
  };
}

function backtestDefaults() {
  const accounts = flowAccounts();
  const target = leisureAccount(accounts);
  return {
    ...u.fundingTest,
    acct: accounts.has(u.fundingTest?.acct)
      ? u.fundingTest.acct
      : target?.acct || "",
  };
}
function fundingBacktest() {
  const opts = backtestDefaults(),
    accounts = flowAccounts();
  if (!accounts.size) return "";
  const acct = accounts.get(opts.acct);
  const rows = acct ? leisureLedger(acct.acct) : [];
  const current = month(state.today);
  const months = Array.from({ length: 3 }, (_, i) => shift(current, i - 3));
  const fundingSources = [
    ...new Set(
      rows
        .filter((b) => b.type === "regular" && accounts.has(b.counterAcct))
        .map((b) => b.counterAcct),
    ),
  ];
  const day = opts.day ?? 1,
    start = opts.start ?? 0,
    amount = opts.amount ?? 0;
  const inputs =
    field(
      "Zielkonto",
      '<select id="funding-account" name="acct" required><option value="">Konto auswählen</option>' +
        flowAccountOptions(accounts, acct?.acct, false) +
        "</select>",
    ) +
    field(
      "Regelmäßige Eingänge ersetzen",
      '<select name="source"><option value="">Von allen Herkunftskonten</option>' +
        fundingSources
          .map(
            (id) =>
              '<option value="' +
              esc(id) +
              '" ' +
              (opts.source === id ? "selected" : "") +
              ">" +
              esc(accountLabel(accounts.get(id))) +
              "</option>",
          )
          .join("") +
        "</select>",
    ) +
    numeric(
      "funding-amount",
      "Neuer Monatsbetrag (€)",
      amount / 100,
      10000000,
      0.01,
    ) +
    numeric("funding-day", "Tag der Einzahlung", day, 31, 1, 1) +
    numeric(
      "funding-start",
      "Startguthaben am Monatsersten (€)",
      start / 100,
      10000000,
      0.01,
    );
  const result =
    !acct || opts.amount == null
      ? ""
      : months
          .map((period) => {
            const report = backtestFunding(
              rows,
              period,
              start,
              amount,
              day,
              opts.source,
            );
            if (
              !report ||
              rows[0]?.day > period + "-01" ||
              rows.at(-1)?.day < liquidityMonthDay(period, 31)
            )
              return pair(
                label(period),
                "Kontodaten für den ganzen Monat fehlen",
              );
            const { regular, extra, baseline, plan } = report;
            return (
              `<details class="funding-month"><summary><span class="funding-period">${label(period)}</span>
                <span class="funding-bars" aria-hidden="true"><i style="width:${(baseline.negative / 31) * 100}%"></i><i style="width:${(plan.negative / 31) * 100}%"></i></span>
                <span class="funding-delta"><strong>${baseline.negative} → ${plan.negative}</strong><small>Tage unter 0 €</small></span></summary>` +
              pair(
                "Tiefpunkt bisher → Plan",
                flowMoney(baseline.low) + " → " + flowMoney(plan.low),
              ) +
              pair(
                "Regelmäßige Eingänge ersetzt",
                flowMoney(flowAmount(regular)),
              ) +
              pair(
                "Tatsächlich zusätzlich überwiesen",
                flowMoney(flowAmount(extra)),
              ) +
              (plan.first
                ? noted(
                    "Im Plan erstmals unter 0 € am " +
                      contactDay(plan.first) +
                      ".",
                  )
                : noted("Der Plan deckt die erfassten Tagesenden ab.")) +
              flowList(extra, (b) => b.category) +
              "</details>"
            );
          })
          .join("");
  return block(
    `
    <div class="funding-header"><h2>Daueraufträge im Rücktest</h2>
      <p>Vergleiche regelmäßige Einzahlungen mit deinem neuen Monatsbetrag.</p>
    </div>
    <div class="funding-layout">
      <form id="funding-test"><div class="form">${inputs}</div>${save("Drei Monate auswerten")}</form>
      <section class="funding-results" aria-label="Monatsvergleich">
        <h3>Die letzten drei Monate</h3>${
          result
            ? '<div class="funding-legend"><span>Bisher</span><span>Dein Plan</span></div>' +
              result
            : noted(
                "Wähle ein Konto und einen Betrag, um beide Verläufe zu vergleichen.",
              )
        }
        <p class="hint">Beide Verläufe verwenden dasselbe Startguthaben. Die Modellrechnung blendet zusätzliche Einzahlungen aus.</p>
      </section>
    </div>`,
    "finance-focus funding-panel gap",
  );
}

function saveFundingBacktest(form) {
  const submitted = new FormData(form),
    acct = submitted.get("acct");
  if (!flowAccounts().has(acct)) throw Error("Wähle ein Zielkonto.");
  const day = num("funding-day"),
    amount = Math.round(num("funding-amount") * 100),
    start = Math.round(num("funding-start") * 100);
  if (
    !Number.isInteger(day) ||
    day < 1 ||
    day > 31 ||
    ![amount, start].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e9)
  )
    throw Error("Prüfe Betrag, Startguthaben und Einzahlungstag.");
  const selection = submitted.get("source");
  const source = leisureLedger(acct).some(
    (b) => b.type === "regular" && b.counterAcct === selection,
  )
    ? selection
    : "";
  u.fundingTest = { acct, day, amount, start, source };
}

app.addEventListener("change", (e) => {
  if (e.target.id !== "funding-account") return;
  const control = e.target.form.elements.source;
  const accounts = flowAccounts();
  const ids = [
    ...new Set(
      leisureLedger(e.target.value)
        .filter((b) => b.type === "regular" && accounts.has(b.counterAcct))
        .map((b) => b.counterAcct),
    ),
  ];
  control.replaceChildren(
    new Option("Von allen Herkunftskonten", ""),
    ...ids.map((id) => new Option(accountLabel(accounts.get(id)), id)),
  );
});
