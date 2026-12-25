import Foundation
import Testing
@testable import InkbeadClient

/// Answers from something that is not the app, or not all of it.
@Suite("The app's answers, broken")
struct BrokenAnswerTests {
    /// One canned answer on a socket of its own.
    func answer(_ text: String) async throws -> InkbeadClient.ClientError? {
        let path = NSTemporaryDirectory() + "lt-\(UUID().uuidString.prefix(8)).sock"
        let listener = socket(AF_UNIX, SOCK_STREAM, 0)
        defer { close(listener); unlink(path) }
        var address = sockaddr_un()
        address.sun_family = sa_family_t(AF_UNIX)
        withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: Array(path.utf8)) }
        let bound = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(listener, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
        }
        try #require(bound == 0 && listen(listener, 4) == 0)
        Thread {
            let peer = accept(listener, nil, nil)
            var buffer = [UInt8](repeating: 0, count: 4096)
            _ = read(peer, &buffer, buffer.count)
            _ = write(peer, text, text.utf8.count)
            close(peer)
        }.start()
        do throws(InkbeadClient.ClientError) { _ = try await InkbeadClient(socketPath: path).send(.init(method: "GET", path: "/health"), timeout: 5) } catch { return error }
        return nil
    }

    @Test func aLengthBelowZeroIsAnErrorNotACrash() async throws {
        #expect(try await answer("HTTP/1.1 200 OK\r\nContent-Length: -5\r\n\r\nhello") == .transport("malformed response from the app"))
    }

    @Test func halfAnAnswerIsNotAnAnswer() async throws {
        #expect(try await answer("HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\n{\"ok\":") == .transport("the app closed the connection"))
        #expect(try await answer("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}") == nil)
    }
}
