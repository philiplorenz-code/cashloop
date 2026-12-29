import Foundation
import CoreGraphics

@main
struct ImportChecks {
    static func main() async throws {
        let key = String(repeating: "a", count: 43)
        let connection = try Connection(host: "cashloop.local:8787", key: key)
        precondition(connection.server.absoluteString == "https://cashloop.local:8787")
        precondition(CashloopServer.accepts(URL(string: "https://cashloop.local:8787/eingang"), server: connection.server))
        for url in ["http://cashloop.local:8787", "https://cashloop.local", "https://cashloop.local.evil:8787",
                    "https://cashloop.local:8787@elsewhere.test", "file:///eingang", "javascript:void(0)"] {
            precondition(!CashloopServer.accepts(URL(string: url), server: connection.server))
        }
        let previous = Data(#"{"server":"https://cashloop.local:8787","key":"\#(key)"}"#.utf8)
        let existing = try JSONDecoder().decode(Connection.self, from: previous)
        precondition(existing.account == nil && existing.server == connection.server)
        for host in ["", "http://insecure.local", "user@server", "server:65536", "server/path", "server?q=1", "server#frag"] {
            precondition((try? Connection(host: host, key: key)) == nil)
        }
        precondition((try? Connection(host: "server", key: key + "\r\nX: 1")) == nil)

        let upload = try Connection(host: "cashloop.local:8787", key: key, account: "test")
        var backup = Backup(server: upload.server, name: "test", password: "Test-Passwort", upload: upload)
        let encoded = try JSONEncoder().encode(backup)
        let restored = try JSONDecoder().decode(Backup.self, from: encoded).validated()
        precondition(restored.password == backup.password && restored.upload?.account == "test")
        for other in [connection, try Connection(host: "other.local", key: key, account: "test"),
                      try Connection(host: "cashloop.local:8787", key: key, account: "someone")] {
            backup.upload = other
            precondition((try? backup.validated()) == nil)
        }
        backup.upload = nil
        precondition((try? backup.validated()) != nil)
        let insecure = Backup(server: URL(string: "http://cashloop.local")!, name: "test", password: "x")
        precondition((try? insecure.validated()) == nil)

        let plist = NSDictionary(contentsOfFile: "Share/Info.plist")!
        let rule = plist.value(forKeyPath: "NSExtension.NSExtensionAttributes.NSExtensionActivationRule") as! String
        let predicate = NSPredicate(format: rule)
        func offered(_ types: [String]) -> Bool {
            let attachments = types.map { ["registeredTypeIdentifiers": [$0]] }
            return predicate.evaluate(with: ["extensionItems": [["attachments": attachments]]])
        }
        let xlsx = "org.openxmlformats.spreadsheetml.sheet"
        precondition(offered([xlsx]) && offered(["public.file-url"]) && offered(["public.data"]))
        precondition(offered(["public.heic", "public.png", "com.adobe.pdf"]))
        precondition(!offered([]) && !offered(["public.url"]) && !offered(["public.jpeg", "public.plain-text"]))

        let fixtures = URL(fileURLWithPath: CommandLine.arguments[1])
        let png = fixtures.appending(path: "receipt.png")
        let bytes = try Data(contentsOf: png)
        let image = try await Attachment.load(NSItemProvider(contentsOf: png)!)
        precondition(!image.isExport && image.bytes == bytes)
        let url = fixtures.appending(path: "sample.xlsx")
        let sample = try Data(contentsOf: url)
        for provider in [
            NSItemProvider(contentsOf: url)!,
            NSItemProvider(item: url as NSURL, typeIdentifier: "public.file-url"),
            NSItemProvider(item: sample as NSData, typeIdentifier: "public.data")
        ] {
            let export = try await Attachment.load(provider)
            precondition(export.isExport && export.bytes == sample)
        }
        precondition((try? Attachment(Data("PK\u{3}\u{4}other.zip".utf8))) == nil)
        precondition((try? Attachment(Data(count: Attachment.maxBytes + 1))) == nil)
        precondition((try? Attachment(Data("https://example.com".utf8))) == nil)

        let receipt = try Attachment(pdf(pages: 1))
        precondition(!receipt.isExport && receipt.bytes.starts(with: [0xff, 0xd8, 0xff]))
        precondition((try? Attachment(pdf(pages: 2))) == nil)
        print("iPhone import checks passed")
    }

    static func pdf(pages: Int) -> Data {
        let data = NSMutableData()
        var box = CGRect(x: 0, y: 0, width: 120, height: 240)
        let context = CGContext(consumer: CGDataConsumer(data: data)!, mediaBox: &box, nil)!
        for _ in 0..<pages {
            context.beginPDFPage(nil)
            context.fill(CGRect(x: 10, y: 10, width: 80, height: 15))
            context.endPDFPage()
        }
        context.closePDF()
        return data as Data
    }
}
