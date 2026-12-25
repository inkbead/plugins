import Foundation

extension LayoutBlock {
    /// What a block may hold besides `type`, `key`, `tint` and `fallback`.
    static let fields: [String: Set<String>] = [
        "header": ["icon", "text", "detail"], "text": ["text", "style", "lines"], "stat": ["label", "value", "trend"], "row": ["items"],
        "progress": ["value", "label"], "chart": ["data", "kind", "min", "max"], "steps": ["current", "total", "labels"],
        "image": ["src", "size", "shape", "alt"], "buttons": ["items"], "spacer": ["size"], "divider": [], "badge": ["text", "icon", "style"],
        "gauge": ["value", "text", "label", "style"], "list": ["items", "max_rows"],
    ]
}

extension ActivityDraft {
    /// Fields inside a card's own parts that nothing reads, such as `layout[0].colour`: decoding passes over them, so a slip
    /// like `colour` for `tint` would never be told.
    static func unknownFields(inside card: JSONValue) -> [String] {
        var found: [String] = []
        func field(_ value: JSONValue?, _ key: String) -> JSONValue? { if case .object(let object)? = value { object[key] } else { nil } }
        func look(_ value: JSONValue?, _ path: String, _ known: Set<String>) {
            guard case .object(let object)? = value else { return }
            found += object.keys.filter { !known.contains($0) }.sorted().map { "\(path).\($0)" }
        }
        func each(_ value: JSONValue?, _ path: String, _ visit: (JSONValue, String) -> Void) {
            guard case .array(let items)? = value else { return }
            for (index, item) in items.enumerated() { visit(item, "\(path)[\(index)]") }
        }
        func buttons(_ value: JSONValue?, _ path: String) { each(value, path) { look($0, $1, ["id", "label", "style", "url"]) } }
        func blocks(_ value: JSONValue?, _ path: String) {
            each(value, path) { block, path in
                // A block of a kind this version does not know may hold anything.
                guard case .string(let type)? = field(block, "type"), let known = LayoutBlock.fields[type] else { return }
                look(block, path, known.union(["type", "key", "tint", "fallback"]))
                let items = field(block, "items"), inside = "\(path).items"
                switch type {
                case "row": blocks(items, inside)
                case "buttons": buttons(items, inside)
                case "list": each(items, inside) { look($0, $1, ["icon", "title", "value", "tint"]) }
                default: break
                }
            }
        }
        let score = field(card, "score")
        buttons(field(card, "actions"), "actions")
        look(field(card, "steps"), "steps", ["current", "total", "labels"])
        look(field(card, "timer"), "timer", ["ends_at", "started_at", "paused", "paused_at"])
        look(score, "score", ["home", "away", "clock"])
        for side in ["home", "away"] { look(field(score, side), "score.\(side)", ["name", "score", "icon", "tint"]) }
        blocks(field(card, "layout"), "layout")
        return found
    }
}

extension KeyedDecodingContainer {
    /// A whole number with its place: `decode(Int.self)` names none when there is a fraction. One too large to hold becomes
    /// the largest there is, so that a version from far in the future is still just newer.
    func whole(_ key: Key) throws -> Int {
        let number = try decode(Double.self, forKey: key)
        guard number == number.rounded() else { throw DecodingError.dataCorruptedError(forKey: key, in: self, debugDescription: "must be a whole number") }
        return Int(exactly: number) ?? (number < 0 ? .min : .max)
    }

    func wholeIfPresent(_ key: Key) throws -> Int? { try decodeIfPresent(Double.self, forKey: key) == nil ? nil : whole(key) }
}
