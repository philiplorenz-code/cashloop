import Foundation
import Security

struct ImportFailure: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

enum CashloopServer {
    static func address(_ host: String) throws -> URL {
        let address = host.trimmingCharacters(in: .whitespacesAndNewlines)
        let url = address.contains("://") ? address : "https://" + address
        guard let parts = URLComponents(string: url), parts.scheme == "https",
              let host = parts.host, !host.isEmpty, parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil, ["", "/"].contains(parts.path),
              (1...65535).contains(parts.port ?? 443), let server = parts.url else {
            throw ImportFailure("Gib die HTTPS-Adresse deines Cashloop-Servers ohne Pfad ein.")
        }
        return server
    }

    static func accepts(_ url: URL?, server: URL) -> Bool {
        guard let url else { return false }
        return url.scheme == "https" && url.host == server.host && (url.port ?? 443) == (server.port ?? 443)
            && url.user == nil && url.password == nil
    }
}

struct Connection: Codable {
    let server: URL
    fileprivate let key: String
    let account: String?

    init(host: String, key: String, account: String? = nil) throws {
        server = try CashloopServer.address(host)
        let token = key.trimmingCharacters(in: .whitespacesAndNewlines)
        guard token.wholeMatch(of: #/[a-zA-Z0-9_-]{43}/#) != nil else {
            throw ImportFailure("Kopiere den vollständigen Upload-Schlüssel aus Cashloop.")
        }
        self.account = account
        self.key = token
    }

    private static let local = KeychainItem(account: "upload")

    static func load() throws -> Connection? {
        guard let data = try local.read() else { return nil }
        return try JSONDecoder().decode(Connection.self, from: data)
    }

    func save() throws { try Self.local.write(JSONEncoder().encode(self)) }
    static func remove() throws { try local.remove() }

    private static let session = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)

    func send(_ file: Data? = nil) async throws {
        let endpoint = server.appending(path: file == nil ? "api/share/check" : "api/share")
        var request = URLRequest(url: endpoint, timeoutInterval: file == nil ? 15 : 100)
        request.httpMethod = file == nil ? "GET" : "POST"
        request.setValue("Bearer " + key, forHTTPHeaderField: "Authorization")
        request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        request.httpBody = file
        var (data, response) = try await Self.session.data(for: request)
        // Older servers validate the key before rejecting an empty upload.
        let legacyCheck = file == nil && (response as? HTTPURLResponse)?.statusCode == 404
        if legacyCheck {
            request.url = server.appending(path: "api/share")
            request.httpMethod = "POST"
            request.httpBody = Data()
            (data, response) = try await Self.session.data(for: request)
        }
        struct Reply: Decodable { let ok: Bool?; let detail: String? }
        let reply = try? JSONDecoder().decode(Reply.self, from: data)
        switch (response as? HTTPURLResponse)?.statusCode {
        case 200 where !legacyCheck && reply?.ok == true: return
        case 400 where legacyCheck && reply?.detail == "Datei fehlt oder größer als 16 MB.": return
        case 401: throw ImportFailure("Schlüssel ungültig. Verbinde die Cashloop-App erneut.")
        case 413: throw ImportFailure("Die Datei ist größer als 16 MiB.")
        default: throw ImportFailure(reply?.detail ?? "Keine Bestätigung von Cashloop. Prüfe Server und Eingang.")
        }
    }
}

// A redirect must never forward a receipt or the upload credential to another service.
private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

struct KeychainItem {
    let account: String
    var syncGroup: String? = nil

    private var item: [String: Any] {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "Cashloop",
            kSecAttrAccount as String: account
        ]
        if let syncGroup {
            query[kSecAttrAccessGroup as String] = syncGroup
            query[kSecAttrSynchronizable as String] = true
        }
        return query
    }

    private static let storageError = ImportFailure("Kein Zugriff auf den Schlüsselbund. Prüfe die App-Signatur.")

    func read() throws -> Data? {
        var query = item
        query[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data else { throw Self.storageError }
        return data
    }

    func write(_ data: Data) throws {
        let attributes: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: syncGroup == nil ? kSecAttrAccessibleWhenUnlockedThisDeviceOnly : kSecAttrAccessibleWhenUnlocked
        ]
        let status = SecItemUpdate(item as CFDictionary, attributes as CFDictionary)
        if status == errSecItemNotFound {
            let item = self.item.merging(attributes) { _, value in value }
            guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { throw Self.storageError }
        } else if status != errSecSuccess {
            throw Self.storageError
        }
    }

    func remove() throws {
        let status = SecItemDelete(item as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Self.storageError }
    }
}

struct Backup: Codable {
    let server: URL
    let name: String
    let password: String
    var upload: Connection?

    func validated() throws -> Backup {
        guard try CashloopServer.address(server.absoluteString) == server,
              !name.isEmpty, !password.isEmpty else { throw ImportFailure("Ungültige Zugangsdaten in der Sicherung.") }
        if let upload {
            guard CashloopServer.accepts(upload.server, server: server), upload.account == name else {
                throw ImportFailure("Der Upload-Schlüssel gehört zu einem anderen Server oder Konto.")
            }
            return Backup(server: server, name: name, password: password,
                          upload: try Connection(host: upload.server.absoluteString, key: upload.key, account: name))
        }
        return self
    }
}
