import Foundation

// Wire types of the local API.
// Shared by the server (InkbeadServer through InkbeadCore) and the client and CLI (InkbeadClient), so both ends encode
// exactly one shape.

/// The API version reported by `/health` and the `Inkbead-Api` header.
public enum InkbeadAPI {
    public static let version = 1
    /// Path prefix of every route.
    public static let basePath = "/api"
    /// Default loopback port (canon section 7); `api.http.port` overrides it.
    public static let defaultPort: UInt16 = 47317
    /// Response header carrying `version`.
    public static let versionHeader = "Inkbead-Api"
    /// Request header tying an activity to an open event stream.
    public static let holdHeader = "Inkbead-Hold"
    public static let idempotencyHeader = "Idempotency-Key"
}

/// An error `code`. An open set: a client must accept codes it does not know.
public struct APIErrorCode: RawRepresentable, Codable, Sendable, Hashable, CustomStringConvertible {
    public var rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }
    public var description: String { rawValue }

    public static let invalidJSON = APIErrorCode(rawValue: "invalid_json")
    public static let unauthorised = APIErrorCode(rawValue: "unauthorised")
    public static let licenceRequired = APIErrorCode(rawValue: "licence_required")
    public static let forbidden = APIErrorCode(rawValue: "forbidden")
    public static let notFound = APIErrorCode(rawValue: "not_found")
    public static let payloadTooLarge = APIErrorCode(rawValue: "payload_too_large")
    public static let invalidField = APIErrorCode(rawValue: "invalid_field")
    public static let noDeliveryRoute = APIErrorCode(rawValue: "no_delivery_route")
    public static let rateLimited = APIErrorCode(rawValue: "rate_limited")
    public static let tooManyLive = APIErrorCode(rawValue: "too_many_live")
    public static let allowanceExhausted = APIErrorCode(rawValue: "allowance_exhausted")
    /// The app that answers was built without this part.
    public static let notImplemented = APIErrorCode(rawValue: "not_implemented")

    public init(from decoder: any Decoder) throws {
        rawValue = try decoder.singleValueContainer().decode(String.self)
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(rawValue)
    }
}

/// The error object inside `{"error": {...}}`, same shape locally and in the cloud.
public struct APIError: Codable, Sendable, Equatable, Error {
    public var code: APIErrorCode
    /// A JSON path such as `actions[1].label`, for `invalid_field`.
    public var field: String?
    public var message: String
    public var limit: Int?
    /// For `403 forbidden`: `scope`, `device`, `source_capped`, `origin`, `host`, `owner_only`.
    public var reason: String?
    /// One entry per bad field for a `422` with several.
    public var errors: [APIError]?

    public init(code: APIErrorCode, field: String? = nil, message: String, limit: Int? = nil, reason: String? = nil, errors: [APIError]? = nil) {
        self.code = code; self.field = field; self.message = message; self.limit = limit; self.reason = reason; self.errors = errors
    }

    /// The `{"error": {...}}` envelope on the wire.
    public struct Envelope: Codable, Sendable, Equatable {
        public var error: APIError
        public init(error: APIError) { self.error = error }
    }
}

/// One entry of a success's `warnings[]`: `unknown_field`, `unknown_block`, `unknown_template`,
/// `unknown_icon`, `ignored_field`, `image_skipped`, `newer_schema`.
public struct APIWarning: Codable, Sendable, Equatable {
    public var code: String
    public var field: String?
    public var message: String?

    public init(code: String, field: String? = nil, message: String? = nil) {
        self.code = code; self.field = field; self.message = message
    }
}

/// A write's `200` body: the normalised activity with `warnings` and, for a dismissed id, `suppressed` beside its
/// fields, flat.
public struct ActivityResponse: Codable, Sendable, Equatable {
    public var activity: Activity
    public var warnings: [APIWarning]
    /// True when the user dismissed this id: the write was kept but is not shown.
    public var suppressed: Bool

    enum Keys: String, CodingKey { case warnings, suppressed }

    public init(activity: Activity, warnings: [APIWarning] = [], suppressed: Bool = false) {
        self.activity = activity; self.warnings = warnings; self.suppressed = suppressed
    }

    public init(from decoder: any Decoder) throws {
        activity = try Activity(from: decoder)
        let c = try decoder.container(keyedBy: Keys.self)
        warnings = try c.decodeIfPresent([APIWarning].self, forKey: .warnings) ?? []
        suppressed = try c.decodeIfPresent(Bool.self, forKey: .suppressed) ?? false
    }

    public func encode(to encoder: any Encoder) throws {
        try activity.encode(to: encoder)
        var c = encoder.container(keyedBy: Keys.self)
        try c.encode(warnings, forKey: .warnings)
        if suppressed { try c.encode(true, forKey: .suppressed) }
    }
}

/// `GET /activities`: `{"activities": [...]}`.
public struct ActivityList: Codable, Sendable, Equatable {
    public var activities: [Activity]
    public init(activities: [Activity]) { self.activities = activities }
}

/// How `DELETE /activities/{id}?state=` ends an activity: `done` (default), `failed`, or `none`
/// (no tick, no linger).
public enum EndState: String, Codable, Sendable, CaseIterable {
    case done, failed, none
}

/// An event delivered to the sender of an activity: SSE `data`, `inkbead wait`, `inkbead events`.
public struct InkbeadEvent: Codable, Sendable, Equatable, Identifiable {
    public enum Kind: String, Codable, Sendable, CaseIterable {
        /// A real button tap.
        case action
        /// The user ended a live activity.
        case dismiss
        /// The `ttl` lapsed.
        case expired
        /// Added later, so a client may meet it without knowing it: the activity ended with no tap and none of the above, by its
        /// sender (done, failed, none), as `sender_gone`, or revoked; `ask` and `wait` stop waiting on it.
        case ended
    }

    public var type: Kind
    /// Empty when a tile was pressed.
    public var activity: Activity.ID
    /// The Home widget whose button was tapped, sent in place of `activity`.
    public var widget: Widget.ID?
    /// The tapped action's id, for `action`.
    public var action: String?
    public var eventID: String
    public var at: Date
    /// Cloud delivery only.
    public var device: String?

    public var id: String { eventID }

    enum CodingKeys: String, CodingKey {
        case type, activity, widget, action
        case eventID = "event_id"
        case at, device
    }

    public init(type: Kind, activity: Activity.ID, action: String? = nil, eventID: String, at: Date, device: String? = nil, widget: Widget.ID? = nil) {
        self.type = type; self.activity = activity; self.action = action; self.eventID = eventID; self.at = at; self.device = device; self.widget = widget
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        type = try c.decode(Kind.self, forKey: .type)
        widget = try c.decodeIfPresent(Widget.ID.self, forKey: .widget)
        activity = widget == nil ? try c.decode(Activity.ID.self, forKey: .activity) : ""
        action = try c.decodeIfPresent(String.self, forKey: .action)
        eventID = try c.decode(String.self, forKey: .eventID)
        at = try c.decode(Date.self, forKey: .at)
        device = try c.decodeIfPresent(String.self, forKey: .device)
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(type, forKey: .type)
        if let widget { try c.encode(widget, forKey: .widget) } else { try c.encode(activity, forKey: .activity) }
        try c.encodeIfPresent(action, forKey: .action)
        try c.encode(eventID, forKey: .eventID)
        try c.encode(at, forKey: .at)
        try c.encodeIfPresent(device, forKey: .device)
    }
}

/// `GET /health`. Without a token only `ok` and `api`; with one, the rest.
public struct HealthResponse: Codable, Sendable, Equatable {
    public var ok: Bool
    public var api: Int
    public var version: String?
    public var source: Source?
    /// The highest object `v` the host knows.
    public var schema: Int?
    public var templates: [String]?
    public var blocks: [String]?
    /// The local limits that apply to the caller.
    public var limits: HealthLimits?

    public init(ok: Bool = true, api: Int = InkbeadAPI.version, version: String? = nil, source: Source? = nil,
                schema: Int? = nil, templates: [String]? = nil, blocks: [String]? = nil, limits: HealthLimits? = nil) {
        self.ok = ok; self.api = api; self.version = version; self.source = source
        self.schema = schema; self.templates = templates; self.blocks = blocks; self.limits = limits
    }
}

/// `limits` in an authenticated `GET /health`.
public struct HealthLimits: Codable, Sendable, Equatable {
    public var payloadBytes: Int
    public var livePerSource: Int
    public var requestsPerSecond: Int
    public var createsPerMinute: Int
    public var streamsPerSource: Int

    enum CodingKeys: String, CodingKey {
        case payloadBytes = "payload_bytes"
        case livePerSource = "live_per_source"
        case requestsPerSecond = "requests_per_second"
        case createsPerMinute = "creates_per_minute"
        case streamsPerSource = "streams_per_source"
    }

    public init(payloadBytes: Int, livePerSource: Int, requestsPerSecond: Int, createsPerMinute: Int, streamsPerSource: Int) {
        self.payloadBytes = payloadBytes; self.livePerSource = livePerSource; self.requestsPerSecond = requestsPerSecond
        self.createsPerMinute = createsPerMinute; self.streamsPerSource = streamsPerSource
    }
}

/// `GET /sources`: the caller's own record, or every source with the socket's `?scope=all`.
public struct SourceSummary: Codable, Sendable, Equatable {
    public var source: Source
    public var muted: Bool
    public var live: Int

    public init(source: Source, muted: Bool, live: Int) {
        self.source = source; self.muted = muted; self.live = live
    }
}

/// What `inkbead open` (socket `POST /open`) and `inkbead://open` ask the app to show.
public enum OpenTarget: Codable, Sendable, Equatable {
    case live, home, tray, history, console
    /// `pane` is a `SettingsPane` raw value, or `nil` for the last one shown.
    case settings(pane: String?)
    case activity(Activity.ID)
    /// A plugin's folder as the store will show it. Only for the command line: no link and no token gets this far.
    case publish(path: String)

    enum CodingKeys: String, CodingKey { case target, pane, activity, path }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        switch try c.decode(String.self, forKey: .target) {
        case "live": self = .live
        case "home": self = .home
        case "tray": self = .tray
        case "history": self = .history
        case "console": self = .console
        case "settings": self = .settings(pane: try c.decodeIfPresent(String.self, forKey: .pane))
        case "activity": self = .activity(try c.decode(String.self, forKey: .activity))
        case "publish": self = .publish(path: try c.decode(String.self, forKey: .path))
        case let other:
            throw DecodingError.dataCorruptedError(forKey: .target, in: c, debugDescription: "unknown target \(other)")
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .live: try c.encode("live", forKey: .target)
        case .home: try c.encode("home", forKey: .target)
        case .tray: try c.encode("tray", forKey: .target)
        case .history: try c.encode("history", forKey: .target)
        case .console: try c.encode("console", forKey: .target)
        case .settings(let pane):
            try c.encode("settings", forKey: .target)
            try c.encodeIfPresent(pane, forKey: .pane)
        case .activity(let id):
            try c.encode("activity", forKey: .target)
            try c.encode(id, forKey: .activity)
        case .publish(let path):
            try c.encode("publish", forKey: .target)
            try c.encode(path, forKey: .path)
        }
    }
}

/// A named local token as `GET /tokens` lists it: never the secret, only prefix and last 4.
public struct TokenInfo: Codable, Sendable, Equatable {
    public var name: String
    /// `ink_local_…x9Qa`.
    public var display: String
    public var createdAt: Date
    public var lastUsedAt: Date?

    enum CodingKeys: String, CodingKey {
        case name, display
        case createdAt = "created_at"
        case lastUsedAt = "last_used_at"
    }

    public init(name: String, display: String, createdAt: Date, lastUsedAt: Date? = nil) {
        self.name = name; self.display = display; self.createdAt = createdAt; self.lastUsedAt = lastUsedAt
    }
}

/// `POST /tokens` and `inkbead token show|rotate`: the secret, shown once.
public struct TokenSecret: Codable, Sendable, Equatable {
    public var name: String
    public var token: String
    public init(name: String, token: String) { self.name = name; self.token = token }
}
