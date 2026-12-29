import SwiftUI

struct ImportView: View {
    let providers: [NSItemProvider]
    let context: NSExtensionContext
    @State private var completed: Set<Int> = []
    @State private var failures: [Int: String] = [:]
    @State private var exports = 0
    @State private var current = 0
    @State private var destination = ""
    @State private var problem: String?
    @State private var running = true
    @State private var attempt = 0
    @State private var cancelled = false

    private var finished: Bool { !running && problem == nil && failures.isEmpty }

    var body: some View {
        NavigationStack {
            List {
                if let problem {
                    Text(problem).foregroundStyle(.red)
                } else {
                    if running {
                        ProgressView("Datei \(current + 1) von \(providers.count) …",
                                     value: Double(completed.count), total: Double(max(providers.count, 1)))
                    } else if finished {
                        Label("Import abgeschlossen", systemImage: "checkmark.circle.fill")
                            .foregroundStyle(.green)
                    }
                    if exports > 0 { Text("Finanzguru-Exporte angenommen: \(exports)") }
                    if completed.count > exports {
                        Text("Bons angenommen: \(completed.count - exports). Prüfe die Erkennung im Eingang.")
                    }
                    ForEach(failures.keys.sorted(), id: \.self) { index in
                        Text("Datei \(index + 1): \(failures[index] ?? "")").foregroundStyle(.red)
                    }
                    Text(destination).font(.footnote).foregroundStyle(.secondary)
                }
                if !running && !finished {
                    Button("Erneut versuchen") {
                        running = true
                        attempt += 1
                    }
                }
            }
            .navigationTitle("Cashloop")
            .toolbar {
                Button(finished ? "Fertig" : "Abbrechen") {
                    if finished {
                        context.completeRequest(returningItems: nil)
                    } else {
                        cancelled = true
                        context.cancelRequest(withError: CocoaError(.userCancelled))
                    }
                }
            }
            .task(id: attempt) { await upload() }
        }
    }

    private func upload() async {
        defer { running = false }
        problem = nil
        do {
            guard !providers.isEmpty else { throw Attachment.unsupported }
            guard let connection = try Connection.load() else {
                throw ImportFailure("Öffne Cashloop → Eingang → Import am iPhone und aktiviere das Teilen.")
            }
            destination = [connection.account, connection.server.absoluteString].compactMap { $0 }.joined(separator: " · ")
            for index in providers.indices where !completed.contains(index) {
                guard !cancelled && !Task.isCancelled else { return }
                current = index
                failures[index] = nil
                do {
                    let file = try await Attachment.load(providers[index])
                    guard !cancelled && !Task.isCancelled else { return }
                    try await connection.send(file.bytes)
                    if file.isExport { exports += 1 }
                    completed.insert(index)
                } catch {
                    failures[index] = error.localizedDescription
                }
            }
        } catch { problem = error.localizedDescription }
    }
}
