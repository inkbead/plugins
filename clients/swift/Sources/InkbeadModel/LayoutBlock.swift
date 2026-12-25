import Foundation

/// One layout block. JSON is flat: `{"type": "stat", "key": ..., "label": ...}`.
/// Every block may carry `key` (identity for animation), `tint` and `fallback` (drawn as text when the type is unknown).
public struct LayoutBlock: Codable, Sendable, Equatable {
    public var key: String?
    public var tint: String?
    public var fallback: String?
    public var content: Content

    public enum Content: Sendable, Equatable {
        case header(HeaderBlock)
        case text(TextBlock)
        case stat(StatBlock)
        /// Only `row` contains blocks; never another row, header, chart, steps or buttons.
        case row([LayoutBlock])
        case progress(ProgressBlock)
        case chart(ChartBlock)
        case steps(Steps)
        case image(ImageBlock)
        /// Hoisted into the activity's `actions` by the validator.
        case buttons([Action])
        case spacer(SpacerBlock)
        case divider
        case badge(BadgeBlock)
        case gauge(GaugeBlock)
        case list(ListBlock)
        /// A type this build does not know: drawn as its `fallback` text, or skipped.
        case unknown(type: String)
    }

    public init(_ content: Content, key: String? = nil, tint: String? = nil, fallback: String? = nil) {
        self.content = content; self.key = key; self.tint = tint; self.fallback = fallback
    }

    /// The JSON `type` name.
    public var type: String {
        switch content {
        case .header: "header"
        case .text: "text"
        case .stat: "stat"
        case .row: "row"
        case .progress: "progress"
        case .chart: "chart"
        case .steps: "steps"
        case .image: "image"
        case .buttons: "buttons"
        case .spacer: "spacer"
        case .divider: "divider"
        case .badge: "badge"
        case .gauge: "gauge"
        case .list: "list"
        case .unknown(let type): type
        }
    }

    public static let knownTypes = [
        "header", "text", "stat", "row", "progress", "chart", "steps", "image", "buttons",
        "spacer", "divider", "badge", "gauge", "list",
    ]

    enum CommonKeys: String, CodingKey { case type, key, tint, fallback, items }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CommonKeys.self)
        key = try c.decodeIfPresent(String.self, forKey: .key)
        tint = try c.decodeIfPresent(String.self, forKey: .tint)
        fallback = try c.decodeIfPresent(String.self, forKey: .fallback)
        let type = try c.decode(String.self, forKey: .type)
        switch type {
        case "header": content = .header(try HeaderBlock(from: decoder))
        case "text": content = .text(try TextBlock(from: decoder))
        case "stat": content = .stat(try StatBlock(from: decoder))
        case "row": content = .row(try c.decode([LayoutBlock].self, forKey: .items))
        case "progress": content = .progress(try ProgressBlock(from: decoder))
        case "chart": content = .chart(try ChartBlock(from: decoder))
        case "steps": content = .steps(try Steps(from: decoder))
        case "image": content = .image(try ImageBlock(from: decoder))
        case "buttons": content = .buttons(try c.decode([Action].self, forKey: .items))
        case "spacer": content = .spacer(try SpacerBlock(from: decoder))
        case "divider": content = .divider
        case "badge": content = .badge(try BadgeBlock(from: decoder))
        case "gauge": content = .gauge(try GaugeBlock(from: decoder))
        case "list": content = .list(try ListBlock(from: decoder))
        default: content = .unknown(type: type)
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CommonKeys.self)
        try c.encode(type, forKey: .type)
        try c.encodeIfPresent(key, forKey: .key)
        try c.encodeIfPresent(tint, forKey: .tint)
        try c.encodeIfPresent(fallback, forKey: .fallback)
        switch content {
        case .header(let block): try block.encode(to: encoder)
        case .text(let block): try block.encode(to: encoder)
        case .stat(let block): try block.encode(to: encoder)
        case .row(let items): try c.encode(items, forKey: .items)
        case .progress(let block): try block.encode(to: encoder)
        case .chart(let block): try block.encode(to: encoder)
        case .steps(let block): try block.encode(to: encoder)
        case .image(let block): try block.encode(to: encoder)
        case .buttons(let items): try c.encode(items, forKey: .items)
        case .spacer(let block): try block.encode(to: encoder)
        case .badge(let block): try block.encode(to: encoder)
        case .gauge(let block): try block.encode(to: encoder)
        case .list(let block): try block.encode(to: encoder)
        case .divider, .unknown: break
        }
    }
}

public struct HeaderBlock: Codable, Sendable, Equatable {
    public var icon: String?
    public var text: String
    public var detail: String?
    public init(icon: String? = nil, text: String, detail: String? = nil) {
        self.icon = icon; self.text = text; self.detail = detail
    }
}

public struct TextBlock: Codable, Sendable, Equatable {
    public var text: String
    public var style: Style?
    public var lines: Int?

    public enum Style: String, Codable, Sendable, CaseIterable {
        case body, caption, title, mono
        public init(from decoder: any Decoder) throws { self = try decodeLenient(decoder, fallback: .body) }
    }

    public init(text: String, style: Style? = nil, lines: Int? = nil) {
        self.text = text; self.style = style; self.lines = lines
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(text: try c.decode(String.self, forKey: .text), style: try c.decodeIfPresent(Style.self, forKey: .style), lines: try c.wholeIfPresent(.lines))
    }
}

public struct StatBlock: Codable, Sendable, Equatable {
    public var label: String?
    public var value: String
    public var trend: Trend?

    public enum Trend: String, Codable, Sendable, CaseIterable {
        case up, down, flat
        public init(from decoder: any Decoder) throws { self = try decodeLenient(decoder, fallback: .flat) }
    }

    public init(label: String? = nil, value: String, trend: Trend? = nil) {
        self.label = label; self.value = value; self.trend = trend
    }
}

/// `value` absent means indeterminate.
public struct ProgressBlock: Codable, Sendable, Equatable {
    public var value: Double?
    public var label: String?
    public init(value: Double? = nil, label: String? = nil) { self.value = value; self.label = label }
}

public struct ChartBlock: Codable, Sendable, Equatable {
    public var data: [Double]
    public var kind: Kind?
    public var min: Double?
    public var max: Double?

    public enum Kind: String, Codable, Sendable, CaseIterable {
        case line, bar
        public init(from decoder: any Decoder) throws { self = try decodeLenient(decoder, fallback: .line) }
    }

    public init(data: [Double], kind: Kind? = nil, min: Double? = nil, max: Double? = nil) {
        self.data = data; self.kind = kind; self.min = min; self.max = max
    }
}

public struct ImageBlock: Codable, Sendable, Equatable {
    public var src: String
    public var size: Size?
    public var shape: Shape?
    public var alt: String?

    /// small 32, medium 56, large 96 pt.
    public enum Size: String, Codable, Sendable, CaseIterable {
        case small, medium, large
        public init(from decoder: any Decoder) throws { self = try decodeLenient(decoder, fallback: .medium) }
    }

    public enum Shape: String, Codable, Sendable, CaseIterable {
        case square, rounded, circle
        public init(from decoder: any Decoder) throws { self = try decodeLenient(decoder, fallback: .rounded) }
    }

    public init(src: String, size: Size? = nil, shape: Shape? = nil, alt: String? = nil) {
        self.src = src; self.size = size; self.shape = shape; self.alt = alt
    }
}

/// s 4, m 8, l 16 pt.
public struct SpacerBlock: Codable, Sendable, Equatable {
    public var size: Size?

    public enum Size: String, Codable, Sendable, CaseIterable {
        case s, m, l
        public init(from decoder: any Decoder) throws { self = try decodeLenient(decoder, fallback: .m) }
    }

    public init(size: Size? = nil) { self.size = size }
}

public struct BadgeBlock: Codable, Sendable, Equatable {
    public var text: String?
    public var icon: String?
    public var style: Style?

    public enum Style: String, Codable, Sendable, CaseIterable {
        case filled, soft
        public init(from decoder: any Decoder) throws { self = try decodeLenient(decoder, fallback: .soft) }
    }

    public init(text: String? = nil, icon: String? = nil, style: Style? = nil) {
        self.text = text; self.icon = icon; self.style = style
    }
}

public struct GaugeBlock: Codable, Sendable, Equatable {
    public var value: Double
    public var text: String?
    public var label: String?
    public var style: Style?

    public enum Style: String, Codable, Sendable, CaseIterable {
        case ring, arc
        public init(from decoder: any Decoder) throws { self = try decodeLenient(decoder, fallback: .ring) }
    }

    public init(value: Double, text: String? = nil, label: String? = nil, style: Style? = nil) {
        self.value = value; self.text = text; self.label = label; self.style = style
    }
}

public struct ListBlock: Codable, Sendable, Equatable {
    public var items: [Item]
    public var maxRows: Int?

    public struct Item: Codable, Sendable, Equatable {
        public var icon: String?
        public var title: String
        public var value: String?
        public var tint: String?
        public init(icon: String? = nil, title: String, value: String? = nil, tint: String? = nil) {
            self.icon = icon; self.title = title; self.value = value; self.tint = tint
        }
    }

    enum CodingKeys: String, CodingKey {
        case items
        case maxRows = "max_rows"
    }

    public init(items: [Item], maxRows: Int? = nil) { self.items = items; self.maxRows = maxRows }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(items: try c.decode([Item].self, forKey: .items), maxRows: try c.wholeIfPresent(.maxRows))
    }
}

// MARK: - Widgets

/// A widget size in Home grid cells, `"WxH"` in JSON. Never small, medium or large (canon section 6).
public struct GridSize: Hashable, Codable, Sendable, CustomStringConvertible, CodingKeyRepresentable {
    public var w: Int
    public var h: Int

    public init(w: Int, h: Int) { self.w = w; self.h = h }

    /// Parses `"4x2"` (or `"4×2"`).
    public init?(_ string: String) {
        let parts = string.split(whereSeparator: { $0 == "x" || $0 == "×" })
        guard parts.count == 2, let w = Int(parts[0]), let h = Int(parts[1]) else { return nil }
        self.init(w: w, h: h)
        // Not `x2x1`, `02x1` or `+2x1`.
        guard description == string.replacing("×", with: "x") else { return nil }
    }

    public var description: String { "\(w)x\(h)" }

    public init(from decoder: any Decoder) throws {
        let string = try decoder.singleValueContainer().decode(String.self)
        guard let size = GridSize(string) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "expected \"WxH\""))
        }
        self = size
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(description)
    }

    public var codingKey: any CodingKey { AnyCodingKey(stringValue: description) }
    public init?<T: CodingKey>(codingKey: T) { self.init(codingKey.stringValue) }
}

/// A Home widget pushed by a plugin, recipe or script: the permanent sibling of an activity.
public struct Widget: Codable, Sendable, Equatable, Identifiable {
    public var id: String
    public var title: String
    public var size: GridSize?
    public var sizes: [GridSize]?
    public var layout: Layout
    public var refresh: Int?
    public var icon: String?
    public var tint: String?
    public var url: String?
    public var sensitive: Bool?
    public var v: Int?

    // Host-stamped.
    public var source: Source?
    public var updatedAt: Date?

    /// One layout for every size, or one per size.
    public enum Layout: Codable, Sendable, Equatable {
        case uniform([LayoutBlock])
        case perSize([GridSize: [LayoutBlock]])

        public init(from decoder: any Decoder) throws {
            let container = try decoder.singleValueContainer()
            if let blocks = try? container.decode([LayoutBlock].self) {
                self = .uniform(blocks)
            } else {
                self = .perSize(try container.decode([GridSize: [LayoutBlock]].self))
            }
        }

        public func encode(to encoder: any Encoder) throws {
            var container = encoder.singleValueContainer()
            switch self {
            case .uniform(let blocks): try container.encode(blocks)
            case .perSize(let map): try container.encode(map)
            }
        }

        public func blocks(for size: GridSize) -> [LayoutBlock]? {
            switch self {
            case .uniform(let blocks): blocks
            case .perSize(let map): map[size]
            }
        }
    }

    /// Default size when none is given.
    public var preferredSize: GridSize { size ?? GridSize(w: 2, h: 2) }

    /// The buttons of every size.
    public var buttons: [Action] {
        let layouts: [[LayoutBlock]] = switch layout {
        case .uniform(let blocks): [blocks]
        case .perSize(let map): Array(map.values)
        }
        return layouts.joined().flatMap { block -> [Action] in if case .buttons(let items) = block.content { items } else { [] } }
    }

    enum CodingKeys: String, CodingKey {
        case id, title, size, sizes, layout, refresh, icon, tint, url, sensitive, v, source
        case updatedAt = "updated_at"
    }

    public init(
        id: String, title: String, size: GridSize? = nil, sizes: [GridSize]? = nil, layout: Layout,
        refresh: Int? = nil, icon: String? = nil, tint: String? = nil, url: String? = nil,
        sensitive: Bool? = nil, v: Int? = nil, source: Source? = nil, updatedAt: Date? = nil
    ) {
        self.id = id; self.title = title; self.size = size; self.sizes = sizes; self.layout = layout
        self.refresh = refresh; self.icon = icon; self.tint = tint; self.url = url
        self.sensitive = sensitive; self.v = v; self.source = source; self.updatedAt = updatedAt
    }
}
