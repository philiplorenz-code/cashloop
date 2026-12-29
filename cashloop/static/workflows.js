let workflowTimer;
const workflowLabels = {
  bunq: "bunq",
  articles: "Notion · Artikel",
  paperless: "Paperless",
  lexware: "Rechnungsimport",
  "push-inbox": "Importmeldung",
};
const workflowStates = {
  queued: "Eingeplant",
  running: "Läuft",
  done: "Abgeschlossen",
  failed: "Prüfen",
};
async function mountWorkflows() {
  clearTimeout(workflowTimer);
  const target = document.getElementById("automation-runs");
  if (!target) return;
  if (!target.textContent.trim()) target.textContent = "Läufe werden geladen …";
  try {
    const info = await api("workflows", undefined, AbortSignal.timeout(10000));
    if (!target.isConnected) return;
    const runRows = info.runs
      .map((run) => {
        const date = new Date((run.finished || run.created) * 1000);
        return (
          "<li><div><b>" +
          esc(workflowLabels[run.kind] || run.kind) +
          "</b><small>" +
          date.toLocaleString("de-DE", {
            dateStyle: "short",
            timeStyle: "short",
          }) +
          "</small></div><div><b>" +
          esc(workflowStates[run.status] || run.status) +
          "</b><small>" +
          esc(
            run.message ||
              (run.attempt
                ? "Versuch " + run.attempt
                : "Wartet auf Ausführung"),
          ) +
          "</small></div></li>"
        );
      })
      .join("");
    const card = (name, note, controls) =>
      "<div><h3>" +
      name +
      "</h3><small>" +
      note +
      "</small>" +
      controls +
      "</div>";
    const open =
      target.querySelector("details")?.open ||
      info.runs.some((run) => run.status === "failed");
    target.innerHTML =
      '<div class="wf-controls">' +
      card(
        "bunq",
        info.bunqSchedule && info.bunqReady
          ? "Stündlich"
          : info.bunqReady
            ? "Bei Bedarf"
            : "Kontoauswahl fehlt",
        info.bunqReady
          ? B("workflow-bunq", "Synchronisieren") +
              (info.runs.some(
                (run) => run.kind === "bunq" && run.status === "done",
              )
                ? B("workflow-ledger", "Buchungen neu laden", "link")
                : "")
          : B("bunq", "bunq verbinden", "link"),
      ) +
      card(
        "Paperless",
        info.paperSchedule && state.connections.paper
          ? "Alle sechs Stunden"
          : "Bei Bedarf",
        state.connections.paper
          ? actions(
              B("workflow-paperless", "Dokumentabruf prüfen"),
              B(
                "workflow-paper-schedule",
                info.paperSchedule
                  ? "Zeitplan ausschalten"
                  : "Zeitplan einschalten",
                "link",
              ),
            )
          : B("profile", "Paperless verbinden", "link"),
      ) +
      card(
        "Lexware Office",
        "Ausgangsrechnungen aus dem regulären CSV-Export",
        B("invoices", "Rechnungen abgleichen", "link"),
      ) +
      '</div><details class="wf-history" ' +
      (open ? "open" : "") +
      "><summary>Letzte Läufe · " +
      info.runs.length +
      "</summary>" +
      (runRows ? "<ul>" + runRows + "</ul>" : noted("Bisher keine Läufe.")) +
      "</details>";
    if (
      info.runs.some(
        (run) => run.status === "queued" || run.status === "running",
      )
    ) {
      workflowTimer = setTimeout(mountWorkflows, 12000);
    }
  } catch {
    if (target.isConnected)
      target.innerHTML =
        noted("Die Laufhistorie konnte nicht geladen werden.") +
        B("workflow-refresh", "Erneut laden", "link");
  }
}
