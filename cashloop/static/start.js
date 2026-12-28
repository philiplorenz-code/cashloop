// Independent of the application script so syntax errors are visible.
(() => {
  function failed(reason) {
    const box = document.getElementById("startup");
    if (!box) return;
    box.querySelector("p").textContent = reason;
  }
  window.addEventListener(
    "error",
    (event) => {
      if (
        event.target instanceof HTMLScriptElement ||
        event instanceof ErrorEvent
      )
        failed(
          "Startfehler S1. Das App-Skript konnte nicht ausgeführt werden. Öffne diese Seite direkt in Safari.",
        );
    },
    true,
  );
  setTimeout(
    () =>
      failed(
        "Startfehler S2. Der Start dauert ungewöhnlich lange. Teste die Verbindung zum Heimnetz.",
      ),
    15000,
  );
})();
