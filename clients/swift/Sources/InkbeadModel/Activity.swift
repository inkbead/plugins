import Foundation

/// A live activity, normalised: defaults applied and the template inferred.
/// Decoding goes through `ActivityDraft`, so any accepted body decodes and unknown fields are ignored.
public struct Activity: Codable, Sendable, Equatable, Identifiable {
    public typealias ID = String

    public var id: ID
    public var title: String
    public var subtitle: String?
    public var value: String?
    public var progress: Double?
    public var template: Template
    public var icon: String?
    public var tint: String?
    public var state: State
    /// `nil` and `[]` differ: an empty array hides the timer's host controls.
    public var actions: [Action]?
    public var priority: Priority
    public var ttl: Int?
    public var url: String?
    public var detail: String?
    public var status: String?
    public var history: [Double]?
    public var steps: Steps?
    public var timer: TimerSpec?
    public var score: Score?
    public var layout: [LayoutBlock]?
    public var group: String?
    public var sound: String?
    public var sensitive: Bool
    public var device: String?
    public var v: Int

    // Host-stamped, read-only for senders.
    public var source: Source?
    public var createdAt: Date?
    public var updatedAt: Date?

    public enum State: String, Codable, Sendable, CaseIterable {
        case running
        case needsAction = "needs_action"
        case done
        case failed
    }

    public enum Priority: String, Codable, Sendable, CaseIterable, Comparable {
        case low, normal, high

        public init(from decoder: any Decoder) throws {
            self = try decodeLenient(decoder, fallback: .normal)
        }

        public static func < (lhs: Self, rhs: Self) -> Bool { lhs.rank < rhs.rank }

        private var rank: Int {
            switch self {
            case .low: 0
            case .normal: 1
            case .high: 2
            }
        }
    }

    /// The eight canon templates. An unknown name is kept so it can be warned about, and drawn as `status`.
    public enum Template: Codable, Sendable, Hashable {
        case progress, status, counter, steps, approval, timer, score, custom
        case unknown(String)

        public static let known: [Template] = [.progress, .status, .counter, .steps, .approval, .timer, .score, .custom]

        public init(rawValue: String) {
            self = Self.known.first { $0.rawValue == rawValue } ?? .unknown(rawValue)
        }

        public var rawValue: String {
            switch self {
            case .progress: "progress"
            case .status: "status"
            case .counter: "counter"
            case .steps: "steps"
            case .approval: "approval"
            case .timer: "timer"
            case .score: "score"
            case .custom: "custom"
            case .unknown(let name): name
            }
        }

        /// The template a renderer draws: unknown templates fall back to `status`.
        public var drawn: Template {
            if case .unknown = self { .status } else { self }
        }

        public init(from decoder: any Decoder) throws {
            self.init(rawValue: try decoder.singleValueContainer().decode(String.self))
        }

        public func encode(to encoder: any Encoder) throws {
            var container = encoder.singleValueContainer()
            try container.encode(rawValue)
        }

        /// Template inference when `template` is absent, first match wins.
        public static func inferred(from draft: ActivityDraft) -> Template {
            if draft.layout != nil { return .custom }
            if draft.timer != nil { return .timer }
            if draft.score != nil { return .score }
            if draft.steps != nil { return .steps }
            if draft.actions != nil, draft.state == .needsAction { return .approval }
            if draft.history != nil { return .counter }
            if draft.progress != nil { return .progress }
            return .status
        }
    }

    public enum ModelError: Error, Equatable, Sendable {
        case missingTitle
    }

    enum CodingKeys: String, CodingKey, CaseIterable {
        case id, title, subtitle, value, progress, template, icon, tint, state, actions, priority, ttl, url
        case detail, status, history, steps, timer, score, layout, group, sound, sensitive, device, v
        case source
        case createdAt = "created_at"
        case updatedAt = "updated_at"
    }

    public init(
        id: ID, title: String, subtitle: String? = nil, value: String? = nil, progress: Double? = nil,
        template: Template = .status, icon: String? = nil, tint: String? = nil, state: State = .running,
        actions: [Action]? = nil, priority: Priority = .normal, ttl: Int? = nil, url: String? = nil,
        detail: String? = nil, status: String? = nil, history: [Double]? = nil, steps: Steps? = nil,
        timer: TimerSpec? = nil, score: Score? = nil, layout: [LayoutBlock]? = nil, group: String? = nil,
        sound: String? = nil, sensitive: Bool = false, device: String? = nil, v: Int = 1,
        source: Source? = nil, createdAt: Date? = nil, updatedAt: Date? = nil
    ) {
        self.id = id; self.title = title; self.subtitle = subtitle; self.value = value
        self.progress = progress; self.template = template; self.icon = icon; self.tint = tint
        self.state = state; self.actions = actions; self.priority = priority; self.ttl = ttl
        self.url = url; self.detail = detail; self.status = status; self.history = history
        self.steps = steps; self.timer = timer; self.score = score; self.layout = layout
        self.group = group; self.sound = sound; self.sensitive = sensitive; self.device = device
        self.v = v; self.source = source; self.createdAt = createdAt; self.updatedAt = updatedAt
    }

    /// Applies the field defaults to a sender's draft. Limits are the validator's job (InkbeadCore).
    public init(normalizing draft: ActivityDraft) throws(ModelError) {
        guard let title = draft.title else { throw .missingTitle }
        let template = draft.template ?? Template.inferred(from: draft)
        self.init(
            id: draft.id ?? Activity.slug(title), title: title, subtitle: draft.subtitle, value: draft.value,
            progress: draft.progress, template: template, icon: draft.icon, tint: draft.tint,
            state: draft.state ?? .running, actions: draft.actions, priority: draft.priority ?? .normal,
            ttl: draft.ttl ?? (template == .approval ? 600 : nil), url: draft.url, detail: draft.detail,
            status: draft.status, history: draft.history, steps: draft.steps, timer: draft.timer,
            score: draft.score, layout: draft.layout, group: draft.group, sound: draft.sound,
            sensitive: draft.sensitive ?? (template == .approval), device: draft.device, v: draft.v ?? 1)
    }

    public init(from decoder: any Decoder) throws {
        try self.init(normalizing: ActivityDraft(from: decoder))
        let container = try decoder.container(keyedBy: CodingKeys.self)
        source = try container.decodeIfPresent(Source.self, forKey: .source)
        createdAt = try container.decodeIfPresent(Date.self, forKey: .createdAt)
        updatedAt = try container.decodeIfPresent(Date.self, forKey: .updatedAt)
    }

    /// An `icon` that is exactly one grapheme drawn as emoji. The one rule for the validator and the
    /// renderer, so a sender is warned about exactly the icons that draw the template default (`©`, `™`, `‼` do).
    public static func isEmoji(_ string: String) -> Bool {
        guard string.count == 1, let first = string.unicodeScalars.first else { return false }
        return first.properties.isEmojiPresentation
            || (first.properties.isEmoji && (string.unicodeScalars.count > 1 || first.value > 0x238C))
    }

    /// The default id: a slug of the title (`"Export"` → `export`), within the id rules.
    public static func slug(_ title: String) -> ID {
        var slug = ""
        for scalar in title.lowercased().unicodeScalars {
            if scalar.isASCII, CharacterSet.alphanumerics.contains(scalar) {
                slug.unicodeScalars.append(scalar)
            } else if !slug.isEmpty, slug.last != "-" {
                slug.append("-")
            }
        }
        while slug.last == "-" { slug.removeLast() }
        return String(slug.prefix(64))
    }
}

/// A sender's body for create (POST) before defaults are applied. PATCH bodies are merged as `JSONValue`
/// (RFC 7386) onto the stored object and then decoded as a draft.
public struct ActivityDraft: Codable, Sendable, Equatable {
    public var id: String?
    public var title: String?
    public var subtitle: String?
    public var value: String?
    public var progress: Double?
    public var template: Activity.Template?
    public var icon: String?
    public var tint: String?
    public var state: Activity.State?
    public var actions: [Action]?
    public var priority: Activity.Priority?
    public var ttl: Int?
    public var url: String?
    public var detail: String?
    public var status: String?
    public var history: [Double]?
    public var steps: Steps?
    public var timer: TimerSpec?
    public var score: Score?
    public var layout: [LayoutBlock]?
    public var group: String?
    public var sound: String?
    public var sensitive: Bool?
    public var device: String?
    public var v: Int?

    /// Fields the model does not know, by JSON path (`unknown_field` warnings).
    public var unknownFields: [String] = []
    /// Host-stamped fields a sender tried to set (`ignored_field` warnings).
    public var ignoredFields: [String] = []
    /// Enum values this build does not know, by JSON path, e.g. `["layout[0].style": "primay"]`; the default was used
    /// (or, for a button's `style`, none), with a warning.
    public var unknownValues: [String: String] = [:]

    enum CodingKeys: String, CodingKey, CaseIterable {
        case id, title, subtitle, value, progress, template, icon, tint, state, actions, priority, ttl, url
        case detail, status, history, steps, timer, score, layout, group, sound, sensitive, device, v
    }

    public init(
        id: String? = nil, title: String? = nil, subtitle: String? = nil, value: String? = nil,
        progress: Double? = nil, template: Activity.Template? = nil, icon: String? = nil, tint: String? = nil,
        state: Activity.State? = nil, actions: [Action]? = nil, priority: Activity.Priority? = nil,
        ttl: Int? = nil, url: String? = nil, detail: String? = nil, status: String? = nil,
        history: [Double]? = nil, steps: Steps? = nil, timer: TimerSpec? = nil, score: Score? = nil,
        layout: [LayoutBlock]? = nil, group: String? = nil, sound: String? = nil, sensitive: Bool? = nil,
        device: String? = nil, v: Int? = nil
    ) {
        self.id = id; self.title = title; self.subtitle = subtitle; self.value = value
        self.progress = progress; self.template = template; self.icon = icon; self.tint = tint
        self.state = state; self.actions = actions; self.priority = priority; self.ttl = ttl
        self.url = url; self.detail = detail; self.status = status; self.history = history
        self.steps = steps; self.timer = timer; self.score = score; self.layout = layout
        self.group = group; self.sound = sound; self.sensitive = sensitive; self.device = device; self.v = v
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decodeIfPresent(String.self, forKey: .id)
        title = try c.decodeIfPresent(String.self, forKey: .title)
        subtitle = try c.decodeIfPresent(String.self, forKey: .subtitle)
        value = try c.decodeIfPresent(String.self, forKey: .value)
        progress = try c.decodeIfPresent(Double.self, forKey: .progress)
        template = try c.decodeIfPresent(Activity.Template.self, forKey: .template)
        icon = try c.decodeIfPresent(String.self, forKey: .icon)
        tint = try c.decodeIfPresent(String.self, forKey: .tint)
        state = try c.decodeIfPresent(Activity.State.self, forKey: .state)
        actions = try c.decodeIfPresent([Action].self, forKey: .actions)
        priority = try c.decodeIfPresent(Activity.Priority.self, forKey: .priority)
        ttl = try c.wholeIfPresent(.ttl)
        url = try c.decodeIfPresent(String.self, forKey: .url)
        detail = try c.decodeIfPresent(String.self, forKey: .detail)
        status = try c.decodeIfPresent(String.self, forKey: .status)
        history = try c.decodeIfPresent([Double].self, forKey: .history)
        steps = try c.decodeIfPresent(Steps.self, forKey: .steps)
        timer = try c.decodeIfPresent(TimerSpec.self, forKey: .timer)
        score = try c.decodeIfPresent(Score.self, forKey: .score)
        layout = try c.decodeIfPresent([LayoutBlock].self, forKey: .layout)
        group = try c.decodeIfPresent(String.self, forKey: .group)
        sound = try c.decodeIfPresent(String.self, forKey: .sound)
        sensitive = try c.decodeIfPresent(Bool.self, forKey: .sensitive)
        device = try c.decodeIfPresent(String.self, forKey: .device)
        v = try c.wholeIfPresent(.v)

        let stamped: Set<String> = ["source", "created_at", "updated_at"]
        let known = Set(CodingKeys.allCases.map(\.rawValue))
        let sent = try decoder.container(keyedBy: AnyCodingKey.self).allKeys.map(\.stringValue).sorted()
        unknownFields = sent.filter { !known.contains($0) && !stamped.contains($0) } + Self.unknownFields(inside: try JSONValue(from: decoder))
        ignoredFields = sent.filter { stamped.contains($0) }
        if decoder.codingPath.isEmpty, let collected = decoder.userInfo[UnknownValues.key] as? UnknownValues {
            unknownValues = collected.found
            collected.found = [:]
        }
    }
}

/// A button.
public struct Action: Codable, Sendable, Equatable, Identifiable {
    public var id: String
    public var label: String
    public var style: Style?
    public var url: String?

    public enum Style: String, Codable, Sendable, CaseIterable {
        case `default`, primary, danger
        public init(from decoder: any Decoder) throws { self = try decodeLenient(decoder, fallback: .default) }
    }

    public init(id: String, label: String, style: Style? = nil, url: String? = nil) {
        self.id = id; self.label = label; self.style = style; self.url = url
    }

    enum CodingKeys: String, CodingKey { case id, label, style, url }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        label = try c.decode(String.self, forKey: .label)
        url = try c.decodeIfPresent(String.self, forKey: .url)
        // An unknown style is absent, not `default`, so "with no style the last button is primary" still holds (04 8.1).
        style = nil
        if let raw = try c.decodeIfPresent(String.self, forKey: .style) {
            style = Style(rawValue: raw)
            if style == nil { UnknownValues.note(raw, at: c.codingPath + [CodingKeys.style], in: decoder) }
        }
    }
}

/// `steps`: `{current, total, labels}`; also the `steps` layout block.
public struct Steps: Codable, Sendable, Equatable {
    public var current: Int
    public var total: Int
    public var labels: [String]?

    public init(current: Int, total: Int, labels: [String]? = nil) {
        self.current = current; self.total = total; self.labels = labels
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(current: try c.whole(.current), total: try c.whole(.total), labels: try c.decodeIfPresent([String].self, forKey: .labels))
    }
}

/// `timer`: exactly one of `ends_at` (counts down) or `started_at` (counts up); `paused` freezes at receipt.
public struct TimerSpec: Codable, Sendable, Equatable {
    public var endsAt: Date?
    public var startedAt: Date?
    public var paused: Bool?
    /// Host-stamped: when the host received the pause, so a paused card draws the time frozen at receipt.
    public var pausedAt: Date?

    enum CodingKeys: String, CodingKey {
        case endsAt = "ends_at"
        case startedAt = "started_at"
        case paused
        case pausedAt = "paused_at"
    }

    public init(endsAt: Date? = nil, startedAt: Date? = nil, paused: Bool? = nil, pausedAt: Date? = nil) {
        self.endsAt = endsAt; self.startedAt = startedAt; self.paused = paused; self.pausedAt = pausedAt
    }
}

/// `score`: `{home, away, clock}`.
public struct Score: Codable, Sendable, Equatable {
    public var home: ScoreSide
    public var away: ScoreSide
    public var clock: String?

    public init(home: ScoreSide, away: ScoreSide, clock: String? = nil) {
        self.home = home; self.away = away; self.clock = clock
    }
}

/// One side of a score: `{name, score, icon?, tint?}`, or a bare number as shorthand for `{score}`.
public struct ScoreSide: Codable, Sendable, Equatable {
    public var name: String?
    public var score: ScoreValue
    public var icon: String?
    public var tint: String?

    enum CodingKeys: String, CodingKey { case name, score, icon, tint }

    public init(name: String? = nil, score: ScoreValue, icon: String? = nil, tint: String? = nil) {
        self.name = name; self.score = score; self.icon = icon; self.tint = tint
    }

    public init(from decoder: any Decoder) throws {
        if let number = try? decoder.singleValueContainer().decode(Double.self) {
            self.init(score: .number(number))
            return
        }
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            name: try c.decodeIfPresent(String.self, forKey: .name),
            score: try c.decode(ScoreValue.self, forKey: .score),
            icon: try c.decodeIfPresent(String.self, forKey: .icon),
            tint: try c.decodeIfPresent(String.self, forKey: .tint))
    }
}

/// A score is a number or a short string (`"6-4"`, `"Ad"`).
public enum ScoreValue: Codable, Sendable, Equatable {
    case number(Double)
    case text(String)

    public init(from decoder: any Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let number = try? container.decode(Double.self) {
            self = .number(number)
        } else {
            self = .text(try container.decode(String.self))
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .number(let number): try container.encode(number)
        case .text(let text): try container.encode(text)
        }
    }
}

/// The ten source kinds. Lives here, beside `Source`, because `Activity.source` encodes it.
public enum SourceKind: String, Codable, Sendable, CaseIterable {
    case builtin, cli, token
    case urlApp = "url_app"
    case automation, plugin, recipe, script
    case cloudKey = "cloud_key"
    case webhook
}

/// The host-stamped sender of an activity or widget: `{"kind": ..., "id": ..., "name": ...}`.
/// A sender can never set it (canon section 7).
public struct Source: Codable, Sendable, Hashable {
    public let id: String
    public let kind: SourceKind
    public var name: String

    public init(id: String, kind: SourceKind, name: String) {
        self.id = id; self.kind = kind; self.name = name
    }
}
