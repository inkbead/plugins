import Foundation

/// What `JSONDecoder` lets through or gives no place for, and other readers read differently: a comma at the end, the same
/// key twice (it takes the first, JavaScript and Python the last, so a reviewer would see another plugin than the app), a
/// number too large to hold and half of a character. The relay (`cloud/src/json.ts`) and tools/schema refuse the same.
public enum StrictJSON {
    public struct Fault: Error, Equatable, Sendable {
        /// Such as `layout[0].text`; empty when the text is not JSON at all.
        public var path: String
        public var message: String
    }

    public static func check(_ data: Data) throws(Fault) {
        var reader = Reader(bytes: [UInt8](data))
        try reader.value(at: "", depth: 0)
        guard reader.next == nil else { throw Reader.broken }
        if let fault = reader.fault { throw fault }
    }

    private struct Reader {
        static let broken = Fault(path: "", message: "is not JSON")
        let bytes: [UInt8]
        var index = 0
        /// The first one with a place. Text that is not JSON at all goes before it.
        var fault: Fault?

        init(bytes: [UInt8]) { self.bytes = bytes }

        private static func isSpace(_ byte: UInt8) -> Bool { byte == 0x20 || byte == 0x0A || byte == 0x0D || byte == 0x09 }

        /// The next byte that is not a space.
        var next: UInt8? {
            mutating get {
                while index < bytes.count, Self.isSpace(bytes[index]) { index += 1 }
                return index < bytes.count ? bytes[index] : nil
            }
        }

        mutating func take(_ sign: Unicode.Scalar) -> Bool {
            guard next == UInt8(ascii: sign) else { return false }
            index += 1
            return true
        }

        mutating func note(_ path: String, _ message: String) { fault = fault ?? Fault(path: path, message: message) }

        mutating func value(at path: String, depth: Int) throws(Fault) {
            guard depth <= JSONValue.deepest else { throw Self.broken }
            switch next {
            case UInt8(ascii: "{"):
                index += 1
                if take("}") { return }
                var keys = Set<String>()
                repeat {
                    guard next == UInt8(ascii: "\"") else { throw Self.broken }
                    let key = try string(at: path), place = path.isEmpty ? key : "\(path).\(key)"
                    if !keys.insert(key).inserted { note(place, "is written twice") }
                    guard take(":") else { throw Self.broken }
                    try value(at: place, depth: depth + 1)
                } while take(",")
                guard take("}") else { throw Self.broken }
            case UInt8(ascii: "["):
                index += 1
                if take("]") { return }
                var count = 0
                repeat {
                    try value(at: "\(path)[\(count)]", depth: depth + 1)
                    count += 1
                } while take(",")
                guard take("]") else { throw Self.broken }
            case UInt8(ascii: "\""): _ = try string(at: path)
            default:
                let start = index
                while index < bytes.count, !Self.isSpace(bytes[index]), bytes[index] != UInt8(ascii: ","), bytes[index] != UInt8(ascii: "]"), bytes[index] != UInt8(ascii: "}") { index += 1 }
                let word = String(decoding: bytes[start..<index], as: UTF8.self)
                if word == "true" || word == "false" || word == "null" { return }
                // `NaN`, `-Infinity` and `0x1` are numbers to Swift. `01`, `+1` and `1.` are left to `JSONDecoder`, which refuses them.
                guard let number = Double(word), word.utf8.allSatisfy({ (0x30...0x39).contains($0) || $0 == 0x2B || $0 == 0x2D || $0 == 0x2E || $0 == 0x65 || $0 == 0x45 }) else { throw Self.broken }
                if !number.isFinite { note(path, "is a number too large to hold") }
            }
        }

        /// From its first quote to behind its last.
        mutating func string(at path: String) throws(Fault) -> String {
            index += 1
            var text: [UInt8] = [], units: [UInt16] = []
            /// Escapes come in halves, so they are put together before they are text.
            func flush() -> [UInt8]? {
                defer { units = [] }
                return units.isEmpty ? [] : String(validating: units, as: UTF16.self).map { Array($0.utf8) }
            }
            while index < bytes.count {
                let byte = bytes[index]
                index += 1
                if byte == UInt8(ascii: "\\"), index < bytes.count, bytes[index] == UInt8(ascii: "u") {
                    guard index + 5 <= bytes.count, let unit = UInt16(String(decoding: bytes[index + 1..<index + 5], as: UTF8.self), radix: 16) else { throw Self.broken }
                    units.append(unit)
                    index += 5
                    continue
                }
                if let part = flush() { text += part } else { note(path, "holds half of a character, such as \\ud83d without its other half") }
                switch byte {
                case UInt8(ascii: "\""): return String(decoding: text, as: UTF8.self)
                case ..<0x20: throw Self.broken
                case UInt8(ascii: "\\"):
                    guard index < bytes.count, let sign = [0x22: 0x22, 0x5C: 0x5C, 0x2F: 0x2F, 0x62: 0x08, 0x66: 0x0C, 0x6E: 0x0A, 0x72: 0x0D, 0x74: 0x09][bytes[index]] as UInt8? else { throw Self.broken }
                    text.append(sign)
                    index += 1
                default: text.append(byte)
                }
            }
            throw Self.broken
        }
    }
}
