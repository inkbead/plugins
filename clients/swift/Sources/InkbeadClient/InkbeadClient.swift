import Foundation
@_exported import InkbeadModel

/// The Swift client the `inkbead` CLI uses: HTTP/1.1 over the Unix socket
/// first, loopback HTTP with the local token as the fallback. It never launches the app and never leaves the Mac.
/// The open package cannot see the app's `Brand`, so it carries its own copy of the names it needs.
public struct InkbeadClient: Sendable {
    public static let cliName = "inkbead"
    public static let bundleID = "app.inkbead.Inkbead"
    static let supportDirectory = "Inkbead"
    static let socketFile = "inkbead.sock"
    static let tokenFile = "token"

    public enum ClientError: Error, Equatable, Sendable {
        case notImplemented
        /// Nothing listens on the socket or the port (CLI exit 3).
        case appNotRunning
        /// The app answered with an error envelope.
        case api(status: Int, error: APIError)
        /// HTTP was needed and no token was found (argument, `INKBEAD_LOCAL_TOKEN`, token file).
        case noToken
        case transport(String)
        case decoding(String)
        /// The events stream's resume id left the server's buffer: list again.
        case streamReset
    }

    /// How requests travel.
    public enum Transport: Sendable, Equatable {
        /// No credential; owner routes allowed.
        case socket(path: String)
        /// `http://127.0.0.1:<port>/api` with `Authorization: Bearer <token>`.
        case http(port: UInt16, token: String)
    }

    /// One request as the client sends it; `path` is under `/api`.
    public struct Request: Sendable, Equatable {
        public var method: String
        public var path: String
        public var query: [String: String]
        public var headers: [String: String]
        public var body: Data?

        public init(method: String, path: String, query: [String: String] = [:], headers: [String: String] = [:], body: Data? = nil) {
            self.method = method; self.path = path; self.query = query; self.headers = headers; self.body = body
        }
    }

    /// One response as the client received it.
    public struct Response: Sendable, Equatable {
        public var status: Int
        public var headers: [String: String]
        public var body: Data

        public init(status: Int, headers: [String: String] = [:], body: Data = Data()) {
            self.status = status; self.headers = headers; self.body = body
        }
    }

    /// Per-write options: `?strict=1`, `Idempotency-Key`, `Inkbead-Hold`.
    public struct WriteOptions: Sendable, Equatable {
        public var strict: Bool
        public var idempotencyKey: String?
        /// A stream id from an open `events` stream: the activity ends as `sender_gone` if the stream drops.
        public var hold: String?

        public init(strict: Bool = false, idempotencyKey: String? = nil, hold: String? = nil) {
            self.strict = strict; self.idempotencyKey = idempotencyKey; self.hold = hold
        }
    }

    public let transport: Transport

    public init(transport: Transport) {
        self.transport = transport
    }

    public init(socketPath: String = InkbeadClient.defaultSocketPath()) {
        self.init(transport: .socket(path: socketPath))
    }

    /// The socket path for `.socket`, else the default one.
    public var socketPath: String {
        if case .socket(let path) = transport { return path }
        return Self.defaultSocketPath()
    }

    /// `INKBEAD_SOCKET`, else the socket in Application Support, else `$TMPDIR` when that path is too long for `sun_path`.
    public static func defaultSocketPath(environment: [String: String] = ProcessInfo.processInfo.environment) -> String {
        if let path = environment["INKBEAD_SOCKET"], !path.isEmpty { return path }
        let path = supportURL.appending(path: socketFile).path(percentEncoded: false)
        // sun_path holds 104 bytes including the terminator.
        if path.utf8.count < 104 { return path }
        return FileManager.default.temporaryDirectory.appending(path: socketFile).path(percentEncoded: false)
    }

    /// `~/Library/Application Support/Inkbead/token`, mode 0600 (canon section 7).
    public static func defaultTokenPath() -> String {
        supportURL.appending(path: tokenFile).path(percentEncoded: false)
    }

    static var supportURL: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appending(path: supportDirectory)
    }

    /// The socket if it exists, else HTTP with the token: the explicit one, `INKBEAD_LOCAL_TOKEN`, then the token file.
    /// With no token either, the socket, which then reports the app as not running.
    public static func local(token: String? = nil, port: UInt16 = InkbeadAPI.defaultPort,
                             environment: [String: String] = ProcessInfo.processInfo.environment,
                             tokenPath: String = InkbeadClient.defaultTokenPath()) -> InkbeadClient {
        let socket = defaultSocketPath(environment: environment)
        if FileManager.default.fileExists(atPath: socket) { return InkbeadClient(socketPath: socket) }
        let file = (try? String(contentsOfFile: tokenPath, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines)
        let found = [token, environment["INKBEAD_LOCAL_TOKEN"], file].compactMap { $0 }.first { !$0.isEmpty }
        guard let found else { return InkbeadClient(socketPath: socket) }
        return InkbeadClient(transport: .http(port: port, token: found))
    }

    // MARK: Requests

    /// Sends one request and returns the raw response; non-2xx is returned, not thrown. `timeout` is in seconds.
    public func send(_ request: Request, timeout: Int = 30) async throws(ClientError) -> Response {
        let transport = transport
        return try await Self.background { () throws(ClientError) in
            let connection = try Connection.open(transport, timeout: timeout)
            defer { connection.close() }
            do throws(ClientError) {
                try connection.write(Self.encode(request, transport: transport))
            } catch {
                // The app answers an oversized body (413) before reading it and may close while the rest is being sent.
                if let response = try? connection.readResponse() { return response }
                throw error
            }
            return try connection.readResponse()
        }
    }

    /// `send`, with a non-2xx answer thrown as `.api`.
    public func perform(_ request: Request, timeout: Int = 30) async throws(ClientError) -> Response {
        let response = try await send(request, timeout: timeout)
        guard (200..<300).contains(response.status) else { throw Self.apiError(response) }
        return response
    }

    /// `POST /activities`: create or replace.
    public func post(_ draft: ActivityDraft, options: WriteOptions = WriteOptions()) async throws(ClientError) -> ActivityResponse {
        try await decode(ActivityResponse.self, perform(write("POST", "/activities", body: Self.json(draft), options)))
    }

    /// `POST /activities` with a raw JSON object, so fields this client does not know still reach the server and its
    /// warnings (the CLI's `--body`).
    public func post(json: JSONValue, options: WriteOptions = WriteOptions()) async throws(ClientError) -> ActivityResponse {
        try await decode(ActivityResponse.self, perform(write("POST", "/activities", body: Self.json(json), options)))
    }

    /// `PATCH /activities/{id}` (RFC 7386).
    public func patch(_ id: Activity.ID, _ patch: JSONValue, options: WriteOptions = WriteOptions()) async throws(ClientError) -> ActivityResponse {
        try await decode(ActivityResponse.self, perform(write("PATCH", "/activities/\(Self.segment(id))", body: Self.json(patch), options)))
    }

    /// `DELETE /activities/{id}?state=`; `all` is the socket's owner scope.
    public func end(_ id: Activity.ID, final state: EndState, all: Bool = false) async throws(ClientError) {
        var query = ["state": state.rawValue]
        if all { query["scope"] = "all" }
        _ = try await perform(Request(method: "DELETE", path: "/activities/\(Self.segment(id))", query: query))
    }

    /// `GET /activities/{id}`.
    public func get(_ id: Activity.ID) async throws(ClientError) -> Activity {
        try await decode(Activity.self, perform(Request(method: "GET", path: "/activities/\(Self.segment(id))")))
    }

    /// `GET /activities`, or every source's with `all` (socket only).
    public func list(all: Bool = false) async throws(ClientError) -> [Activity] {
        try await decode(ActivityList.self, perform(Request(method: "GET", path: "/activities", query: all ? ["scope": "all"] : [:]))).activities
    }

    /// `GET /events` as Server-Sent Events: the stream id from `hello` (for `WriteOptions.hold`), then events. `reset`
    /// means the resume id left the buffer: the stream ends with `.streamReset`, so list again.
    /// `all` follows every source (the socket's owner scope).
    public func events(activity: Activity.ID? = nil, types: Set<InkbeadEvent.Kind>? = nil, lastEventID: String? = nil, all: Bool = false)
        async throws(ClientError) -> (streamID: String, events: AsyncThrowingStream<InkbeadEvent, any Error>) {
        try await EventStream.open(eventsRequest(activity, types, lastEventID, all), transport: transport) { $0.event }
    }

    /// One Server-Sent Events message as received: its type, its raw `data`, and the event when this client knows the type.
    public struct EventMessage: Sendable, Equatable {
        public var type: String
        public var data: Data
        public var event: InkbeadEvent?

        public init(type: String, data: Data, event: InkbeadEvent?) { self.type = type; self.data = data; self.event = event }
    }

    /// `events`, with each message's raw `data` kept, so `--json` passes through fields and types this client does not know.
    public func eventMessages(activity: Activity.ID? = nil, types: Set<InkbeadEvent.Kind>? = nil, lastEventID: String? = nil, all: Bool = false)
        async throws(ClientError) -> (streamID: String, events: AsyncThrowingStream<EventMessage, any Error>) {
        try await EventStream.open(eventsRequest(activity, types, lastEventID, all), transport: transport) { $0 }
    }

    func eventsRequest(_ activity: Activity.ID?, _ types: Set<InkbeadEvent.Kind>?, _ lastEventID: String?, _ all: Bool) -> Data {
        var query: [String: String] = [:]
        if let activity { query["activity"] = activity }
        if let types { query["types"] = types.map(\.rawValue).sorted().joined(separator: ",") }
        if all { query["scope"] = "all" }
        var headers: [String: String] = [:]
        if let lastEventID { headers["Last-Event-ID"] = lastEventID }
        return Self.encode(Request(method: "GET", path: "/events", query: query, headers: headers), transport: transport)
    }

    /// `GET /health`.
    public func health() async throws(ClientError) -> HealthResponse {
        try await decode(HealthResponse.self, perform(Request(method: "GET", path: "/health")))
    }

    /// `GET /sources`.
    public func sources(all: Bool = false) async throws(ClientError) -> [SourceSummary] {
        try await decode([String: [SourceSummary]].self, perform(Request(method: "GET", path: "/sources", query: all ? ["scope": "all"] : [:])))["sources"] ?? []
    }

    /// `POST /open` (socket only).
    public func open(_ target: OpenTarget) async throws(ClientError) {
        _ = try await perform(Request(method: "POST", path: "/open", headers: Self.jsonHeaders, body: Self.json(target)))
    }

    /// `GET /tokens` (socket only).
    public func tokens() async throws(ClientError) -> [TokenInfo] {
        try await decode([String: [TokenInfo]].self, perform(Request(method: "GET", path: "/tokens")))["tokens"] ?? []
    }

    /// `GET /tokens/default` (socket only): the default token, for `inkbead token show`.
    public func defaultToken() async throws(ClientError) -> TokenSecret {
        try await decode(TokenSecret.self, perform(Request(method: "GET", path: "/tokens/default")))
    }

    /// `POST /tokens`: a named token, shown once; `rotate` makes a new default token (old one valid 24 h unless `now`).
    public func createToken(name: String) async throws(ClientError) -> TokenSecret {
        try await decode(TokenSecret.self, perform(Request(method: "POST", path: "/tokens", headers: Self.jsonHeaders,
                                                           body: Self.json(["name": name]))))
    }

    public func revokeToken(name: String) async throws(ClientError) {
        _ = try await perform(Request(method: "DELETE", path: "/tokens/\(Self.segment(name))"))
    }

    public func rotateToken(now: Bool) async throws(ClientError) -> TokenSecret {
        try await decode(TokenSecret.self, perform(Request(method: "POST", path: "/tokens", headers: Self.jsonHeaders,
                                                           body: Self.json(["rotate": true, "now": now]))))
    }

    // MARK: Older signatures, kept

    /// Create or replace an activity (`POST /activities`).
    public func push(_ draft: ActivityDraft) async throws(ClientError) -> Activity {
        try await post(draft).activity
    }

    /// Merge into a live activity (`PATCH /activities/{id}`, RFC 7386).
    public func update(_ id: Activity.ID, patch: JSONValue) async throws(ClientError) -> Activity {
        try await self.patch(id, patch).activity
    }

    /// End a live activity; `nil` and `running` end as done.
    public func end(_ id: Activity.ID, state: Activity.State? = nil) async throws(ClientError) {
        try await end(id, final: state == .failed ? .failed : .done)
    }

    // MARK: Helpers

    static let jsonHeaders = ["Content-Type": "application/json"]

    func write(_ method: String, _ path: String, body: Data, _ options: WriteOptions) -> Request {
        var headers = Self.jsonHeaders
        if let key = options.idempotencyKey { headers[InkbeadAPI.idempotencyHeader] = key }
        if let hold = options.hold { headers[InkbeadAPI.holdHeader] = hold }
        return Request(method: method, path: path, query: options.strict ? ["strict": "1"] : [:], headers: headers, body: body)
    }

    func decode<T: Decodable>(_ type: T.Type, _ response: Response) throws(ClientError) -> T {
        do { return try InkbeadJSON.decoder().decode(T.self, from: response.body) } catch { throw .decoding("\(error)") }
    }

    static func json<T: Encodable>(_ value: T) -> Data { (try? InkbeadJSON.encoder().encode(value)) ?? Data("{}".utf8) }

    /// The error envelope, or a synthetic one when the body is not one.
    public static func apiError(_ response: Response) -> ClientError {
        if let envelope = try? InkbeadJSON.decoder().decode(APIError.Envelope.self, from: response.body) {
            return .api(status: response.status, error: envelope.error)
        }
        let text = String(decoding: response.body, as: UTF8.self)
        return .api(status: response.status, error: APIError(code: APIErrorCode(rawValue: "http_\(response.status)"),
                                                             message: text.isEmpty ? "HTTP \(response.status)" : text))
    }

    static func segment(_ value: String) -> String {
        value.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/?#"))) ?? value
    }

    /// The bytes of one HTTP/1.1 request, one request per connection.
    static func encode(_ request: Request, transport: Transport) -> Data {
        var allowed = CharacterSet.urlQueryAllowed
        allowed.remove(charactersIn: "&=+#")
        var target = InkbeadAPI.basePath + request.path
        if !request.query.isEmpty {
            target += "?" + request.query.sorted { $0.key < $1.key }.map { name, value in
                "\(name.addingPercentEncoding(withAllowedCharacters: allowed) ?? name)=\(value.addingPercentEncoding(withAllowedCharacters: allowed) ?? value)"
            }.joined(separator: "&")
        }
        var headers = request.headers
        switch transport {
        case .socket: headers["Host"] = cliName
        case .http(let port, let token):
            headers["Host"] = "127.0.0.1:\(port)"
            headers["Authorization"] = "Bearer \(token)"
        }
        headers["Connection"] = "close"
        if let body = request.body { headers["Content-Length"] = String(body.count) }
        var head = "\(request.method) \(target) HTTP/1.1\r\n"
        for (name, value) in headers.sorted(by: { $0.key < $1.key }) { head += "\(name): \(value)\r\n" }
        return Data((head + "\r\n").utf8) + (request.body ?? Data())
    }

    /// Runs blocking socket work off the cooperative pool.
    static func background<T: Sendable>(_ work: @escaping @Sendable () throws(ClientError) -> T) async throws(ClientError) -> T {
        let result = await withCheckedContinuation { (continuation: CheckedContinuation<Result<T, ClientError>, Never>) in
            DispatchQueue.global().async {
                do throws(ClientError) { continuation.resume(returning: .success(try work())) } catch { continuation.resume(returning: .failure(error)) }
            }
        }
        return try result.get()
    }
}

/// The CLI's stable exit codes.
public enum ExitCode: Int32, Sendable, CaseIterable {
    case success = 0
    case failure = 1
    case usage = 2
    case unreachable = 3
    case unauthorised = 4
    case notFound = 5
    case invalid = 6
    case limit = 7
    case licence = 8
    /// `ask`/`wait`: another action was tapped.
    case otherAction = 10
    /// `ask`/`wait`: dismissed, or ended without a tap.
    case dismissed = 11
    case timedOut = 124

    /// The code for a client error.
    public init(_ error: InkbeadClient.ClientError) {
        switch error {
        case .appNotRunning: self = .unreachable
        case .api(let status, _):
            switch status {
            // No answer at all, from the cloud.
            case 0: self = .unreachable
            case 401, 403: self = .unauthorised
            case 404: self = .notFound
            case 400, 413, 422: self = .invalid
            case 429: self = .limit
            case 402: self = .licence
            default: self = .failure
            }
        case .noToken: self = .unauthorised
        case .notImplemented, .transport, .decoding, .streamReset: self = .failure
        }
    }
}
