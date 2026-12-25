import Darwin
import Foundation
import Synchronization

/// One blocking connection to the app, over the Unix socket or loopback TCP. Callers run it off the cooperative pool.
final class Connection: Sendable {
    let fd: Int32
    /// Set once `close()` ran, so a late `shutdown()` can never reach a descriptor number the process has reused.
    private let closed = Mutex(false)

    private init(fd: Int32) { self.fd = fd }

    /// Connects; a missing socket file or a refused connection means the app is not running (CLI exit 3). `timeout` is
    /// the receive timeout in seconds; `nil` waits forever (event streams, whose server sends a ping every 30 s).
    static func open(_ transport: InkbeadClient.Transport, timeout: Int?) throws(InkbeadClient.ClientError) -> Connection {
        // A socket's queue at the door is short: with many callers at once the next is refused, though the app is there.
        for _ in 0..<5 {
            do throws(InkbeadClient.ClientError) { return try connect(transport, timeout: timeout) } catch {
                guard error == .appNotRunning, case .socket(let path) = transport, access(path, F_OK) == 0 else { throw error }
                usleep(20_000)
            }
        }
        return try connect(transport, timeout: timeout)
    }

    private static func connect(_ transport: InkbeadClient.Transport, timeout: Int?) throws(InkbeadClient.ClientError) -> Connection {
        let fd: Int32
        let connected: Int32
        switch transport {
        case .socket(let path):
            guard path.utf8.count < 104 else { throw .transport("socket path is longer than 103 bytes") }
            fd = quietSocket(AF_UNIX)
            var address = sockaddr_un()
            address.sun_family = sa_family_t(AF_UNIX)
            withUnsafeMutableBytes(of: &address.sun_path) { raw in
                let bytes = Array(path.utf8)
                raw.copyBytes(from: bytes)
                raw[bytes.count] = 0
            }
            connected = withUnsafePointer(to: &address) {
                $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
            }
        case .http(let port, _):
            fd = quietSocket(AF_INET)
            var address = sockaddr_in()
            address.sin_family = sa_family_t(AF_INET)
            address.sin_port = port.bigEndian
            address.sin_addr.s_addr = inet_addr("127.0.0.1")
            connected = withUnsafePointer(to: &address) {
                $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.connect(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
            }
        }
        guard fd >= 0 else { throw .transport(String(cString: strerror(errno))) }
        guard connected == 0 else {
            let code = errno
            Darwin.close(fd)
            if [ENOENT, ECONNREFUSED, ENOTSOCK, ECONNRESET].contains(code) { throw .appNotRunning }
            throw .transport(String(cString: strerror(code)))
        }
        // `--socket` or INKBEAD_SOCKET may point into a shared folder such as /tmp, where another user could bind first and
        // read every title and command line, or answer `token show` with a token of their choosing.
        if case .socket(let path) = transport, peerUID(fd) != getuid() {
            Darwin.close(fd)
            throw .transport("\(path) is not served by this user; refusing it")
        }
        let connection = Connection(fd: fd)
        connection.setTimeout(timeout)
        return connection
    }

    /// A write to an app that has gone is an error, not a SIGPIPE. Set before connecting: macOS refuses it (EINVAL) afterwards
    /// if the other end has already closed.
    private static func quietSocket(_ family: Int32) -> Int32 {
        let fd = socket(family, SOCK_STREAM, 0)
        var on: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
        return fd
    }

    /// The uid of the process on the other end of a Unix socket, from `LOCAL_PEERCRED`.
    static func peerUID(_ fd: Int32) -> uid_t? {
        var credentials = xucred()
        var length = socklen_t(MemoryLayout<xucred>.size)
        guard getsockopt(fd, SOL_LOCAL, LOCAL_PEERCRED, &credentials, &length) == 0, credentials.cr_version == XUCRED_VERSION else { return nil }
        return credentials.cr_uid
    }

    /// The receive and send timeout in seconds; `nil` waits forever.
    func setTimeout(_ seconds: Int?) {
        var limit = timeval(tv_sec: seconds ?? 0, tv_usec: 0)
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &limit, socklen_t(MemoryLayout<timeval>.size))
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &limit, socklen_t(MemoryLayout<timeval>.size))
    }

    func write(_ data: Data) throws(InkbeadClient.ClientError) {
        let failed = data.withUnsafeBytes { raw -> Bool in
            var offset = 0
            while offset < raw.count {
                let written = Darwin.write(fd, raw.baseAddress! + offset, raw.count - offset)
                if written < 0, errno == EINTR { continue }
                guard written > 0 else { return true }
                offset += written
            }
            return false
        }
        if failed { throw Self.lost(errno) }
    }

    private static func lost(_ code: Int32) -> InkbeadClient.ClientError {
        switch code {
        case EAGAIN: .transport("the app did not answer in time")
        case EPIPE, ECONNRESET: .transport("the app closed the connection")
        default: .transport("the connection to the app failed: \(String(cString: strerror(code)))")
        }
    }

    /// Some bytes, or empty at end of stream.
    func read() throws(InkbeadClient.ClientError) -> Data {
        var buffer = [UInt8](repeating: 0, count: 65_536)
        while true {
            let count = Darwin.read(fd, &buffer, buffer.count)
            if count >= 0 { return Data(buffer[0..<count]) }
            if errno == EINTR { continue }
            throw Self.lost(errno)
        }
    }

    /// Unblocks a reader on another thread; a no-op once closed.
    func shutdown() { closed.withLock { if !$0 { _ = Darwin.shutdown(fd, SHUT_RDWR) } } }

    func close() {
        closed.withLock {
            guard !$0 else { return }
            $0 = true
            Darwin.close(fd)
        }
    }

    /// Reads the status line and headers; `rest` is whatever body bytes arrived with them.
    func readHead() throws(InkbeadClient.ClientError) -> (status: Int, headers: [String: String], rest: Data) {
        var buffer = Data()
        while true {
            if let end = buffer.firstRange(of: Data("\r\n\r\n".utf8)) {
                let text = String(decoding: buffer[buffer.startIndex..<end.lowerBound], as: UTF8.self)
                var lines = text.components(separatedBy: "\r\n")
                let statusLine = lines.removeFirst().split(separator: " ")
                guard statusLine.count >= 2, let status = Int(statusLine[1]) else { throw .transport("malformed response from the app") }
                var headers: [String: String] = [:]
                for line in lines {
                    guard let colon = line.firstIndex(of: ":") else { continue }
                    headers[line[..<colon].lowercased()] = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
                }
                if let length = headers["content-length"], (Int(length) ?? -1) < 0 { throw .transport("malformed response from the app") }
                if status == 100 {
                    buffer = Data(buffer[end.upperBound...])
                    continue
                }
                return (status, headers, Data(buffer[end.upperBound...]))
            }
            let chunk = try read()
            guard !chunk.isEmpty else { throw buffer.isEmpty ? .appNotRunning : .transport("the app closed the connection") }
            buffer.append(chunk)
        }
    }

    /// A whole response: the body by `Content-Length`, else until the server closes.
    func readResponse() throws(InkbeadClient.ClientError) -> InkbeadClient.Response {
        let (status, headers, rest) = try readHead()
        var body = rest
        let length = headers["content-length"].flatMap(Int.init)
        while length.map({ body.count < $0 }) ?? true {
            let chunk = try read()
            if chunk.isEmpty {
                if length == nil { break }
                throw .transport("the app closed the connection")
            }
            body.append(chunk)
        }
        if let length, body.count > length { body = body.prefix(length) }
        return InkbeadClient.Response(status: status, headers: headers, body: body)
    }
}

/// `GET /events` read on its own thread: `hello` resolves the open call with the stream id, then events flow until the
/// stream ends or the caller stops iterating, which closes the connection.
enum EventStream {
    /// The kernel accepts a connect into the listen backlog even when the app is stopped or paused in a debugger, so
    /// `hello` must arrive within this long; then the stream waits forever (the server pings every 30 s).
    static let helloTimeout = 5

    /// Each message other than `hello` and `reset`, as `transform` turns it; `nil` drops it.
    static func open<Element: Sendable>(_ request: Data, transport: InkbeadClient.Transport,
                                        transform: @escaping @Sendable (InkbeadClient.EventMessage) -> Element?) async throws(InkbeadClient.ClientError)
        -> (streamID: String, events: AsyncThrowingStream<Element, any Error>) {
        let (events, continuation) = AsyncThrowingStream.makeStream(of: Element.self)
        let started = await withCheckedContinuation { (opened: CheckedContinuation<Result<String, InkbeadClient.ClientError>, Never>) in
            let thread = Thread {
                var announced = false
                func fail(_ error: InkbeadClient.ClientError) {
                    if announced { continuation.finish(throwing: error) } else { announced = true; opened.resume(returning: .failure(error)) }
                }
                let connection: Connection
                do throws(InkbeadClient.ClientError) { connection = try Connection.open(transport, timeout: helloTimeout) } catch { fail(error); return }
                defer { connection.close() }
                do throws(InkbeadClient.ClientError) {
                    try connection.write(request)
                    let (status, headers, rest) = try connection.readHead()
                    guard status == 200 else {
                        var body = rest
                        while true {
                            let chunk = try connection.read()
                            if chunk.isEmpty || body.count >= Int(headers["content-length"] ?? "") ?? .max { break }
                            body.append(chunk)
                        }
                        fail(InkbeadClient.apiError(InkbeadClient.Response(status: status, headers: headers, body: body)))
                        return
                    }
                    var parser = SSEParser()
                    var pending = rest
                    while true {
                        for message in parser.feed(pending) {
                            switch message.event {
                            case "hello":
                                let hello = try? JSONDecoder().decode([String: JSONValue].self, from: Data(message.data.utf8))
                                guard !announced, case .string(let id)? = hello?["stream"] else { continue }
                                announced = true
                                connection.setTimeout(nil)
                                // Only a returned stream can be dropped, so the hook exists only from here on.
                                continuation.onTermination = { _ in connection.shutdown() }
                                opened.resume(returning: .success(id))
                            case "reset":
                                fail(.streamReset)
                                return
                            default:
                                let data = Data(message.data.utf8)
                                // Unknown event types reach `transform` with no decoded event.
                                let event = try? InkbeadJSON.decoder().decode(InkbeadEvent.self, from: data)
                                if let element = transform(InkbeadClient.EventMessage(type: message.event, data: data, event: event)) {
                                    continuation.yield(element)
                                }
                            }
                        }
                        pending = try connection.read()
                        if pending.isEmpty { break }
                    }
                    if announced { continuation.finish() } else { fail(.transport("the event stream closed before hello")) }
                } catch {
                    fail(error)
                }
            }
            thread.start()
        }
        switch started {
        case .success(let id): return (id, events)
        case .failure(let error): throw error
        }
    }
}

/// Splits Server-Sent Events into messages; comments (`: ping`) are dropped.
struct SSEParser {
    struct Message: Equatable { var event: String; var data: String; var id: String? }

    private var buffer = Data()
    private var event = ""
    private var data: [String] = []
    private var id: String?

    mutating func feed(_ bytes: Data) -> [Message] {
        buffer.append(bytes)
        var messages: [Message] = []
        while let newline = buffer.firstIndex(of: UInt8(ascii: "\n")) {
            var line = String(decoding: buffer[buffer.startIndex..<newline], as: UTF8.self)
            buffer = Data(buffer[buffer.index(after: newline)...])
            if line.hasSuffix("\r") { line.removeLast() }
            if line.isEmpty {
                if !data.isEmpty { messages.append(Message(event: event.isEmpty ? "message" : event, data: data.joined(separator: "\n"), id: id)) }
                event = ""; data = []; id = nil
                continue
            }
            if line.hasPrefix(":") { continue }
            let parts = line.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
            let field = String(parts[0])
            var value = parts.count > 1 ? String(parts[1]) : ""
            if value.hasPrefix(" ") { value.removeFirst() }
            switch field {
            case "event": event = value
            case "data": data.append(value)
            case "id": id = value
            default: break
            }
        }
        return messages
    }
}
