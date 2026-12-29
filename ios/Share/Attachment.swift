import Foundation
import ImageIO
import UniformTypeIdentifiers

struct Attachment {
    let bytes: Data
    let isExport: Bool

    static let maxBytes = 16 << 20
    static let unsupported = ImportFailure("Teile eine Finanzguru-XLSX, ein Bonfoto oder einen einseitigen PDF-Bon.")
    static let tooLarge = ImportFailure("Pro Datei sind höchstens 16 MiB möglich.")

    static func read(_ url: URL) throws -> Data {
        guard url.isFileURL, try url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else {
            throw unsupported
        }
        let file = try FileHandle(forReadingFrom: url)
        defer { try? file.close() }
        guard let data = try file.read(upToCount: maxBytes + 1) else { throw unsupported }
        guard data.count <= maxBytes else { throw tooLarge }
        return data
    }

    static func load(_ provider: NSItemProvider) async throws -> Attachment {
        let types = provider.registeredTypeIdentifiers
        let xlsx = "org.openxmlformats.spreadsheetml.sheet"
        let preferred = types.first { $0 == xlsx || $0 == UTType.pdf.identifier }
            ?? types.first { UTType($0)?.conforms(to: .image) == true }
        let data: Data = try await withCheckedThrowingContinuation { continuation in
            if preferred == nil && types.contains(UTType.fileURL.identifier) {
                provider.loadItem(forTypeIdentifier: UTType.fileURL.identifier, options: nil) { item, error in
                    continuation.resume(with: Result {
                        let encoded = (item as? Data).flatMap { URL(dataRepresentation: $0, relativeTo: nil) }
                        guard let url = item as? URL ?? encoded, url.isFileURL else { throw error ?? unsupported }
                        let scoped = url.startAccessingSecurityScopedResource()
                        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                        return try read(url)
                    })
                }
            } else {
                // Some export sheets only advertise public.data. Inspect the bytes before sending.
                provider.loadFileRepresentation(forTypeIdentifier: preferred ?? UTType.data.identifier) { url, error in
                    continuation.resume(with: Result {
                        guard let url else { throw error ?? unsupported }
                        return try read(url)
                    })
                }
            }
        }
        return try Attachment(data)
    }

    init(_ data: Data) throws {
        guard data.count <= Self.maxBytes else { throw Self.tooLarge }
        isExport = data.starts(with: [0x50, 0x4b, 3, 4]) && data.range(of: Data("xl/worksheets/".utf8)) != nil
        if data.starts(with: "%PDF-".utf8) {
            bytes = try Self.renderReceipt(data)
        } else if isExport {
            bytes = data
        } else {
            guard let image = CGImageSourceCreateWithData(data as CFData, nil),
                  let type = CGImageSourceGetType(image),
                  [UTType.jpeg, .png, .heic, .heif, .webP].contains(where: { $0.identifier == type as String }) else {
                throw Self.unsupported
            }
            bytes = data
        }
    }

    private static func renderReceipt(_ data: Data) throws -> Data {
        guard let source = CGDataProvider(data: data as CFData), let pdf = CGPDFDocument(source),
              pdf.isUnlocked, pdf.numberOfPages == 1, let page = pdf.page(at: 1) else {
            throw ImportFailure("Teile pro Bon ein einseitiges PDF ohne Passwort.")
        }
        let box = page.getBoxRect(.cropBox)
        let rotated = page.rotationAngle % 180 != 0
        let scale = 2200 / max(box.width, box.height)
        let width = (rotated ? box.height : box.width) * scale
        let height = (rotated ? box.width : box.height) * scale
        guard (1...2201).contains(width), (1...2201).contains(height),
              let context = CGContext(data: nil, width: Int(width), height: Int(height), bitsPerComponent: 8,
                                      bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                      bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { throw unsupported }
        let bounds = CGRect(x: 0, y: 0, width: context.width, height: context.height)
        context.setFillColor(gray: 1, alpha: 1)
        context.fill(bounds)
        context.concatenate(page.getDrawingTransform(.cropBox, rect: bounds, rotate: 0, preserveAspectRatio: true))
        context.drawPDFPage(page)
        let jpeg = NSMutableData()
        guard let image = context.makeImage(),
              let writer = CGImageDestinationCreateWithData(jpeg, UTType.jpeg.identifier as CFString, 1, nil) else {
            throw unsupported
        }
        CGImageDestinationAddImage(writer, image, [kCGImageDestinationLossyCompressionQuality: 0.92] as CFDictionary)
        guard CGImageDestinationFinalize(writer) else { throw unsupported }
        return jpeg as Data
    }
}
