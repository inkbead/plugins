import CryptoKit
import Foundation
import Synchronization

/// The names in this file and in `Cloud` that change with the product's. The others are at the top of `InkbeadClient`.
enum Brand {
    static let name = "Inkbead"
    static let keyPrefix = "ink_"
    static let localToken = "INKBEAD_LOCAL_TOKEN"
    static let cloudURL = URL(string: "https://api.inkbead.app")!
}

/// Live activities in the notch: of this Mac, through the app's local HTTP, or of all your Macs, through the cloud.
///
///     let inkbead = try Inkbead()
///     try await inkbead.push(ActivityDraft(id: "export", title: "Export", value: "64%", progress: 0.64))
public struct Inkbead: Sendable {
    let cloud: Cloud?
    private let key: String?
    private let port: UInt16
    private let optional: Bool
    private let environment: [String: String]
    private let tokenPath: String

    /// `ink_live_…` or `ink_test_…` is the cloud, and `ink_local_…` the app on this Mac. No key is the app too, never the cloud,
    /// whatever the environment holds. With `optional`, an app that is not running is no error: nothing happens then.
    public init(_ key: String? = nil, baseURL: URL? = nil, optional: Bool = false) throws(InkbeadError) {
        try self.init(key, baseURL: baseURL, optional: optional, environment: ProcessInfo.processInfo.environment, tokenPath: InkbeadClient.defaultTokenPath())
    }

    /// For tests: `environment` and `tokenPath` are where a token is looked for when there is no key.
    init(_ key: String?, baseURL: URL? = nil, optional: Bool = false, environment: [String: String], tokenPath: String) throws(InkbeadError) {
        let kinds = ["live_", "test_", "local_"].map { Brand.keyPrefix + $0 }
        // Whole words only: a line break would end the header that the key goes into.
        if let key, !kinds.contains(where: key.hasPrefix) || !key.utf8.allSatisfy({ (0x21...0x7E).contains($0) }) {
            throw InkbeadError(.invalidKey, "not an \(Brand.name) key: it starts with \(kinds.joined(separator: ", ")), and has no spaces or line breaks")
        }
        cloud = key.flatMap { $0.hasPrefix(kinds[2]) ? nil : Cloud(base: baseURL ?? Brand.cloudURL, key: $0) }
        port = baseURL?.port.flatMap(UInt16.init(exactly:)) ?? InkbeadAPI.defaultPort
        (self.key, self.optional, self.environment, self.tokenPath) = (key, optional, environment, tokenPath)
        if let baseURL {
            let here = baseURL.scheme == "http" && ["localhost", "127.0.0.1", "::1"].contains(baseURL.host())
            guard here || (cloud != nil && baseURL.scheme == "https") else { throw InkbeadError(.invalidURL, "baseURL would send the key in the clear") }
        }
    }

    // MARK: Activities

    /// Creates an activity, or replaces the one with its id.
    @discardableResult
    public func push(_ activity: ActivityDraft) async throws -> Written {
        try await optionally(Written(id: activity.id ?? Activity.slug(activity.title ?? ""))) {
            try await write("POST", "/activities", InkbeadJSON.encoder().encode(activity))
        }
    }

    /// Changes the fields that `changes` has. The ones named in `removing`, such as `"subtitle"`, go back to their defaults.
    @discardableResult
    public func update(_ id: Activity.ID, _ changes: ActivityDraft, removing: [String] = []) async throws -> Written {
        try await optionally(Written(id: id)) {
            var patch = try InkbeadJSON.decoder().decode([String: JSONValue].self, from: InkbeadJSON.encoder().encode(changes))
            for field in removing { patch[field] = .null }
            return try await write("PATCH", Self.path(id), InkbeadJSON.encoder().encode(patch))
        }
    }

    /// `.none` takes it away with no tick or cross. One that is already gone is fine.
    public func end(_ id: Activity.ID, state: EndState = .done) async throws {
        try await optionally(()) {
            do {
                _ = try await request("DELETE", Self.path(id), query: ["state": state.rawValue])
            } catch let error as InkbeadError where error.status == 404 {}
        }
    }

    /// The activity, or nil when there is none with this id.
    public func get(_ id: Activity.ID) async throws -> Activity? {
        try await optionally(nil) {
            do {
                return try Self.decode(Activity.self, await request("GET", Self.path(id)))
            } catch let error as InkbeadError where error.status == 404 {
                return nil
            }
        }
    }

    /// Every live activity that this key or token has sent.
    public func list() async throws -> [Activity] {
        try await optionally([]) { try Self.decode(ActivityList.self, await request("GET", "/activities")).activities }
    }

    // MARK: Taps

    /// Asks in the notch, and answers with the id of the pressed button. Nil: nobody pressed one within `timeout`, or it was dismissed.
    public func ask(
        title: String, question: String, detail: String? = nil,
        actions: [Action] = [Action(id: "deny", label: "Deny"), Action(id: "allow", label: "Allow once")], timeout: Duration = .seconds(120)
    ) async throws -> String? {
        let id = "ask-\(Self.hex(8))"
        let until = ContinuousClock.now + timeout
        return try await optionally(nil) {
            let stream = try await open(activity: id)
            defer { stream.close() }
            // Nobody waits for an answer after `ttl`: a killed process leaves no question behind, and a sleeping Mac never shows a late one.
            let ttl = Int(min(max(1, (timeout / .seconds(1)).rounded(.up)), 604_800))
            let card = ActivityDraft(
                id: id, title: title, subtitle: question, template: .approval, state: .needsAction, actions: actions, ttl: ttl, detail: detail)
            var tapped: String?
            do {
                _ = try await write("POST", "/activities", InkbeadJSON.encoder().encode(card), hold: stream.hold)
                tapped = try await Self.answer(id, in: stream.events, until: until)?.action
            } catch is CancellationError {
                await withdraw(id, .none)
                throw CancellationError()
            }
            await withdraw(id, tapped == nil ? .none : .done)
            return tapped
        }
    }

    /// Waits for a press on a live activity. Nil: it ended without one, or nobody pressed within `timeout`.
    public func waitFor(_ id: Activity.ID, timeout: Duration? = nil) async throws -> InkbeadEvent? {
        let until = timeout.map { ContinuousClock.now + $0 }
        return try await optionally(nil) {
            let stream = try await open(activity: id)
            defer { stream.close() }
            let card = try Self.decode(Activity.self, await request("GET", Self.path(id)))
            if card.state == .done || card.state == .failed { return nil }
            // The app replays taps nobody heard, and one may belong to an earlier card. The cloud does not, and its clock is not the Mac's.
            return try await Self.answer(id, in: stream.events, since: cloud == nil ? card.updatedAt : nil, until: until)
        }
    }

    /// Presses and endings, from the moment this returns. So open it first, and then push a card with buttons. A lost connection is
    /// opened again and asks for what it missed; `onReset` is told when some of that is gone, and it is time to `list()` again.
    public func events(
        activity: Activity.ID? = nil, types: Set<InkbeadEvent.Kind>? = nil, onReset: (@Sendable () -> Void)? = nil
    ) async throws -> AsyncThrowingStream<InkbeadEvent, any Error> {
        try await optionally(AsyncThrowingStream { $0.finish() }) { try await open(activity: activity, types: types, onReset: onReset ?? {}).events }
    }

    // MARK: Work

    /// The activity of a `run`.
    public struct Card: Sendable {
        public let id: Activity.ID
        let inkbead: Inkbead

        /// An app that goes away does not stop the work, so only a field that is wrong throws.
        public func update(_ changes: ActivityDraft, removing: [String] = []) async throws {
            do {
                try await inkbead.update(id, changes, removing: removing)
            } catch let error as InkbeadError where ![400, 413, 422].contains(error.status) {
            } catch is InkbeadUnavailableError {}
        }
    }

    /// Runs `work` under an activity that says Running, then Done or Failed, and how long it took. A refused activity throws
    /// before the work starts; from then on only the work decides the outcome.
    public func run<Value>(
        _ title: String, isolation: isolated (any Actor)? = #isolation, _ work: (Card) async throws -> Value
    ) async throws -> Value {
        let id = "run-\(Activity.slug(title).prefix(48))-\(Self.hex(4))"
        let started = Date.now
        let clock = ContinuousClock.now
        // On this Mac the activity is tied to a stream, so it does not outlive a killed process.
        let stream = cloud == nil ? try? await open(activity: id) : nil
        defer { stream?.close() }
        let hold = stream?.hold
        func finish(_ state: Activity.State, _ status: String, detail: String? = nil) async {
            let card = ActivityDraft(id: id, title: title, subtitle: Self.duration(ContinuousClock.now - clock), state: state, detail: detail, status: status)
            // In a task of its own: the one we are in may have been cancelled.
            await Task { _ = try? await write("POST", "/activities", InkbeadJSON.encoder().encode(card), hold: hold) }.value
        }
        try await optionally(()) {
            let card = ActivityDraft(id: id, title: title, state: .running, status: "Running", timer: TimerSpec(startedAt: started))
            _ = try await write("POST", "/activities", InkbeadJSON.encoder().encode(card), hold: hold)
        }
        let result: Value
        do {
            result = try await work(Card(id: id, inkbead: self))
        } catch {
            // The message stays on this Mac: it may hold anything.
            await finish(.failed, error is CancellationError ? "Cancelled" : "Failed", detail: cloud == nil ? Self.firstLine(error) : nil)
            throw error
        }
        await finish(.done, "Done")
        return result
    }

    // MARK: Widgets

    /// Tiles on Home, on this Mac only.
    public struct Widgets: Sendable {
        let inkbead: Inkbead

        /// Puts a tile on Home, or replaces the one with its id.
        public func set(_ widget: Widget) async throws {
            try await write("PUT", widget.id, InkbeadJSON.encoder().encode(widget))
        }

        public func remove(_ id: Widget.ID) async throws {
            try await write("DELETE", id)
        }

        private func write(_ method: String, _ id: Widget.ID, _ body: Data? = nil) async throws {
            guard inkbead.cloud == nil else { throw InkbeadError(.localOnly, "widgets exist on the Mac itself, not in the cloud") }
            _ = try await inkbead.optionally(Data()) { try await inkbead.request(method, "/widgets/\(InkbeadClient.segment(id))", body: body) }
        }
    }

    public var widget: Widgets { Widgets(inkbead: self) }

    // MARK: The way there

    /// With `optional`, an app that is not running, or whose trial has ended, is no error.
    private func optionally<Value>(_ instead: @autoclosure () -> Value, _ work: () async throws -> Value) async throws -> Value {
        do {
            return try await work()
        } catch where optional && (error is InkbeadUnavailableError || (error as? InkbeadError)?.status == 402) {
            return instead()
        }
    }

    func write(_ method: String, _ path: String, _ body: Data, hold: String? = nil) async throws -> Written {
        try Self.decode(Written.self, await request(method, path, body: body, hold: hold))
    }

    /// One request. The cloud gets more tries when it is busy or the network fails, never when a limit or the licence says no.
    private func request(_ method: String, _ path: String, query: [String: String] = [:], body: Data? = nil, hold: String? = nil) async throws -> Data {
        var request = InkbeadClient.Request(method: method, path: path, query: query, headers: body == nil ? [:] : InkbeadClient.jsonHeaders, body: body)
        guard let cloud else {
            request.headers[InkbeadAPI.holdHeader] = hold
            let asked = request
            return try Self.checked(await local { client throws(InkbeadClient.ClientError) in try await client.send(asked) })
        }
        if method != "GET" { request.headers[InkbeadAPI.idempotencyHeader] = UUID().uuidString }
        var tries = 0
        while true {
            do {
                return try Self.checked(await cloud.send(request))
            } catch where tries < 3 && Self.passes(error, soon: true) {
                try await Task.sleep(for: Self.asked(error) ?? .milliseconds(500 << tries))
                tries += 1
            }
        }
    }

    /// Looked up every time: the app may start, or its token change, after us.
    private var token: String? {
        func word(_ text: String?) -> String? {
            let word = text?.trimmingCharacters(in: .whitespacesAndNewlines)
            return word?.isEmpty == false ? word : nil
        }
        return key ?? word(environment[Brand.localToken]) ?? word(try? String(contentsOfFile: tokenPath, encoding: .utf8))
    }

    private func local<Value: Sendable>(_ work: (InkbeadClient) async throws(InkbeadClient.ClientError) -> Value) async throws -> Value {
        guard let token else { throw InkbeadUnavailableError(errorDescription: "no local token: open \(Brand.name), or pass a token from its Settings › API") }
        do throws(InkbeadClient.ClientError) {
            return try await work(InkbeadClient(transport: .http(port: port, token: token)))
        } catch {
            switch error {
            case .api(let status, let details): throw InkbeadError(status: status, details: details)
            case .transport(let reason): throw InkbeadUnavailableError(errorDescription: reason)
            default: throw InkbeadUnavailableError(errorDescription: "\(Brand.name) is not running on this Mac")
            }
        }
    }

    private func withdraw(_ id: Activity.ID, _ state: EndState) async {
        // In a task of its own: the one we are in may have been cancelled.
        await Task { try? await end(id, state: state) }.value
    }

    private static func checked(_ response: InkbeadClient.Response) throws(InkbeadError) -> Data {
        guard 200..<300 ~= response.status else { throw InkbeadError(response) }
        return response.body
    }

    private static func decode<Value: Decodable>(_ type: Value.Type, _ body: Data) throws(InkbeadError) -> Value {
        do { return try InkbeadJSON.decoder().decode(type, from: body) } catch { throw InkbeadError(.unexpectedAnswer, "unexpected answer: \(error)") }
    }

    /// Whether the same request may work in a moment. A server may ask for a day: `soon` is for whoever waits for an answer.
    private static func passes(_ error: any Error, soon: Bool = false) -> Bool {
        guard let error = error as? InkbeadError else { return error is InkbeadUnavailableError }
        return (error.code == .rateLimited || (error.status ?? 0) >= 500) && (!soon || error.retryAfter ?? 0 <= 60)
    }

    /// How long the server asked to wait; at most a day, because a sleep of centuries is a crash.
    private static func asked(_ error: any Error) -> Duration? { (error as? InkbeadError)?.retryAfter.map { .seconds(min($0, 86_400)) } }

    private static func path(_ id: Activity.ID) -> String { "/activities/\(InkbeadClient.segment(id))" }

    private static func hex(_ length: Int) -> String { String(UUID().uuidString.replacing("-", with: "").lowercased().prefix(length)) }

    static func duration(_ time: Duration) -> String {
        let seconds = time / .seconds(1)
        if seconds < 60 { return String(format: "%.1f s", seconds) }
        let whole = Int(seconds.rounded())
        return whole < 3600 ? String(format: "%d min %02d s", whole / 60, whole % 60) : String(format: "%d h %02d min", whole / 3600, whole % 3600 / 60)
    }

    /// `localizedDescription` says only the number of an error that has no words of its own.
    static func firstLine(_ error: any Error) -> String? {
        let words = (error as? any LocalizedError)?.errorDescription ?? (error as NSError).userInfo[NSLocalizedDescriptionKey] as? String ?? "\(error)"
        let line = words.prefix { !$0.isNewline }.prefix(500)
        return line.isEmpty ? nil : String(line)
    }

    // MARK: Event streams

    /// Every stream it takes, open: one on this Mac, one for each Mac in the cloud, also for one that joins later. Without
    /// `onReset`, events that are lost end it.
    private func open(activity: Activity.ID?, types: Set<InkbeadEvent.Kind>? = nil, onReset: (@Sendable () -> Void)? = nil) async throws
        -> (hold: String?, events: AsyncThrowingStream<InkbeadEvent, any Error>, close: @Sendable () -> Void) {
        var query: [String: String] = [:]
        query["activity"] = activity
        query["types"] = types.map { ($0.map(\.rawValue).sorted() + (cloud == nil ? [] : ["devices"])).joined(separator: ",") }
        let macs = cloud == nil ? [] : try await macs()
        let lines = try await withThrowingTaskGroup(of: (mac: String?, line: Line).self) { group in
            // With none, the cloud says in words what is missing.
            for mac in macs.isEmpty ? [nil] : macs.map(Optional.some) {
                query["device"] = mac
                group.addTask { [query] in (mac, try await connect(query)) }
            }
            return try await group.reduce(into: []) { $0.append($1) }
        }
        let (events, continuation) = AsyncThrowingStream.makeStream(of: InkbeadEvent.self)
        query["device"] = nil
        let hearing = Hearing(query: query, events: continuation, onReset: onReset)
        continuation.onTermination = { _ in hearing.close() }
        for (mac, line) in lines { hear(mac, line, hearing) }
        return (lines[0].line.id, events, hearing.close)
    }

    /// The streams behind one that a caller reads.
    private final class Hearing: Sendable {
        let query: [String: String]
        let events: AsyncThrowingStream<InkbeadEvent, any Error>.Continuation
        let onReset: (@Sendable () -> Void)?
        /// By the Mac's id, or nil for this one; nothing once closed.
        private let followers = Mutex<[String?: Task<Void, Never>]?>([:])

        init(query: [String: String], events: AsyncThrowingStream<InkbeadEvent, any Error>.Continuation, onReset: (@Sendable () -> Void)?) {
            (self.query, self.events, self.onReset) = (query, events, onReset)
        }

        func add(_ mac: String?, _ follow: @escaping @Sendable () async -> Void) {
            followers.withLock { if $0 != nil, $0?[mac] == nil { $0?[mac] = Task(operation: follow) } }
        }

        /// Whether other Macs are still heard.
        func remove(_ mac: String?) -> Bool {
            followers.withLock {
                $0?[mac] = nil
                return $0?.isEmpty == false
            }
        }

        @Sendable func close() {
            followers.withLock {
                $0?.values.forEach { $0.cancel() }
                $0 = nil
            }
        }
    }

    private func macs() async throws -> [String] {
        struct Devices: Decodable {
            struct Device: Decodable { var id: String }
            var devices: [Device]
        }
        return try Self.decode(Devices.self, await request("GET", "/devices")).devices.map(\.id)
    }

    private func hear(_ mac: String?, _ line: Line?, _ hearing: Hearing) {
        hearing.add(mac) {
            do { try await follow(mac, line, hearing) } catch {
                let refused = error as? InkbeadError
                // The key no longer reaches this Mac: the others go on.
                if hearing.remove(mac), refused?.status == 403, refused?.details.reason == "device" { return }
                hearing.events.finish(throwing: error)
            }
        }
    }

    /// Passes a stream's events on, and opens it again whenever it is lost, from the last event it had.
    private func follow(_ mac: String?, _ first: Line?, _ hearing: Hearing) async throws {
        var query = hearing.query
        query["device"] = mac
        // Not awaited: a slow answer would hold up the taps. One that fails is made good when a stream is opened again.
        func look() { Task { for mac in (try? await macs()) ?? [] { hear(mac, nil, hearing) } } }
        var line = if let first { first } else { try await connect(query, failures: 0) }
        var last = line.last
        var failures = 0
        while true {
            let since = ContinuousClock.now
            while let message = await line.next() {
                switch message {
                case .hello: break
                case .devices: look()
                case .event(let event):
                    last = event.eventID
                    hearing.events.yield(event)
                case .reset:
                    last = line.last
                    guard let onReset = hearing.onReset else { return hearing.events.finish() }
                    onReset()
                }
            }
            // A stream that ends sooner counts as one that failed: a cloud in trouble may say hello and hang up, over and over.
            if ContinuousClock.now - since > .seconds(30) { failures = 0 }
            line = try await connect(query, after: last, failures: failures)
            last = line.last ?? last
            if mac != nil { look() }
            failures += 1
        }
    }

    /// An open stream. The first one gives up early, so that the caller hears of a wrong key or a missing app; later ones, which
    /// have `failures` behind them, never do.
    private func connect(_ query: [String: String], after last: String? = nil, failures: Int? = nil) async throws -> Line {
        // Spread out, so a cloud that comes back is not met by everyone at once.
        func pause(_ tries: Int) -> Duration { .seconds(min(0.25 * pow(2, Double(tries)), 30) * .random(in: 0.5...1)) }
        var wait = failures.map(pause) ?? .zero
        var tries = failures ?? 0
        while true {
            try await Task.sleep(for: wait)
            do {
                return try await listen(InkbeadClient.Request(method: "GET", path: "/events", query: query, headers: last.map { ["Last-Event-ID": $0] } ?? [:]))
            } catch {
                guard failures != nil ? Self.passes(error) : cloud != nil && tries < 3 && Self.passes(error, soon: true) else { throw error }
                tries += 1
                wait = Self.asked(error) ?? pause(tries)
            }
        }
    }

    private func listen(_ request: InkbeadClient.Request) async throws -> Line {
        if let cloud { return try await cloud.listen(request) }
        let (id, events) = try await local { client throws(InkbeadClient.ClientError) in
            try await EventStream.open(InkbeadClient.encode(request, transport: client.transport), transport: client.transport) { $0.event }
        }
        return Line(id: id) {
            var iterator = events.makeAsyncIterator()
            do {
                return try await iterator.next().map(Line.Message.event)
            } catch InkbeadClient.ClientError.streamReset {
                return .reset
            } catch {
                return nil
            }
        }
    }

    /// The tap that answers a card; nil when it ends another way, or at `until`. `since` leaves out the ones of an earlier card, also
    /// one of the same millisecond: the app takes none on a new question for its first 0.4 seconds.
    private static func answer(
        _ id: Activity.ID, in events: AsyncThrowingStream<InkbeadEvent, any Error>, since: Date? = nil, until: ContinuousClock.Instant?
    ) async throws -> InkbeadEvent? {
        let answer = try await withThrowingTaskGroup(of: InkbeadEvent?.self) { group in
            defer { group.cancelAll() }
            group.addTask {
                for try await event in events where event.activity == id && since.map({ event.at > $0 }) ?? true {
                    return event.type == .action ? event : nil
                }
                return nil
            }
            if let until {
                group.addTask {
                    try await Task.sleep(until: until, clock: .continuous)
                    return nil
                }
            }
            return try await group.next() ?? nil
        }
        try Task.checkCancellation()
        return answer
    }
}

/// One connection to an event stream, closed when nobody holds it any more.
struct Line: Sendable {
    enum Message: Sendable {
        /// With the event to go on from, from the cloud.
        case hello(String?)
        case event(InkbeadEvent), devices, reset
    }

    /// For `Inkbead-Hold`: the app ends an activity whose stream has gone.
    var id: String?
    /// Where to go on from if it is lost before its first event.
    var last: String?
    /// The next message; nil once the connection is lost, or the task that waits is cancelled.
    var next: @Sendable () async -> Message?
}

// MARK: Answers

/// What a push or an update did.
public struct Written: Decodable, Sendable {
    public var id: Activity.ID
    /// As the app stored it. Nil while every Mac of the key is away, and with `optional` while the app is.
    public var activity: Activity?
    /// What the app did not know, or left out.
    public var warnings: [APIWarning] = []
    /// The user dismissed this id: writes are kept but not shown until it is ended.
    public var suppressed = false
    /// Cloud only: what happened on each Mac.
    public var results: [Delivery] = []

    public struct Delivery: Decodable, Sendable {
        /// The Mac's short name.
        public var device: String
        /// `delivered`, `queued` until the Mac is back, `dropped` or `failed`.
        public var status: String
        /// Why it failed.
        public var error: APIWarning?
    }

    init(id: Activity.ID) { self.id = id }

    enum CodingKeys: String, CodingKey { case id, warnings, suppressed, results }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        warnings = try c.decodeIfPresent([APIWarning].self, forKey: .warnings) ?? []
        suppressed = try c.decodeIfPresent(Bool.self, forKey: .suppressed) ?? false
        results = try c.decodeIfPresent([Delivery].self, forKey: .results) ?? []
        // Until a Mac has it, the cloud knows of an update no more than its id.
        activity = try? Activity(from: decoder)
    }
}

/// What the app or the cloud answered instead of doing it.
public struct InkbeadError: LocalizedError, Sendable, Equatable {
    /// The HTTP status. Nil when this library refused.
    public var status: Int?
    /// The answer's error object.
    public var details: APIError
    /// Seconds until it may work again, when the server said so.
    public var retryAfter: Int?

    public var code: APIErrorCode { details.code }
    /// The field that is wrong, such as `actions[1].label`.
    public var field: String? { details.field }
    public var errorDescription: String? { details.message }

    init(status: Int? = nil, details: APIError, retryAfter: Int? = nil) {
        self.status = status
        self.details = details
        self.retryAfter = retryAfter
    }

    init(_ code: APIErrorCode, _ message: String) { self.init(details: APIError(code: code, message: message)) }

    init(_ response: InkbeadClient.Response) {
        let envelope = try? InkbeadJSON.decoder().decode(APIError.Envelope.self, from: response.body)
        self.init(
            status: response.status, details: envelope?.error ?? APIError(code: .unexpectedAnswer, message: "unexpected answer (HTTP \(response.status))"),
            retryAfter: response.headers["retry-after"].flatMap(Int.init).flatMap { $0 > 0 ? $0 : nil })
    }
}

/// Nobody answered: the app is not running, or the cloud cannot be reached.
public struct InkbeadUnavailableError: LocalizedError, Sendable {
    public var errorDescription: String?
}

/// The codes that this library adds to those of the API.
extension APIErrorCode {
    public static let invalidKey = APIErrorCode(rawValue: "invalid_key")
    public static let invalidURL = APIErrorCode(rawValue: "invalid_url")
    public static let localOnly = APIErrorCode(rawValue: "local_only")
    public static let badSignature = APIErrorCode(rawValue: "bad_signature")
    public static let unexpectedAnswer = APIErrorCode(rawValue: "unexpected_answer")
}

/// Checks a callback of the cloud (Standard Webhooks) and returns its event. Throws an `InkbeadError` with the code `bad_signature`
/// when it is not the cloud's, or older than five minutes. `body` is the request's, as it came.
public func verifyCallback(headers: [String: String], body: Data, secret: String) throws(InkbeadError) -> InkbeadEvent {
    // Anyone can sign with an empty key, which is what a missing setting would give us.
    guard let key = Data(base64Encoded: secret.hasPrefix("whsec_") ? String(secret.dropFirst(6)) : secret), !key.isEmpty else {
        throw InkbeadError(.invalidKey, "secret is the callback secret of a key: it starts with whsec_")
    }
    let given = Dictionary(headers.map { ($0.lowercased(), $1) }) { first, _ in first }
    let (id, timestamp, signatures) = (given["webhook-id"] ?? "", given["webhook-timestamp"] ?? "", given["webhook-signature"] ?? "")
    guard let sent = Double(timestamp), abs(Date.now.timeIntervalSince1970 - sent) <= 300 else {
        throw InkbeadError(.badSignature, "this callback is too old, or has no time")
    }
    let signed = Data("\(id).\(timestamp).".utf8) + body
    let genuine = signatures.split(separator: " ").contains { signature in
        guard signature.hasPrefix("v1,"), let code = Data(base64Encoded: String(signature.dropFirst(3))) else { return false }
        return HMAC<SHA256>.isValidAuthenticationCode(code, authenticating: signed, using: SymmetricKey(data: key))
    }
    guard genuine else { throw InkbeadError(.badSignature, "this callback is not signed with the key's secret") }
    do { return try InkbeadJSON.decoder().decode(InkbeadEvent.self, from: body) } catch { throw InkbeadError(.unexpectedAnswer, "a kind of event that this version does not know") }
}
