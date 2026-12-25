import Foundation
import Synchronization

/// The way to the cloud, through whatever proxy the Mac is set to.
struct Cloud: Sendable {
    let base: URL
    let key: String
    /// How long a stream may take to say hello, and how often it is then asked whether it still lives. Shorter in tests.
    var patience = (hello: Duration.seconds(10), ping: Duration.seconds(50))

    private static let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(configuration: configuration)
    }()

    func send(_ request: InkbeadClient.Request) async throws -> InkbeadClient.Response {
        do {
            let (body, response) = try await Self.session.data(for: urlRequest(request), delegate: NoRedirects())
            return Self.answer(response, body)
        } catch {
            try Task.checkCancellation()
            throw unreachable(error.localizedDescription)
        }
    }

    /// An event stream, once it has said hello.
    func listen(_ request: InkbeadClient.Request) async throws -> Line {
        let socket = Socket(Self.session.webSocketTask(with: urlRequest(request, scheme: base.scheme == "http" ? "ws" : "wss")), patience)
        if case .hello(let last) = await socket.next() { return Line(last: last) { await socket.next() } }
        try Task.checkCancellation()
        guard let status = socket.status, status != 101 else { throw unreachable("the event stream did not open") }
        // A refused WebSocket gives the status only. A plain request is refused in words.
        do {
            let (bytes, response) = try await Self.session.bytes(for: urlRequest(request), delegate: NoRedirects())
            defer { bytes.task.cancel() }
            let answer = Self.answer(response, Data())
            guard answer.status != 200 else { throw unreachable("the event stream did not open") }
            throw InkbeadError(InkbeadClient.Response(
                status: answer.status, headers: answer.headers, body: try await bytes.prefix(65_536).reduce(into: Data()) { $0.append($1) }))
        } catch let error as URLError {
            try Task.checkCancellation()
            throw unreachable(error.localizedDescription)
        }
    }

    private func unreachable(_ reason: String) -> InkbeadUnavailableError {
        InkbeadUnavailableError(errorDescription: "cannot reach \(base.host() ?? "the cloud"): \(reason)")
    }

    private func urlRequest(_ request: InkbeadClient.Request, scheme: String? = nil) -> URLRequest {
        var address = URLComponents(url: base, resolvingAgainstBaseURL: false)!
        address.scheme = scheme ?? base.scheme
        address.percentEncodedPath = base.path().trimmingSuffix("/") + request.path
        if !request.query.isEmpty {
            address.queryItems = request.query.map { URLQueryItem(name: $0, value: $1) }
            address.percentEncodedQuery = address.percentEncodedQuery?.replacing("+", with: "%2B") // else it means a space
        }
        var result = URLRequest(url: address.url!, timeoutInterval: 30)
        result.httpMethod = request.method
        result.httpBody = request.body
        for (name, value) in request.headers { result.setValue(value, forHTTPHeaderField: name) }
        result.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        result.setValue("\(InkbeadClient.cliName)-swift/\(InkbeadClient.version)", forHTTPHeaderField: "User-Agent")
        return result
    }

    private static func answer(_ response: URLResponse, _ body: Data) -> InkbeadClient.Response {
        let http = response as! HTTPURLResponse
        let headers = http.allHeaderFields.map { ("\($0)".lowercased(), "\($1)") }
        return InkbeadClient.Response(status: http.statusCode, headers: Dictionary(headers) { first, _ in first }, body: body)
    }

    /// Not followed: a redirect would carry the key somewhere else.
    private final class NoRedirects: NSObject, URLSessionTaskDelegate {
        func urlSession(
            _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest
        ) async -> URLRequest? { nil }
    }

    /// The event stream as a WebSocket, which costs the cloud nothing while it is quiet.
    private final class Socket: Sendable {
        private final class Heard: Sendable { let since = Mutex(false) }

        private let task: URLSessionWebSocketTask
        private let heard = Heard()
        private let keeper: Task<Void, Never>

        init(_ task: URLSessionWebSocketTask, _ patience: (hello: Duration, ping: Duration)) {
            self.task = task
            task.delegate = NoRedirects()
            task.resume()
            // After the hello, something must come between one ping and the next, if only the "pong". Apple's own time limits do not
            // end a WebSocket that has fallen silent.
            keeper = Task { [heard] in
                var wait = patience.hello
                while (try? await Task.sleep(for: wait)) != nil, heard.since.withLock({ since in defer { since = false }; return since }) {
                    task.send(.string("ping")) { _ in }
                    wait = patience.ping
                }
                task.cancel(with: .goingAway, reason: nil)
            }
        }

        deinit { keeper.cancel() }

        /// What the upgrade was answered with.
        var status: Int? { (task.response as? HTTPURLResponse)?.statusCode }

        func next() async -> Line.Message? {
            await withTaskCancellationHandler {
                while let message = try? await task.receive() {
                    heard.since.withLock { $0 = true }
                    if case .string(let text) = message, let known = Self.parse(Data(text.utf8)) { return known }
                }
                keeper.cancel()
                return nil
            } onCancel: {
                keeper.cancel()
            }
        }

        /// Nil for a "pong", and for a kind of event from the future.
        private static func parse(_ data: Data) -> Line.Message? {
            struct Kind: Decodable { var type: String; var event_id: String? }
            let kind = try? JSONDecoder().decode(Kind.self, from: data)
            switch kind?.type {
            case "hello": return .hello(kind?.event_id)
            case "devices": return .devices
            case "reset": return .reset
            default: return (try? InkbeadJSON.decoder().decode(InkbeadEvent.self, from: data)).map(Line.Message.event)
            }
        }
    }
}

extension String {
    fileprivate func trimmingSuffix(_ suffix: String) -> String { hasSuffix(suffix) ? String(dropLast(suffix.count)) : self }
}
