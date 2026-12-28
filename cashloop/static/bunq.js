let bunqState;
async function bankAction(action, body = {}) {
  if (
    action === "disconnect" &&
    !confirm(
      "Zugangsdaten in Cashloop löschen? Importierte Buchungen bleiben erhalten. Bitte Freigabe zusätzlich bei bunq widerrufen.",
    )
  )
    return;
  const result = await api("bunq/" + action, body);
  if (action === "authorize") {
    location.assign(result.url);
    return;
  }
  bunqState = result;
  if (action === "sync") await refresh();
  toast =
    action === "sync"
      ? result.added + " neue Buchungen."
      : "Bankzugang aktualisiert.";
}
function bunq() {
  const s = bunqState || {},
    button = (a, title) => B("bank-action:" + a, title);
  const secure =
    location.protocol === "https:" ||
    ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);
  return (
    head("bunq", B("profile", "Einstellungen", "link")) +
    block(
      noted(
        "Cashloop liest Konten, Salden und Zahlungen. Die OAuth-Freigabe bei bunq kann weitergehende Rechte umfassen. Prüfe sie vor dem Verbinden.",
      ) +
        (!secure
          ? noted("Bitte über HTTPS oder direkt auf dem Server öffnen.")
          : s.connected
            ? `<form id="bunqSelect"><h2>EUR-Konten</h2>${(s.accounts || []).map((a) => `<label class="row"><input type="checkbox" name="account" value="${esc(a.id)}" ${s.selected?.includes(a.id) ? "checked" : ""}><span>${esc(a.name)} · ${esc(a.iban)} · ${flowMoney(a.balance)}</span></label>`).join("") || noted("Keine aktiven EUR-Konten mit IBAN gefunden.")}${check("automatic", "Stündlich abrufen", s.automatic)}${save("Auswahl speichern")}</form>` +
              noted(
                "Erster Abruf bis zu 90 Tage. Änderungen der Auswahl vor dem Abruf speichern.",
              ) +
              (s.last
                ? pair("Letzter Abruf", esc(s.last) + " · " + s.added + " neu")
                : "") +
              (s.lastError ? noted(esc(s.lastError)) : "") +
              actions(
                button("accounts", "Konten aktualisieren"),
                s.selected?.length ? button("sync", "Jetzt abrufen") : "",
              )
            : (s.configured
                ? actions(button("authorize", "Bei bunq freigeben"))
                : "") +
              `<details ${s.configured ? "" : "open"}><summary>OAuth-Anwendung einrichten</summary>${noted("Diese Rücksprungadresse bei bunq hinterlegen")}<code>${esc(location.origin)}/auth/bunq</code><form id="bunqSetup">${textfield("bank-client", "Client-ID")}${textfield("bank-secret", "Client Secret", "password")}${save("Zugang speichern")}</form></details>`) +
        (s.configured
          ? actions(button("disconnect", "Verbindung löschen"))
          : ""),
      "lab-card",
    )
  );
}
