import Foundation

// Wire types of the owner's routes behind `inkbead config`, `inkbead plugin` and `inkbead dev`.
// They are served on the Unix socket only.

// MARK: - Settings

/// One setting by its dotted key: what it is now, what it takes and what it means.
public struct SettingInfo: Codable, Sendable, Equatable {
    public enum Kind: String, Codable, Sendable {
        case toggle, whole, number, choice, text
        /// Whole numbers, or texts when it has no `minimum`.
        case list
        /// Minutes after midnight.
        case time
    }

    public var key: String
    public var value: JSONValue
    public var type: Kind
    public var minimum: Double?
    public var maximum: Double?
    public var step: Double?
    public var choices: [String]?
    public var help: String
    /// Where the user changes it, such as "Settings › API"; then no command can.
    public var onlyIn: String?

    enum CodingKeys: String, CodingKey {
        case key, value, type, minimum, maximum, step, choices, help
        case onlyIn = "only_in"
    }

    public init(_ key: String, _ value: JSONValue, _ type: Kind, in range: ClosedRange<Double>? = nil, step: Double? = nil, choices: [String]? = nil,
                help: String, onlyIn: String? = nil) {
        self.key = key; self.value = value; self.type = type; minimum = range?.lowerBound; maximum = range?.upperBound
        self.step = step; self.choices = choices; self.help = help; self.onlyIn = onlyIn
    }

    /// The value as a person reads it and as `config set` takes it: `on`, `1.2`, `22:30`, `1,7`.
    public var text: String {
        switch value {
        case .bool(let on): on ? "on" : "off"
        case .number(let minutes) where type == .time: String(format: "%02d:%02d", Int(minutes) / 60, Int(minutes) % 60)
        case .array(let items): items.map(\.plain).joined(separator: ",")
        default: value.plain
        }
    }

    /// "a number from 0.7 to 1.6"
    public var takes: String {
        let range = [minimum, maximum].compactMap { $0.map { JSONValue.number($0).plain } }
        let within = range.count == 2 ? " from \(range[0]) to \(range[1])" : ""
        let steps = step.map { " in steps of \(JSONValue.number($0).plain)" } ?? ""
        if let choices { return choices.count < 2 ? choices.joined() : "\(choices.dropLast().joined(separator: ", ")) or \(choices.last!)" }
        return switch type {
        case .toggle: "on or off"
        case .whole: "a whole number\(within)\(steps)"
        case .number: "a number\(within)\(steps)"
        case .list: minimum == nil ? "texts, with commas between them" : "whole numbers\(within), such as 2,3,4"
        case .time: "a time of day, such as 22:30"
        case .choice, .text: "text"
        }
    }

    /// The value to keep for what a command sends: JSON of the setting's type, or the words typed in a shell. `nil` when
    /// the setting does not take it.
    public func accepted(_ sent: JSONValue) -> JSONValue? {
        let words = sent.plain.trimmingCharacters(in: .whitespaces)
        if let choices {
            guard choices.contains(words) else { return nil }
            return type == .whole ? Double(words).map(JSONValue.number) : .string(words)
        }
        switch type {
        case .toggle:
            if case .bool = sent { return sent }
            return ["on", "true", "yes", "1"].contains(words.lowercased()) ? .bool(true) : ["off", "false", "no", "0"].contains(words.lowercased()) ? .bool(false) : nil
        case .whole, .number:
            return fits(words).map(JSONValue.number)
        case .time:
            if let match = words.wholeMatch(of: /([01]?[0-9]|2[0-3]):([0-5][0-9])/) { return .number(Double(match.1)! * 60 + Double(match.2)!) }
            return fits(words).map(JSONValue.number)
        case .list:
            let items: [JSONValue] = if case .array(let items) = sent { items } else { words.isEmpty ? [] : words.split(separator: ",").map { .string(String($0)) } }
            guard minimum != nil else { return .array(items.map { .string($0.plain.trimmingCharacters(in: .whitespaces)) }) }
            let numbers = items.compactMap { fits($0.plain.trimmingCharacters(in: .whitespaces)) }
            return numbers.count == items.count ? .array(Set(numbers).sorted().map(JSONValue.number)) : nil
        case .text: if case .string = sent { return sent } else { return nil }
        case .choice: return nil
        }
    }

    private func fits(_ words: String) -> Double? {
        guard let number = Double(words), number.isFinite, type == .number || number == number.rounded(), number >= minimum ?? -.infinity, number <= maximum ?? .infinity else { return nil }
        if let step, abs((number / step).rounded() * step - number) > 1e-6 { return nil }
        return number
    }
}

/// `GET /config`.
public struct SettingList: Codable, Sendable, Equatable {
    public var settings: [SettingInfo]
    public init(settings: [SettingInfo]) { self.settings = settings }
}

extension JSONValue {
    /// Text as it is, a whole number without its decimals; a list or an object as JSON.
    fileprivate var plain: String {
        switch self {
        case .string(let text): text
        case .number(let number): number == number.rounded() && abs(number) < 1e15 ? String(Int(number)) : String(number)
        case .bool(let bool): String(bool)
        case .null: ""
        case .array, .object: (try? InkbeadJSON.encoder().encode(self)).map { String(decoding: $0, as: UTF8.self) } ?? ""
        }
    }
}

// MARK: - Plugins

/// An installed plugin, as `GET /plugins` lists it.
public struct PluginInfo: Codable, Sendable, Equatable {
    public var id: String
    public var name: String
    public var version: String
    /// `recipe`, `js` or `script`.
    public var kind: String
    /// `gallery`, `bundled`, `sideload` or `development`.
    public var origin: String
    /// `running`, `off`, `needs_setup`, `check_key`, `sign_in`, `failing`, `retrying`, `paused` or `licence_needed`.
    public var state: String
    /// Why, or what to do.
    public var detail: String?

    public init(id: String, name: String, version: String, kind: String, origin: String, state: String, detail: String? = nil) {
        self.id = id; self.name = name; self.version = version; self.kind = kind; self.origin = origin; self.state = state; self.detail = detail
    }
}

/// `GET /plugins`.
public struct PluginList: Codable, Sendable, Equatable {
    public var plugins: [PluginInfo]
    public init(plugins: [PluginInfo]) { self.plugins = plugins }
}

/// `POST /plugins`: the id of a gallery plugin, or the full path of a folder, a zip or a recipe file.
public struct InstallRequest: Codable, Sendable, Equatable {
    public var id: String?
    public var path: String?
    public init(id: String? = nil, path: String? = nil) { self.id = id; self.path = path }
}

/// What becomes of a `POST /plugins`, as its stream tells it. Only the user's own press on the sheet makes `installed`.
public struct InstallEvent: Codable, Sendable, Equatable {
    public enum Kind: String, Codable, Sendable { case waiting, installed, cancelled, failed }
    public var type: Kind
    public var plugin: PluginInfo?
    public var message: String?
    /// For `failed`, the status an answer would have: 404 when there is no such plugin.
    public var status: Int?

    public init(_ type: Kind, plugin: PluginInfo? = nil, message: String? = nil, status: Int? = nil) {
        self.type = type; self.plugin = plugin; self.message = message; self.status = status
    }
}

/// One problem of a plugin's folder, as an editor or a person needs it.
public struct PluginProblem: Codable, Sendable, Equatable {
    public enum Severity: String, Codable, Sendable { case error, warning }

    /// Inside the folder.
    public var file: String
    /// Both from 1; `nil` when the file as a whole is meant.
    public var line: Int?
    public var column: Int?
    /// The field, such as `network.allowedHosts[0]`; empty for the file.
    public var path: String
    public var severity: Severity
    public var message: String
    /// What to do, where the message does not say it.
    public var fix: String?

    public init(file: String, line: Int? = nil, column: Int? = nil, path: String = "", severity: Severity = .error, message: String, fix: String? = nil) {
        self.file = file; self.line = line; self.column = column; self.path = path; self.severity = severity; self.message = message; self.fix = fix
    }

    /// "version must be three numbers, such as 1.0.0"
    public var sentence: String {
        let subject = !path.isEmpty ? "\(path) " : ["has ", "shows "].contains(where: message.hasPrefix) ? "the plugin " : ""
        return ([subject + message] + [fix].compactMap { $0 }).joined(separator: ". ")
    }

    /// `kate.weather/manifest.json:4:14: error: version must be three numbers, such as 1.0.0`, which editors can follow.
    public func line(in folder: String) -> String {
        let place = file.isEmpty ? folder : (folder.hasSuffix("/") ? folder : folder + "/") + file
        return ([place] + [line, column].compactMap { $0.map(String.init) } + [" \(severity.rawValue)", " \(sentence)"]).joined(separator: ":")
    }
}

// MARK: - Development

/// `POST /dev/sessions`: a folder to run as a plugin until the connection closes.
public struct DevelopmentRequest: Codable, Sendable, Equatable {
    /// The full path of the folder.
    public var path: String
    /// Make a fixture of what the services answer.
    public var record: Bool?
    /// Given to the plugin after every load: `{"headers": {}, "query": {}, "body": {}}`.
    public var webhook: JSONValue?

    public init(path: String, record: Bool? = nil, webhook: JSONValue? = nil) { self.path = path; self.record = record; self.webhook = webhook }
}

/// One thing a development session has to say.
public struct DevelopmentEvent: Codable, Sendable, Equatable {
    public enum Kind: String, Codable, Sendable {
        /// The files as they are now are running: at the start and after every save.
        case loaded
        /// They are not: `problems` or `message` says why. What ran before goes on.
        case refused
        /// It cannot run yet; `message` says what for.
        case waiting
        /// A line of the plugin's own log, or an error of its code.
        case log
        /// One request it made.
        case request
        /// One of its callbacks has ended.
        case run
        /// `fixture` is a file for its `fixtures` folder.
        case recorded
        /// Nothing more will come.
        case ended
    }

    public var type: Kind
    public var at: Date
    public var plugin: PluginInfo?
    public var problems: [PluginProblem]?
    /// `info`, `warn` or `error`.
    public var level: String?
    public var message: String?
    /// `refresh`, `onAction`, `onWebhook` or `onSettingsChanged`. For `loaded`, the run that follows, if one does.
    public var callback: String?
    public var seconds: Double?
    /// The run failed.
    public var failed: Bool?
    /// What the plugin has in the island now, a line for each card and tile.
    public var shows: [String]?
    public var fixture: JSONValue?

    public init(_ type: Kind, at: Date = .now, plugin: PluginInfo? = nil, problems: [PluginProblem]? = nil, level: String? = nil, message: String? = nil,
                callback: String? = nil, seconds: Double? = nil, failed: Bool? = nil, shows: [String]? = nil, fixture: JSONValue? = nil) {
        self.type = type; self.at = at; self.plugin = plugin; self.problems = problems; self.level = level; self.message = message
        self.callback = callback; self.seconds = seconds; self.failed = failed; self.shows = shows; self.fixture = fixture
    }
}
