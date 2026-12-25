import Foundation

/// Coders every Inkbead component uses for activity JSON: RFC 3339 dates, stable key order.
public enum InkbeadJSON {
    public static func decoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let string = try decoder.singleValueContainer().decode(String.self)
            guard string.range(of: rfc3339, options: .regularExpression) != nil, let date = parseDate(string) else {
                throw DecodingError.dataCorrupted(.init(
                    codingPath: decoder.codingPath,
                    debugDescription: "must be an RFC 3339 date-time with offset, such as 2026-12-22T14:05:00Z"))
            }
            return date
        }
        decoder.userInfo[UnknownValues.key] = UnknownValues()
        return decoder
    }

    public static func encoder() -> JSONEncoder {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        encoder.dateEncodingStrategy = .custom { date, encoder in
            var container = encoder.singleValueContainer()
            try container.encode(formatDate(date))
        }
        return encoder
    }

    /// The system's reader also takes `2026-1-2`, `+0100`, `+25:00` and letters after the `Z`. The relay and tools/schema do not.
    private static let rfc3339 = #"^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T(([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]|24:00:00)(\.[0-9]+)?([Zz]|[+-]([01][0-9]|2[0-3]):[0-5][0-9])\z"#

    /// As lenient as the system, for dates out of a service's answer or typed by the user.
    public static func parseDate(_ string: String) -> Date? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = formatter.date(from: string) { return date }
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.date(from: string)
    }

    public static func formatDate(_ date: Date) -> String {
        let formatter = ISO8601DateFormatter()
        let seconds = date.timeIntervalSince1970
        formatter.formatOptions = seconds.rounded() == seconds
            ? [.withInternetDateTime]
            : [.withInternetDateTime, .withFractionalSeconds]
        return formatter.string(from: date)
    }
}

/// Untyped JSON, for PATCH bodies (RFC 7386) and anything read before it is validated.
public enum JSONValue: Codable, Sendable, Equatable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    /// Every level takes stack, and a service or a sender could nest enough of them to crash the app (at about 280).
    static let deepest = 100

    public init(from decoder: any Decoder) throws {
        guard decoder.codingPath.count <= Self.deepest else {
            throw DecodingError.dataCorrupted(.init(codingPath: [], debugDescription: "nested too deeply"))
        }
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let value = try? container.decode(Bool.self) {
            self = .bool(value)
        } else if let value = try? container.decode(Double.self) {
            self = .number(value)
        } else if let value = try? container.decode(String.self) {
            self = .string(value)
        } else if let value = try? container.decode([JSONValue].self) {
            self = .array(value)
        } else {
            self = .object(try container.decode([String: JSONValue].self))
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null: try container.encodeNil()
        case .bool(let value): try container.encode(value)
        case .number(let value): try container.encode(value)
        case .string(let value): try container.encode(value)
        case .array(let value): try container.encode(value)
        case .object(let value): try container.encode(value)
        }
    }

    /// JSON Merge Patch (RFC 7386): objects merge, `null` removes, everything else replaces.
    public func merging(patch: JSONValue) -> JSONValue {
        guard case .object(let patchObject) = patch else { return patch }
        var result: [String: JSONValue]
        if case .object(let object) = self { result = object } else { result = [:] }
        for (key, value) in patchObject {
            if value == .null {
                result[key] = nil
            } else {
                result[key] = (result[key] ?? .null).merging(patch: value)
            }
        }
        return .object(result)
    }
}

/// A CodingKey for any string, used to find fields the model does not know.
struct AnyCodingKey: CodingKey {
    var stringValue: String
    var intValue: Int? { nil }
    init(stringValue: String) { self.stringValue = stringValue }
    init?(intValue: Int) { nil }
}

/// Decodes a string enum, falling back instead of failing, for values the spec says are "default used, with a warning".
/// The value replaced is noted for that warning (`ActivityDraft.unknownValues`).
func decodeLenient<T: RawRepresentable>(_ decoder: any Decoder, fallback: T) throws -> T where T.RawValue == String {
    let raw = try decoder.singleValueContainer().decode(String.self)
    if let value = T(rawValue: raw) { return value }
    UnknownValues.note(raw, at: decoder.codingPath, in: decoder)
    return fallback
}

/// Enum values one decode did not know, by JSON path (`layout[0].style`). `InkbeadJSON.decoder()` installs one per
/// decoder; decoding is synchronous on one thread, so the class needs no lock.
final class UnknownValues: @unchecked Sendable {
    var found: [String: String] = [:]

    static let key = CodingUserInfoKey(rawValue: "inkbead.unknownValues")!

    static func note(_ raw: String, at codingPath: [any CodingKey], in decoder: any Decoder) {
        (decoder.userInfo[key] as? UnknownValues)?.found[path(codingPath)] = raw
    }

    static func path(_ keys: [any CodingKey]) -> String {
        keys.reduce("") { path, key in
            if let index = key.intValue { "\(path)[\(index)]" } else { path.isEmpty ? key.stringValue : "\(path).\(key.stringValue)" }
        }
    }
}
