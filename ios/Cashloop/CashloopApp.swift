import SwiftUI
import WebKit
import LocalAuthentication

private extension Backup {
    static func store() throws -> KeychainItem {
        // The app identifier is a private access group, unlike the default upload group.
        guard let group = Bundle.main.object(forInfoDictionaryKey: "CashloopPrivateGroup") as? String,
              !group.isEmpty else { throw ImportFailure("Die private Schlüsselbundgruppe fehlt.") }
        return KeychainItem(account: "backup", syncGroup: group)
    }

    static func load() throws -> Backup? {
        guard let data = try store().read() else { return nil }
        return try JSONDecoder().decode(Backup.self, from: data).validated()
    }

    func save() throws { try Self.store().write(JSONEncoder().encode(validated())) }
}

@main
struct CashloopApp: App {
    var body: some Scene {
        WindowGroup { CashloopView() }
    }
}

private struct CashloopView: View {
    @State private var server: URL? = {
        if let saved = try? Connection.load() {
            UserDefaults.standard.set(saved.server.absoluteString, forKey: "server")
            return saved.server
        }
        let host = UserDefaults.standard.string(forKey: "server")
            ?? (try? Backup.load())?.server.absoluteString
            ?? Bundle.main.object(forInfoDictionaryKey: "CashloopServer") as? String ?? ""
        return try? CashloopServer.address(host)
    }()
    @State private var address = ""
    @State private var problem: String?
    @State private var editing = false
    @State private var deleting = false

    var body: some View {
        Group {
            if let server, !editing {
                CashloopWeb(server: server) {
                    address = server.absoluteString
                    editing = true
                }
                .ignoresSafeArea(.keyboard, edges: .bottom)
                .background(Color.white.ignoresSafeArea())
                .preferredColorScheme(.light)
            } else {
                NavigationStack {
                    Form {
                        Section {
                            TextField("HTTPS-Adresse", text: $address)
                                .keyboardType(.URL)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                            Button("Cashloop öffnen") {
                                do {
                                    let target = try CashloopServer.address(address)
                                    if let server, !CashloopServer.accepts(target, server: server) {
                                        try Connection.remove()
                                    }
                                    UserDefaults.standard.set(target.absoluteString, forKey: "server")
                                    server = target
                                    problem = nil
                                    editing = false
                                } catch { problem = error.localizedDescription }
                            }
                            if let problem { Text(problem).foregroundStyle(.red) }
                        } footer: {
                            Text("Verwende nur deinen eigenen Cashloop-Server. Ein Serverwechsel entfernt den lokalen Upload-Schlüssel.")
                        }
                        Section("iCloud-Schlüsselbund") {
                            Button("Gesicherte Serveradresse einsetzen") {
                                do {
                                    guard let backup = try Backup.load() else {
                                        throw ImportFailure("Keine Sicherung verfügbar. Prüfe die iCloud-Synchronisierung.")
                                    }
                                    address = backup.server.absoluteString
                                    problem = nil
                                } catch { problem = error.localizedDescription }
                            }
                            Button("Sicherung löschen", role: .destructive) { deleting = true }
                                .confirmationDialog("Sicherung auf allen synchronisierten Geräten löschen?",
                                                    isPresented: $deleting, titleVisibility: .visible) {
                                    Button("Sicherung löschen", role: .destructive) {
                                        do {
                                            try Backup.store().remove()
                                            problem = nil
                                        } catch { problem = error.localizedDescription }
                                    }
                                }
                        }
                        if server != nil { Button("Abbrechen") { editing = false } }
                    }
                    .navigationTitle("Cashloop")
                }
            }
        }
        .tint(Color(red: 0.1, green: 0.46, blue: 0.56))
    }
}

private struct CashloopWeb: UIViewRepresentable {
    let server: URL
    let editServer: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.defaultWebpagePreferences.preferredContentMode = .mobile
        let scripts = config.userContentController
        scripts.add(context.coordinator, contentWorld: .defaultClient, name: "cashloop")
        let css = Bundle.main.url(forResource: "Phone", withExtension: "css")
            .flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""
        scripts.addUserScript(WKUserScript(source: """
            const bridge = window.webkit.messageHandlers.cashloop;
            const style = document.createElement("style");
            style.textContent = `\(css)`;
            document.head.append(style);

            const viewport = window.visualViewport;
            function updateKeyboard() {
                const root = document.documentElement;
                const open = viewport.scale === 1 && innerHeight - viewport.height > 100;
                root.classList.toggle("ios-keyboard", open);
                root.style.setProperty("--keyboard-viewport", viewport.height + "px");
            }
            viewport.addEventListener("resize", updateKeyboard);
            updateKeyboard();

            document.addEventListener("click", event => {
                if (!event.isTrusted || !event.target.closest('button[data-go="phone"]')) return;
                event.preventDefault();
                event.stopImmediatePropagation();
                bridge.postMessage("sharing");
            }, true);
            function showServer() {
                const login = document.querySelector("form#login");
                if (!login || login.querySelector(".ios-server")) return;
                const button = document.createElement("button");
                button.type = "button";
                button.className = "link ios-server";
                button.textContent = location.host + " · Server ändern";
                button.onclick = event => { if (event.isTrusted) bridge.postMessage("server"); };
                login.append(button);
                if (!login.querySelector('[autocomplete="current-password"]')) return;
                const save = button.cloneNode();
                save.textContent = "Anmelden und Zugang sichern";
                save.type = "submit";
                login.addEventListener("submit", event => {
                    if (app.classList.contains("busy")) return;
                    if (event.isTrusted && event.submitter === save) {
                        bridge.postMessage({name: login.elements.username.value.trim(), password: login.elements.password.value});
                    } else {
                        bridge.postMessage("cancelSave");
                    }
                });
                const restore = button.cloneNode();
                restore.textContent = "Aus iCloud-Schlüsselbund ausfüllen";
                restore.onclick = event => { if (event.isTrusted) bridge.postMessage("restore"); };
                button.before(save, restore);
            }
            const app = document.getElementById("app");
            if (app) new MutationObserver(() => {
                if (app.querySelector(".error")) bridge.postMessage("cancelSave");
                showServer();
            }).observe(app, {childList:true});
            showServer();
            """, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient))
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = true
        web.scrollView.keyboardDismissMode = .interactive
        web.scrollView.refreshControl = UIRefreshControl()
        web.scrollView.refreshControl?.addTarget(context.coordinator, action: #selector(Coordinator.reload), for: .valueChanged)
        context.coordinator.web = web
        NotificationCenter.default.addObserver(context.coordinator, selector: #selector(Coordinator.refreshInbox),
                                                name: UIApplication.didBecomeActiveNotification, object: nil)
        web.load(URLRequest(url: server))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {}

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        let app: CashloopWeb
        weak var web: WKWebView?
        private var pending: [String: String]?

        init(_ app: CashloopWeb) { self.app = app }

        @objc func reload() { web?.reload() }

        @objc func refreshInbox() {
            guard let web, CashloopServer.accepts(web.url, server: app.server) else { return }
            web.evaluateJavaScript("""
                if (typeof state !== 'undefined' && state && ['home','inbox'].includes(page) &&
                    !Array.from(document.querySelectorAll('input[type=file]')).some(input => input.files.length) &&
                    !document.querySelector('form :focus')) {
                    void run(refresh);
                }
                """)
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.frameInfo.isMainFrame, let web, CashloopServer.accepts(web.url, server: app.server),
                  CashloopServer.accepts(message.frameInfo.request.url, server: app.server) else { return }
            if let login = message.body as? [String: String] {
                pending = login
                return
            }
            switch message.body as? String {
            case "cancelSave": pending = nil
            case "restore": Task { await restore(web) }
            case "server": app.editServer()
            case "sharing":
                let sheet = UIHostingController(rootView: SharingView(server: app.server, web: web))
                web.window?.rootViewController?.present(sheet, animated: true)
            default: break
            }
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            let url = action.request.url
            if CashloopServer.accepts(url, server: app.server), action.targetFrame != nil {
                decisionHandler(.allow)
                return
            }
            decisionHandler(.cancel)
            if action.navigationType == .linkActivated, let url, ["https", "http", "mailto"].contains(url.scheme) {
                UIApplication.shared.open(url)
            }
        }

        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            guard frame.isMainFrame, let root = webView.window?.rootViewController, root.presentedViewController == nil
            else { completionHandler(false); return }
            let alert = UIAlertController(title: "Cashloop", message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Abbrechen", style: .cancel) { _ in completionHandler(false) })
            alert.addAction(UIAlertAction(title: "Bestätigen", style: .default) { _ in completionHandler(true) })
            root.present(alert, animated: true)
        }

        private func notice(_ message: String) {
            let alert = UIAlertController(title: "iCloud-Schlüsselbund", message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .default))
            web?.window?.rootViewController?.present(alert, animated: true)
        }

        private func restore(_ web: WKWebView) async {
            do {
                guard let backup = try Backup.load(), CashloopServer.accepts(backup.server, server: app.server) else {
                    throw ImportFailure("Keine Sicherung für diesen Server. Prüfe die Synchronisierung oder wähle „Server ändern“.")
                }
                let reason = "Anmeldung für " + backup.name + " auf " + backup.server.absoluteString + " ausfüllen"
                guard try await LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason),
                      CashloopServer.accepts(web.url, server: backup.server) else { return }
                let filled = try await web.callAsyncJavaScript("""
                    const form = document.querySelector("form#login");
                    if (location.origin !== new URL(server).origin || !form?.querySelector('[autocomplete="current-password"]')) return false;
                    form.elements.username.value = username;
                    form.elements.password.value = password;
                    return true;
                    """, arguments: ["server": backup.server.absoluteString, "username": backup.name,
                                     "password": backup.password], in: nil, contentWorld: .defaultClient)
                if filled as? Bool != true { notice("Öffne die Anmeldung erneut.") }
            } catch let error as ImportFailure { notice(error.message) }
            catch { notice("Anmeldung konnte nicht ausgefüllt werden.") }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            webView.scrollView.refreshControl?.endRefreshing()
            guard let login = pending else { return }
            pending = nil
            Task {
                do {
                    guard CashloopServer.accepts(webView.url, server: app.server),
                          let name = try await webView.callAsyncJavaScript("""
                            const response = await fetch('/api/me', {cache:'no-store', redirect:'error'});
                            return (await response.json()).name;
                            """, contentWorld: .defaultClient) as? String,
                          let entered = login["name"], name.caseInsensitiveCompare(entered) == .orderedSame,
                          let password = login["password"], !password.isEmpty,
                          let root = webView.window?.rootViewController else { return }
                    let message = "Server, Benutzername und Passwort für " + name + " auf " + app.server.absoluteString +
                        " sowie zugeordnete Upload-Schlüssel sichern? Dies ersetzt die bisherige Sicherung. Für die Synchronisierung muss der iCloud-Schlüsselbund aktiv sein."
                    let alert = UIAlertController(title: "Zugang sichern?", message: message, preferredStyle: .alert)
                    alert.addAction(UIAlertAction(title: "Abbrechen", style: .cancel))
                    alert.addAction(UIAlertAction(title: "Sichern", style: .default) { _ in
                        do {
                            var backup = Backup(server: self.app.server, name: name, password: password)
                            if let local = try Connection.load(), local.account == name,
                               CashloopServer.accepts(local.server, server: backup.server) {
                                backup.upload = local
                            } else if let previous = try Backup.load(), previous.name == name,
                                      CashloopServer.accepts(previous.server, server: backup.server) {
                                backup.upload = previous.upload
                            }
                            try backup.save()
                            self.notice("Im Schlüsselbund gespeichert. Den Abschluss der iCloud-Synchronisierung kann Cashloop nicht prüfen.")
                        } catch { self.notice(error.localizedDescription) }
                    })
                    root.present(alert, animated: true)
                } catch { notice("Zugang konnte nicht gesichert werden.") }
            }
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            failed(webView, error)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            failed(webView, error)
        }

        private func failed(_ webView: WKWebView, _ error: Error) {
            pending = nil
            webView.scrollView.refreshControl?.endRefreshing()
            guard (error as NSError).code != NSURLErrorCancelled, let root = webView.window?.rootViewController,
                  root.presentedViewController == nil else { return }
            let alert = UIAlertController(title: "Cashloop nicht erreichbar", message: error.localizedDescription, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Erneut versuchen", style: .default) { _ in
                webView.load(URLRequest(url: self.app.server))
            })
            alert.addAction(UIAlertAction(title: "Server ändern", style: .default) { _ in self.app.editServer() })
            root.present(alert, animated: true)
        }
    }
}

private struct SharingView: View {
    let server: URL
    let web: WKWebView
    @Environment(\.dismiss) private var dismiss
    @State private var connection: Connection?
    @State private var user = ""
    @State private var hasKey = false
    @State private var savedUpload: Connection?
    @State private var manualKey = ""
    @State private var replacing = false
    @State private var busy = false
    @State private var problem: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text(server.absoluteString).font(.footnote)
                    if let connection {
                        Label("Teilen aktiviert", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
                        if let account = connection.account { LabeledContent("Zielkonto", value: account) }
                        Button("Auf diesem iPhone deaktivieren", role: .destructive) {
                            do {
                                try Connection.remove()
                                self.connection = nil
                                problem = nil
                            } catch { problem = error.localizedDescription }
                        }
                    } else if !user.isEmpty {
                        LabeledContent("Angemeldet als", value: user)
                        if hasKey {
                            if let savedUpload {
                                Button("Teilen aus Sicherung aktivieren") { activate(manual: true, saved: savedUpload) }
                            }
                            SecureField("Vorhandener Upload-Schlüssel", text: $manualKey)
                            Button("Schlüssel verwenden") { activate(manual: true) }
                                .disabled(manualKey.isEmpty)
                            Button("Schlüssel ersetzen", role: .destructive) { replacing = true }
                        } else {
                            Button("Teilen aktivieren") { activate(manual: false) }
                        }
                    }
                    if busy { ProgressView() }
                    if let problem { Text(problem).foregroundStyle(.red) }
                } footer: {
                    Text("Der Upload-Schlüssel bleibt im Schlüsselbund und funktioniert auch nach der Abmeldung. Deaktivieren entfernt nur die lokale Verbindung.")
                }
                Section("So funktioniert’s") {
                    Label("Teile einen XLSX-Export aus Finanzguru, Bonfotos, Screenshots oder einseitige PDF-Bons.", systemImage: "square.and.arrow.up")
                    Label("Tippe auf Cashloop. Fehlt das Symbol, öffne „Mehr“ und bearbeite deine Favoriten.", systemImage: "ellipsis.circle")
                    Label("Prüfe die erkannten Bons anschließend im Eingang.", systemImage: "tray")
                }
            }
            .navigationTitle("Import am iPhone")
            .toolbar { Button("Fertig") { dismiss() } }
            .disabled(busy)
            .interactiveDismissDisabled(busy)
            .confirmationDialog("Bisherigen Schlüssel auf allen Geräten und in Kurzbefehlen sperren?",
                                isPresented: $replacing, titleVisibility: .visible) {
                Button("Ersetzen und Teilen aktivieren", role: .destructive) { activate(manual: false) }
            }
            .task {
                do {
                    connection = try Connection.load()
                    guard let info = try await web.callAsyncJavaScript("""
                        const current = await api("state");
                        if (current.uid !== state.uid) return null;
                        state.upload = current.upload;
                        return {name: current.name, upload: current.upload};
                        """, contentWorld: .page) as? [String: Any],
                          let name = info["name"] as? String, let upload = info["upload"] as? Bool else {
                        throw ImportFailure("Bitte melde dich erneut an.")
                    }
                    user = name
                    hasKey = upload
                    if let backup = try Backup.load(), backup.name == name,
                       CashloopServer.accepts(backup.server, server: server) {
                        savedUpload = backup.upload
                    }
                    if let connection, let account = connection.account, account != name {
                        problem = "Du bist als " + name + " angemeldet. Geteilte Dateien gehen weiterhin an " + account + "."
                    }
                } catch { problem = error.localizedDescription }
            }
        }
    }

    private func activate(manual: Bool, saved: Connection? = nil) {
        busy = true
        problem = nil
        Task {
            defer { busy = false }
            do {
                guard CashloopServer.accepts(web.url, server: server) else {
                    throw ImportFailure("Bitte öffne den Eingang erneut.")
                }
                if !manual {
                    // Use the signed-in page's account guard. The extension never receives the session cookie.
                    let result = try await web.callAsyncJavaScript("""
                        if (state.name !== account || state.upload !== replacing) return null;
                        const result = await api("access/create", {});
                        state.upload = true;
                        return result.key;
                        """, arguments: ["account": user, "replacing": hasKey], in: nil, contentWorld: .page)
                    guard let token = result as? String else {
                        throw ImportFailure("Bitte prüfe dein Konto und öffne den Eingang erneut.")
                    }
                    manualKey = token
                    hasKey = true
                }
                let target = try saved ?? Connection(host: server.absoluteString, key: manualKey, account: manual ? nil : user)
                if manual { try await target.send() }
                try target.save()
                connection = target
                manualKey = ""
                if !manual, var backup = try Backup.load(), backup.name == user,
                   CashloopServer.accepts(backup.server, server: server) {
                    backup.upload = target
                    try backup.save()
                    savedUpload = target
                }
            } catch { problem = error.localizedDescription }
        }
    }
}
