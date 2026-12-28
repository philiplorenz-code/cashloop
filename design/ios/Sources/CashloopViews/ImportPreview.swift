import SwiftUI

private enum Source: String, Identifiable, CaseIterable {
    case receipt = "Bonfoto"
    case workbook = "Finanzguru"
    var id: String { rawValue }
    var file: String { self == .receipt ? "Bonfoto.jpg" : "Alle Buchungen.xlsx" }
    var glyph: String { self == .receipt ? "receipt" : "tablecells" }
}

private let iris = Color(red: 0.39, green: 0.27, blue: 0.85)

private final class ImportModel: ObservableObject {
    @Published var selected: Source?
    @Published var imported: [Source] = []
    @Published var matched = false
    @Published var alias = "Blau"
    @Published var duplicate = false
}

/// Interactive design with synthetic files. Does not read Photos, contact a server or register an extension.
public struct CashloopImportPreview: View {
    @StateObject private var model = ImportModel()

    public init() {}

    public var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 10) {
                        Label("Dezember 2025", systemImage: "infinity")
                            .font(.subheadline.weight(.semibold))
                        Text("46.111 €").font(.largeTitle.bold())
                        Text("+1.500 € im Monat · 37,5 % Sparquote")
                    }
                    .padding(.vertical, 10)
                    .foregroundStyle(.white)
                    .listRowBackground(iris)
                }
                Section("Teilen simulieren") {
                    ForEach(Source.allCases) { source in
                        Button { model.selected = source } label: {
                            Label(source.rawValue, systemImage: source.glyph)
                        }
                    }
                }
                Section {
                    if model.duplicate {
                        Label("Bereits vorhanden. Keine zweite Buchung.", systemImage: "checkmark.circle")
                    }
                    if model.imported.isEmpty {
                        Text("Noch keine geteilten Dateien.").foregroundStyle(.secondary)
                    }
                    ForEach(model.imported) { source in
                        NavigationLink {
                            if source == .receipt {
                                ReceiptPreview(alias: $model.alias, matched: $model.matched)
                            } else {
                                WorkbookPreview()
                            }
                        } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(source.file)
                                Text(source == .workbook ? "Import geprüft" : model.matched ? "Zugeordnet" : "Treffer prüfen")
                                    .foregroundStyle(.secondary).font(.caption)
                            }
                        }
                    }
                } header: {
                    Text("Eingang")
                } footer: {
                    Text("Fiktive Dateien · Nur für diese Vorschau")
                }
            }
            .navigationTitle("Cashloop")
            .sheet(item: $model.selected) { source in
                SharePreviewSheet(source: source, cancel: { model.selected = nil }) {
                    model.duplicate = model.imported.contains(source)
                    if !model.duplicate { model.imported.insert(source, at: 0) }
                    model.selected = nil
                }
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
            }
        }
        .tint(iris)
    }
}

private struct SharePreviewSheet: View {
    let source: Source
    let cancel: () -> Void
    let confirm: () -> Void

    var body: some View {
        NavigationStack {
            Form {
                Section("An Cashloop senden") {
                    Label(source.file, systemImage: source.glyph)
                    LabeledContent("Profil", value: "Alex")
                    LabeledContent("Ziel", value: "Persönlicher Eingang")
                }
                Button("Übernahme simulieren", action: confirm)
                    .buttonStyle(.borderedProminent)
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Abbrechen", action: cancel)
                }
            }
        }
    }
}

private struct ReceiptPreview: View {
    @Binding var alias: String
    @Binding var matched: Bool

    var body: some View {
        Form {
            Section("Markthalle · 12. Dezember") {
                LabeledContent(alias.isEmpty ? "Artikel 1" : alias, value: "6 × 3,50 €")
                LabeledContent("Kaffee", value: "2 × 8,00 €")
                LabeledContent("Brot", value: "2 × 3,00 €")
                LabeledContent("Summe", value: "43,00 €").bold()
            }
            Section("Position 1") {
                TextField("Codewort", text: $alias)
                DisclosureGroup("Original anzeigen") { Text("HAFER 1L") }
            }
            Section {
                Toggle("Kartenzahlung zuordnen", isOn: $matched)
            } header: {
                Text("Girokonto · 13. Dezember · 43 €")
            } footer: {
                Text("Der Bon erklärt diese Ausgabe. Die Monatssumme bleibt bei 468 €.")
            }
        }
        .navigationTitle("Kassenzettel")
    }
}

private struct WorkbookPreview: View {
    var body: some View {
        List {
            Section("Alle Buchungen.xlsx") {
                LabeledContent("Zeitraum", value: "2025")
                LabeledContent("Konten", value: "2")
                LabeledContent("Neue Buchungen", value: "0")
            }
            Label("Doppelte Einträge übersprungen", systemImage: "checkmark.circle")
        }
        .navigationTitle("Finanzguru")
    }
}

#if DEBUG
struct ImportPreviewProvider: PreviewProvider {
    static var previews: some View { CashloopImportPreview() }
}
#endif
