function pushSettings() {
  return head("Benachrichtigungen") + block(
    `<h2>Push auf diesem Gerät</h2>
      <p class="hint">Auf dem iPhone öffnest du Cashloop zuerst in Safari. Wähle im Teilen-Menü „Zum Home-Bildschirm“ und aktiviere „Als Web-App öffnen“, falls diese Option angezeigt wird. Öffne anschließend Cashloop über sein Symbol.</p>
      <div id="push-controls"></div>
      ${B("health","Finanzcheck · Warnungen einstellen","link gap")}
      <p class="hint" id="push-status" role="status">Gerät wird geprüft …</p>`,
    "push-settings",
  );
}

async function pushEndpoint() {
  try {
    const worker = await navigator.serviceWorker?.getRegistration("/push-worker.js");
    return (await worker?.pushManager.getSubscription())?.endpoint || "";
  } catch {
    return "";
  }
}

async function mountPush() {
  const panel = document.querySelector("#push-controls");
  const status = document.querySelector("#push-status");
  if (!panel) return;
  if (!window.isSecureContext || !("serviceWorker" in navigator) ||
      !("PushManager" in window) || !("Notification" in window)) {
    status.textContent = "Push ist hier nicht verfügbar. Öffne die HTTPS-Adresse in einem unterstützten Browser oder als installierte iPhone-Web-App.";
    return;
  }

  let registration, applicationServerKey, subscription;
  let enabled = false, imports = true, working = false, timer;
  const device = (action, body) => api("push/" + action, body, AbortSignal.timeout(12000));
  const refreshDevice = async () => {
    subscription = await registration.pushManager.getSubscription();
    const settings = subscription ? await device("status", { endpoint: subscription.endpoint }) : null;
    enabled = Boolean(settings?.enabled);
    imports = settings?.imports ?? true;
  };

  function draw() {
    // All values here are capability flags or fixed labels.
    const unavailable = Notification.permission === "denied";
    panel.innerHTML = `<label class="row push-preference">
      <input type="checkbox" id="push-imports" ${imports ? "checked" : ""} ${working ? "disabled" : ""}>
      Bei neuen Finanzguru-Buchungen und Kassenbons benachrichtigen
      </label>
      <div class="row wrap gap">
      ${enabled
        ? `<button type="button" class="primary" data-push="test" ${unavailable || working ? "disabled" : ""}>Testnachricht senden</button>
           <button type="button" data-push="disable" ${working ? "disabled" : ""}>Auf diesem Gerät deaktivieren</button>`
        : `<button type="button" class="primary" data-push="enable" ${unavailable || working ? "disabled" : ""}>Push aktivieren</button>`}
      </div>`;
  }
  try {
    const ready = async () => {
      const current = await navigator.serviceWorker.register("/push-worker.js");
      return current.active ? current : navigator.serviceWorker.ready;
    };
    const [worker, keys] = await Promise.all([
      Promise.race([
        ready(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error("Der Browser konnte Push nicht vorbereiten.")), 8000);
        }),
      ]),
      api("push", undefined, AbortSignal.timeout(10000)),
    ]);
    registration = worker;
    applicationServerKey = Uint8Array.from(
      atob(keys.publicKey.replaceAll("-", "+").replaceAll("_", "/")),
      (byte) => byte.charCodeAt(0),
    );
    await refreshDevice();
    status.textContent = Notification.permission === "denied"
      ? "Die Berechtigung ist gesperrt. Erlaube Cashloop-Mitteilungen in den Systemeinstellungen oder den Website-Einstellungen."
      : enabled ? "Push ist auf diesem Gerät aktiv." : "Push ist auf diesem Gerät aus.";
    draw();
  } catch {
    status.textContent = "Push konnte nicht geladen werden. Öffne diese Ansicht erneut.";
    return;
  } finally {
    clearTimeout(timer);
  }
  panel.addEventListener("change", async (event) => {
    if (event.target.id !== "push-imports") return;
    const previous = imports;
    imports = event.target.checked;
    if (!enabled) return;
    working = true;
    draw();
    try {
      await device("preferences", { endpoint: subscription.endpoint, imports });
      status.textContent = imports ? "Importmeldungen sind eingeschaltet." : "Importmeldungen sind ausgeschaltet.";
    } catch (error) {
      imports = previous;
      status.textContent = error.message;
    } finally {
      working = false;
      draw();
      panel.querySelector("#push-imports")?.focus({ preventScroll: true });
    }
  });
  panel.addEventListener("click", async (event) => {
    const action = event.target.closest("[data-push]")?.dataset.push;
    if (!action || working) return;
    working = true;
    draw();
    try {
      if (action === "enable") {
        // Calling subscribe directly from the click preserves the iPhone's user gesture.
        subscription ??= await registration.pushManager.subscribe({
          userVisibleOnly: true, applicationServerKey,
        });
        await device("enable", { ...subscription.toJSON(), imports });
        enabled = true;
        status.textContent = "Push ist aktiv. Sende eine Testnachricht, um dieses Gerät zu prüfen.";
      } else if (action === "test") {
        await device("test", { endpoint: subscription.endpoint });
        status.textContent = "Der Push-Dienst hat die Testnachricht angenommen.";
      } else if (action === "disable") {
        await device("disable", { endpoint: subscription.endpoint });
        enabled = false;
        await subscription.unsubscribe();
        subscription = null;
        status.textContent = "Push ist auf diesem Gerät aus.";
      }
    } catch (error) {
      if (error.status === 410) {
        enabled = false;
        await subscription?.unsubscribe().catch(() => {});
        subscription = null;
      }
      status.textContent = error.name === "NotAllowedError"
        ? "Der Browser hat Push nicht erlaubt. Öffne Cashloop am iPhone über den Home-Bildschirm und prüfe die Mitteilungseinstellungen."
        : error.message;
    } finally {
      working = false;
      draw();
      const focus = panel.querySelector(`[data-push="${action}"]:not(:disabled)`) ||
        panel.querySelector("[data-push]:not(:disabled)");
      focus?.focus({ preventScroll: true });
    }
  });
}
